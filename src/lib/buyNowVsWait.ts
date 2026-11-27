/**
 * "¿Compro ya con préstamo o espero y compro cash?": simulación mensual del patrimonio
 * con distintas estrategias, usando el mismo motor de escenarios (financiamiento, NOI,
 * cash to close) que el resto de la app y los parámetros del plan de ahorro.
 *
 * Patrimonio = ahorro líquido + (valor de la propiedad × (1 − costos de venta) − saldo del préstamo).
 * Se valúa la propiedad neta de costos de venta (lo que quedaría si se vendiera) para no
 * favorecer a las estrategias que compran antes. FIRPTA no se descuenta: es una retención a
 * cuenta del impuesto, no un costo. Impuestos sobre la renta del alquiler: no modelados (igual
 * que en el resto de la app).
 */
import type { GlobalAssumptions } from './assumptions'
import * as fin from './finance'
import type { Property } from './schema'
import { computeCashFinancing, computeFinancing, computeScenarioA, computeScenarioB, type FinancingResult } from './scenarios'
import type { SavingsPlanInputs } from './savings'

export type StrategyId = 'loan' | 'loanPrepay' | 'waitCash' | 'noBuy'

export const STRATEGY_LABELS: Record<StrategyId, string> = {
  loan: 'Comprar con préstamo apenas alcance',
  loanPrepay: 'Préstamo + precancelar con el ahorro',
  waitCash: 'Esperar y comprar cash',
  noBuy: 'No comprar (solo ahorrar)',
}

export interface BuyVsWaitInputs {
  property: Property
  a: GlobalAssumptions
  scenario: 'A' | 'B'
  /** Down payment de las estrategias con préstamo. */
  downPaymentPct: number
  plan: Pick<SavingsPlanInputs, 'currentSavings' | 'monthlySavings' | 'savingsReturnPct' | 'priceGrowthPct' | 'cushionMonths'>
  horizonYears: number
}

export interface StrategyMonth {
  month: number
  netWorth: number
  savings: number
  loanBalance: number
  propertyValue: number
}

export interface StrategyResult {
  id: StrategyId
  /** Mes de compra (0 = hoy). null si no compra dentro del horizonte (o es "no comprar"). */
  purchaseMonth: number | null
  purchasePrice: number | null
  loanAmt: number
  /** Cash que se gasta al cerrar (down + costos); las reservas del lender no se gastan, solo se muestran. */
  cashSpentAtClose: number
  /** Liquidez que tenía que quedar después de cerrar: max(reservas del lender, colchón). */
  liquidityRequired: number
  /** DSCR de calificación al momento de comprar (null si no hay préstamo o no compra). */
  dscrAtPurchase: number | null
  /** false si el lender no aprobaría el préstamo (DSCR menor al mínimo). */
  lenderApproves: boolean
  /** Cash flow mensual de la propiedad (NOI − cuota) en el primer año después de comprar. */
  monthlyCashFlowAtPurchase: number | null
  /** Mes en que el préstamo queda en cero (null si no se cancela dentro del horizonte). */
  debtFreeMonth: number | null
  totalInterest: number
  timeline: StrategyMonth[]
}

export interface BuyVsWaitResult {
  strategies: Record<StrategyId, StrategyResult>
  horizonMonths: number
  /** Estrategia con mayor patrimonio al final del horizonte, entre las que el lender aprobaría. */
  best: StrategyId
}

const monthlyRate = (annual: number) => Math.pow(1 + annual, 1 / 12) - 1

interface PurchaseTerms {
  price: number
  financing: FinancingResult
  spend: number
  /** Liquidez que hay que tener además de lo que se gasta: max(reservas del lender, colchón propio). */
  liquidityRequired: number
  noiAnnual: number
  dscr: number | null
}

/**
 * Términos de compra si se compra en el mes `m`: el precio sube con `priceGrowthPct` y la renta,
 * el ADR y el HOA con `rentGrowthPctAnnual`, así el NOI al comprar refleja ese momento.
 */
