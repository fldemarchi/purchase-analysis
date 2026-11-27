/**
 * Plan de ahorro para comprar cash: (1) leer el export de movimientos del banco y estimar
 * cuánto se ahorra por mes, (2) proyectar mes a mes el ahorro contra una meta que se mueve
 * (el precio sube con la apreciación) y (3) responder cuándo alcanza, cuánto hay que ahorrar
 * para llegar en N meses y qué precio alcanza hoy.
 *
 * Los movimientos crudos del banco NO se persisten: se procesan en memoria. Solo se guardan
 * los parámetros del plan (montos, tasas), sin nombres ni contrapartes.
 */
import Papa from 'papaparse'
import type { GlobalAssumptions } from './assumptions'
import { emptyPropertyData, type Property } from './schema'
import { computeCashFinancing } from './scenarios'

// ---------------------------------------------------------------------------
// Movimientos bancarios
// ---------------------------------------------------------------------------

export type TxnCategory = 'ingreso' | 'gasto' | 'inversion' | 'interna' | 'excluir'

export const TXN_CATEGORY_LABELS: Record<TxnCategory, string> = {
  ingreso: 'Ingreso',
  gasto: 'Gasto',
  inversion: 'Inversión / ahorro (sigue siendo tuyo)',
  interna: 'Transferencia entre cuentas propias',
  excluir: 'Excluir',
}

export interface BankTxn {
  /** YYYY-MM-DD */
  date: string
  /** Contraparte tal como la muestra el banco (se usa para agrupar y clasificar). */
  counterparty: string
  amount: number
  account: string
  bankDescription: string
  /** true si es una compra con tarjeta. */
  isCard: boolean
}

export interface ParsedBankCsv {
  txns: BankTxn[]
  /** Movimientos descartados porque no se completaron (Failed, Pending...). */
  skippedNotCompleted: number
  format: 'mercury' | 'generic'
}

function pick(row: Record<string, string>, names: string[]): string {
  const keys = Object.keys(row)
  for (const n of names) {
    const k = keys.find((key) => key.trim().toLowerCase() === n)
    if (k && row[k] != null) return String(row[k]).trim()
  }
  return ''
}

/** MM-DD-YYYY, MM/DD/YYYY o YYYY-MM-DD → YYYY-MM-DD. */
export function normalizeDate(raw: string): string | null {
  const s = raw.trim().slice(0, 10)
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/)
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
  return null
}

function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/[$,\s]/g, '')
  if (cleaned === '') return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

/**
 * Lee un export CSV de movimientos. Soporta el formato de Mercury (Date (UTC), Description,
 * Amount, Status, Source Account, Bank Description...) y uno genérico con columnas
 * date/description/amount. Descarta los movimientos que no se completaron.
 */
export function parseBankCsv(text: string): ParsedBankCsv {
  const parsed = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ''), { header: true, skipEmptyLines: true })
  const fields = (parsed.meta.fields ?? []).map((f) => f.trim().toLowerCase())
  const format: ParsedBankCsv['format'] = fields.includes('date (utc)') && fields.includes('source account') ? 'mercury' : 'generic'
  const txns: BankTxn[] = []
  let skippedNotCompleted = 0
  for (const row of parsed.data) {
    const status = pick(row, ['status'])
    if (status && !['sent', 'completed', 'posted', 'cleared'].includes(status.toLowerCase())) {
      skippedNotCompleted++
      continue
    }
    const date = normalizeDate(pick(row, ['date (utc)', 'date', 'fecha', 'posted date', 'transaction date']))
    const amount = parseAmount(pick(row, ['amount', 'monto', 'importe']))
    if (!date || amount === null || amount === 0) continue
    txns.push({
      date,
      counterparty: pick(row, ['description', 'descripcion', 'payee', 'merchant']) || '(sin descripción)',
      amount,
      account: pick(row, ['source account', 'account', 'cuenta']),
      bankDescription: pick(row, ['bank description', 'details', 'memo']),
      isCard: pick(row, ['last four digits']) !== '' || pick(row, ['source account']).toLowerCase().includes('credit'),
    })
  }
  return { txns, skippedNotCompleted, format }
}

const INVESTMENT_RE = /\b(etoro|interactive brokers|ibkr|schwab|fidelity|vanguard|robinhood|binance|coinbase|kraken|webull|wealthfront|betterment)\b/i
const OWN_ACCOUNT_RE = /\b(wise|checking|savings|payoneer|revolut|bank)\b/i
const INTERNAL_BANK_RE = /(transfer between your .* accounts|io autopay|mercury initiated payment|autopay|credit card payment)/i

/**
 * Clasificación automática inicial (el usuario la corrige por contraparte en la pantalla):
 * - Movimientos entre cuentas del mismo banco (checking ↔ savings, pago de la tarjeta) → interna.
 *   Sin esto, cada compra con tarjeta se contaría dos veces (compra + pago de la tarjeta).
 * - Brokers / exchanges → inversión (la plata sigue siendo tuya, no es gasto).
 * - Compras con tarjeta (y sus devoluciones) → gasto.
 * - El resto: positivo → ingreso, negativo → gasto.
 */
export function autoCategory(t: BankTxn): TxnCategory {
  const cp = t.counterparty.toLowerCase()
  if (INTERNAL_BANK_RE.test(t.bankDescription)) return 'interna'
  if (/^mercury (checking|savings|credit|treasury)/i.test(t.counterparty)) return 'interna'
  if (INVESTMENT_RE.test(cp)) return 'inversion'
  // Devoluciones a la tarjeta (montos positivos) restan del gasto, no son ingresos.
  if (t.isCard) return 'gasto'
  return t.amount > 0 ? 'ingreso' : 'gasto'
}

export interface CounterpartyGroup {
  counterparty: string
  count: number
  total: number
  inflow: number
  outflow: number
  autoCategory: TxnCategory
  /** true si la clasificación automática es dudosa y conviene revisarla (transferencias grandes a terceros, envíos a otro banco). */
  needsReview: boolean
}

/** Agrupa por contraparte (para clasificar de a grupos y no movimiento por movimiento). */
export function groupByCounterparty(txns: BankTxn[]): CounterpartyGroup[] {
  const map = new Map<string, CounterpartyGroup>()
  for (const t of txns) {
    let g = map.get(t.counterparty)
    if (!g) {
      g = { counterparty: t.counterparty, count: 0, total: 0, inflow: 0, outflow: 0, autoCategory: autoCategory(t), needsReview: false }
      map.set(t.counterparty, g)
    }
    g.count++
    g.total += t.amount
    if (t.amount > 0) g.inflow += t.amount
    else g.outflow += t.amount
    if (!t.isCard && (t.amount <= -1000 || (Math.abs(t.amount) >= 100 && OWN_ACCOUNT_RE.test(t.counterparty))) && g.autoCategory !== 'interna') g.needsReview = true
  }
  return [...map.values()].sort((a, b) => Math.abs(b.total) - Math.abs(a.total))
}

export interface MonthFlow {
  /** YYYY-MM */
  month: string
  income: number
  /** Gastos como número positivo. */
  expenses: number
  /** Neto que se fue a inversiones (positivo = salió hacia inversiones). Informativo: no resta del ahorro. */
  invested: number
  /** income - expenses. Lo invertido NO se resta: sigue siendo parte del ahorro. */
  net: number
}