function purchaseTermsAt(inputs: BuyVsWaitInputs, m: number, withLoan: boolean): PurchaseTerms {
  const { property, a, scenario, plan } = inputs
  const priceFactor = Math.pow(1 + plan.priceGrowthPct, m / 12)
  const rentFactor = Math.pow(1 + a.projection.rentGrowthPctAnnual, m / 12)
  const scale = (v: number | null) => (v == null ? null : v * rentFactor)
  const hyp: Property = {
    ...property,
    precio: (property.precio ?? 0) * priceFactor,
    renta_ltr_mercado: scale(property.renta_ltr_mercado),
    rent_zestimate: scale(property.rent_zestimate),
    adr_estimado: scale(property.adr_estimado),
    hoa_mensual: scale(property.hoa_mensual),
    seguro_estimado: property.seguro_estimado == null ? null : property.seguro_estimado * priceFactor,
  }
  const hypA: GlobalAssumptions = { ...a, financing: { ...a.financing, downPaymentPct: inputs.downPaymentPct } }
  const furnishing = scenario === 'A' ? a.strA.furnitureInitialCost * rentFactor : 0
  const financing = withLoan ? computeFinancing(hyp, hypA, furnishing) : computeCashFinancing(hyp, hypA, furnishing)
  const result = scenario === 'A' ? computeScenarioA(hyp, hypA, financing) : computeScenarioB(hyp, hypA, financing)
  const grossRent = scenario === 'A' ? (result as ReturnType<typeof computeScenarioA>).rentRevenue : (result as ReturnType<typeof computeScenarioB>).grossAnnualRent
  const pitia = financing.annualDebtServiceAmt + result.hoaAnnual + result.propertyTaxAnnual + result.insuranceAnnual
  const monthlyCarry = (result.hoaAnnual + result.propertyTaxAnnual + result.insuranceAnnual + a.financing.llcAnnualMaintenance) / 12
  const reserves = financing.cashToCloseBreakdown.lenderReserves
  return {
    price: hyp.precio ?? 0,
    financing,
    spend: financing.cashToClose - reserves,
    liquidityRequired: Math.max(reserves, monthlyCarry * plan.cushionMonths),
    noiAnnual: result.noi,
    dscr: withLoan ? fin.lenderDscr(grossRent, pitia) : null,
  }
}

function simulate(inputs: BuyVsWaitInputs, id: StrategyId): StrategyResult {
  const { a, plan } = inputs
  const horizon = inputs.horizonYears * 12
  const r = monthlyRate(plan.savingsReturnPct)
  const loanRateMonthly = a.financing.interestRatePct / 12
  const withLoan = id === 'loan' || id === 'loanPrepay'
  const basePrice = inputs.property.precio ?? 0

  let savings = plan.currentSavings
  let owned = false
  let purchaseMonth: number | null = null
  let terms: PurchaseTerms | null = null
  let balance = 0
  let payment = 0
  let totalInterest = 0
  let debtFreeMonth: number | null = null
  const timeline: StrategyMonth[] = []

  for (let m = 0; m <= horizon; m++) {
    if (m > 0) {
      savings *= 1 + r
      let available = plan.monthlySavings
      if (owned && terms) {
        const yearsOwned = Math.floor((m - 1 - purchaseMonth!) / 12)
        const noiMonthly = (terms.noiAnnual / 12) * Math.pow(1 + a.projection.rentGrowthPctAnnual, yearsOwned)
        let debtPaid = 0
        if (balance > 0) {
          const interest = balance * loanRateMonthly
          const principal = Math.min(balance, payment - interest)
          totalInterest += interest
          balance -= principal
          debtPaid = interest + principal
        }
        available += noiMonthly - debtPaid
        if (id === 'loanPrepay' && balance > 0 && available > 0) {
          const extra = Math.min(balance, available)
          balance -= extra
          available -= extra
        }
        if (withLoan && balance <= 0.005 && debtFreeMonth === null) {
          balance = 0
          debtFreeMonth = m
        }
      }
      savings += available
    }

    if (!owned && id !== 'noBuy') {
      const t = purchaseTermsAt(inputs, m, withLoan)
      if (savings >= t.spend + t.liquidityRequired) {
        owned = true
        purchaseMonth = m
        terms = t
        savings -= t.spend
        balance = t.financing.loanAmt
        payment = t.financing.monthlyPI
      }
    }

    const propertyValue = owned ? basePrice * Math.pow(1 + plan.priceGrowthPct, m / 12) : 0
    const equity = owned ? propertyValue * (1 - a.projection.sellingCostsPct) - balance : 0
    timeline.push({ month: m, netWorth: savings + equity, savings, loanBalance: balance, propertyValue })
  }

  return {
    id,
    purchaseMonth,
    purchasePrice: terms?.price ?? null,
    loanAmt: terms?.financing.loanAmt ?? 0,
    cashSpentAtClose: terms?.spend ?? 0,
    liquidityRequired: terms?.liquidityRequired ?? 0,
    dscrAtPurchase: terms?.dscr ?? null,
    lenderApproves: terms?.dscr == null || terms.dscr >= a.financing.dscrMinThreshold,
    monthlyCashFlowAtPurchase: terms ? terms.noiAnnual / 12 - terms.financing.monthlyPI : null,
    debtFreeMonth,
    totalInterest,
    timeline,
  }
}

export function computeBuyNowVsWait(inputs: BuyVsWaitInputs): BuyVsWaitResult {
  const ids: StrategyId[] = ['loan', 'loanPrepay', 'waitCash', 'noBuy']
  const strategies = Object.fromEntries(ids.map((id) => [id, simulate(inputs, id)])) as Record<StrategyId, StrategyResult>
  const horizonMonths = inputs.horizonYears * 12
  let best: StrategyId = 'noBuy'
  for (const id of ids) {
    const s = strategies[id]
    if (!s.lenderApproves) continue
    if (s.timeline[horizonMonths].netWorth > strategies[best].timeline[horizonMonths].netWorth) best = id
  }
  return { strategies, horizonMonths, best }
}