function monthsBetween(first: string, last: string): string[] {
  const out: string[] = []
  let [y, m] = first.split('-').map(Number)
  const [ly, lm] = last.split('-').map(Number)
  while (y < ly || (y === ly && m <= lm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  return out
}

/** Flujo por mes, con todos los meses del rango (los meses sin movimientos quedan en 0). */
export function monthlyFlows(txns: BankTxn[], categories: Record<string, TxnCategory>): MonthFlow[] {
  if (txns.length === 0) return []
  const sorted = [...txns].sort((a, b) => a.date.localeCompare(b.date))
  const months = monthsBetween(sorted[0].date.slice(0, 7), sorted[sorted.length - 1].date.slice(0, 7))
  const byMonth = new Map<string, MonthFlow>(months.map((month) => [month, { month, income: 0, expenses: 0, invested: 0, net: 0 }]))
  for (const t of sorted) {
    const cat = categories[t.counterparty] ?? autoCategory(t)
    const f = byMonth.get(t.date.slice(0, 7))!
    if (cat === 'ingreso') f.income += t.amount
    else if (cat === 'gasto') f.expenses -= t.amount
    else if (cat === 'inversion') f.invested -= t.amount
  }
  for (const f of byMonth.values()) f.net = f.income - f.expenses
  return [...byMonth.values()]
}

export interface FlowSummary {
  months: number
  avgIncome: number
  avgExpenses: number
  avgNet: number
  /** Mediana del neto mensual: menos sensible a un mes con un gasto o ingreso extraordinario. */
  medianNet: number
  worstNet: number
}

/** Resumen de los últimos `lastN` meses (todos si lastN es null). */
export function summarizeFlows(flows: MonthFlow[], lastN: number | null): FlowSummary {
  const sel = lastN ? flows.slice(-lastN) : flows
  const n = sel.length
  if (n === 0) return { months: 0, avgIncome: 0, avgExpenses: 0, avgNet: 0, medianNet: 0, worstNet: 0 }
  const nets = sel.map((f) => f.net).sort((a, b) => a - b)
  const median = n % 2 ? nets[(n - 1) / 2] : (nets[n / 2 - 1] + nets[n / 2]) / 2
  return {
    months: n,
    avgIncome: sel.reduce((s, f) => s + f.income, 0) / n,
    avgExpenses: sel.reduce((s, f) => s + f.expenses, 0) / n,
    avgNet: sel.reduce((s, f) => s + f.net, 0) / n,
    medianNet: median,
    worstNet: nets[0],
  }
}

// ---------------------------------------------------------------------------
// Plan de ahorro
// ---------------------------------------------------------------------------

export interface SavingsPlanInputs {
  /** Ahorro disponible hoy (USD). */
  currentSavings: number
  /** Precio objetivo del depto en dólares de hoy. */
  targetPrice: number
  /** Ahorro neto por mes (USD). */
  monthlySavings: number
  /** Rendimiento anual de lo ahorrado mientras se junta (0.04 = 4%). */
  savingsReturnPct: number
  /** Suba anual del precio objetivo mientras se ahorra. */
  priceGrowthPct: number
  /** 'A' = STR (suma amoblado al cierre), 'B' = LTR. */
  strategy: 'A' | 'B'
  /** HOA mensual estimado del depto objetivo (para el colchón post compra). */
  hoaMonthly: number
  /** Meses de costos fijos (HOA + property tax + seguro + LLC) que se quieren tener de colchón después de comprar. */
  cushionMonths: number
  /** Renta LTR mensual estimada del depto genérico (para "comprar ya vs. esperar" sin una propiedad cargada). */
  genericRentMonthly: number
}

export function defaultSavingsPlanInputs(a: GlobalAssumptions): SavingsPlanInputs {
  return {
    currentSavings: 0, // se carga en la pantalla; el valor queda guardado solo en el navegador
    targetPrice: 150_000,
    monthlySavings: 0,
    savingsReturnPct: 0.04, // SUPUESTO – verificar (cuenta remunerada / T-bills en USD)
    priceGrowthPct: a.projection.appreciationPctAnnual,
    strategy: 'B',
    hoaMonthly: 500, // SUPUESTO – verificar (condos de ~$150k en Miami suelen tener HOA alto)
    cushionMonths: 6, // SUPUESTO – verificar
    genericRentMonthly: 1500, // SUPUESTO – verificar (~1% del precio objetivo por mes)
  }
}

export interface GoalBreakdown {
  price: number
  /** Cash to close de una compra 100% cash (precio + closing + title + legales + LLC + amoblado si STR). */
  cashToClose: number
  closingExtras: number
  /** Costos fijos mensuales de ser dueño: HOA + property tax/12 + seguro/12 + LLC/12. */
  monthlyCarry: number
  cushion: number
  /** Meta total: cash to close + colchón. */
  total: number
}

/** Meta total para comprar cash un depto de `price`. */
export function goalForPrice(price: number, inputs: SavingsPlanInputs, a: GlobalAssumptions): GoalBreakdown {
  const property: Property = {
    ...(emptyPropertyData() as unknown as Property),
    id: 'savings-plan-target',
    precio: price,
    hoa_mensual: inputs.hoaMonthly,
    createdAt: '',
    updatedAt: '',
  }
  const furnishing = inputs.strategy === 'A' ? a.strA.furnitureInitialCost : 0
  const f = computeCashFinancing(property, a, furnishing)
  const monthlyCarry = inputs.hoaMonthly + f.annualPropertyTax / 12 + f.insurance.total / 12 + a.financing.llcAnnualMaintenance / 12
  const cushion = monthlyCarry * inputs.cushionMonths
  return {
    price,
    cashToClose: f.cashToClose,
    closingExtras: f.cashToCloseBreakdown.extraCosts,
    monthlyCarry,
    cushion,
    total: f.cashToClose + cushion,
  }
}

export interface PlanMonth {
  month: number
  savings: number
  goal: number
}

export interface SavingsPlanResult {
  goalToday: GoalBreakdown
  gapToday: number
  /** Meses hasta alcanzar la meta (0 = ya alcanza hoy; null = no se alcanza dentro de `maxMonths`). */
  monthsToGoal: number | null
  goalAtPurchase: GoalBreakdown | null
  timeline: PlanMonth[]
}

const monthlyRate = (annual: number) => Math.pow(1 + annual, 1 / 12) - 1

/**
 * Proyección mes a mes: el ahorro crece con el aporte mensual + rendimiento, y la meta crece
 * con la suba de precios (los costos fijos de cierre —title, legales, LLC, amoblado— no se
 * indexan; el colchón sí, porque depende del precio vía impuestos y seguro).
 */
export function computeSavingsPlan(inputs: SavingsPlanInputs, a: GlobalAssumptions, maxMonths = 240): SavingsPlanResult {
  const r = monthlyRate(inputs.savingsReturnPct)
  const goalAt = (m: number) => goalForPrice(inputs.targetPrice * Math.pow(1 + inputs.priceGrowthPct, m / 12), inputs, a)
  const goalToday = goalAt(0)
  const timeline: PlanMonth[] = []
  let savings = inputs.currentSavings
  let monthsToGoal: number | null = null
  let goalAtPurchase: GoalBreakdown | null = null
  for (let m = 0; m <= maxMonths; m++) {
    if (m > 0) savings = savings * (1 + r) + inputs.monthlySavings
    const goal = goalAt(m)
    timeline.push({ month: m, savings, goal: goal.total })
    if (monthsToGoal === null && savings >= goal.total) {
      monthsToGoal = m
      goalAtPurchase = goal
    }
  }
  return { goalToday, gapToday: goalToday.total - inputs.currentSavings, monthsToGoal, goalAtPurchase, timeline }
}

/** Aporte mensual necesario para llegar a la meta en exactamente `months` meses (0 si ya alcanza). */
export function requiredMonthlySavings(inputs: SavingsPlanInputs, a: GlobalAssumptions, months: number): number {
  if (months <= 0) return 0
  const r = monthlyRate(inputs.savingsReturnPct)
  const goal = goalForPrice(inputs.targetPrice * Math.pow(1 + inputs.priceGrowthPct, months / 12), inputs, a).total
  const grownSavings = inputs.currentSavings * Math.pow(1 + r, months)
  const annuityFactor = r === 0 ? months : (Math.pow(1 + r, months) - 1) / r
  return Math.max(0, (goal - grownSavings) / annuityFactor)
}

/** Precio máximo que se puede comprar cash HOY con el ahorro actual (incluyendo costos y colchón). */
export function maxAffordablePriceToday(inputs: SavingsPlanInputs, a: GlobalAssumptions): number {
  let lo = 0
  let hi = Math.max(inputs.currentSavings, 1) * 2
  if (goalForPrice(0, inputs, a).total > inputs.currentSavings) return 0
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (goalForPrice(mid, inputs, a).total <= inputs.currentSavings) lo = mid
    else hi = mid
  }
  return lo
}
