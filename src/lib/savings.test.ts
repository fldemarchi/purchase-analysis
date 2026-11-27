import { describe, expect, it } from 'vitest'
import { defaultGlobalAssumptions } from './assumptions'
import {
  autoCategory,
  computeSavingsPlan,
  defaultSavingsPlanInputs,
  goalForPrice,
  groupByCounterparty,
  maxAffordablePriceToday,
  monthlyFlows,
  normalizeDate,
  parseBankCsv,
  requiredMonthlySavings,
  summarizeFlows,
} from './savings'

// Datos ficticios con el formato de export de Mercury.
const MERCURY_CSV = `﻿Date (UTC),Description,Amount,Status,Source Account,Bank Description,Reference,Note,Last Four Digits,Name On Card
03-15-2026,Acme Corp,5000.00,Sent,Mercury Savings xx1111,,,,,
03-16-2026,Mercury Checking xx2222,-1000.00,Sent,Mercury Savings xx1111,Transfer between your Mercury accounts,,,,
03-16-2026,Mercury Savings xx1111,1000.00,Sent,Mercury Checking xx2222,Transfer between your Mercury accounts,,,,
03-20-2026,Grocery Store,-200.00,Sent,Mercury Credit,GROCERY,,,1234,Test User
03-21-2026,Grocery Store,-50.00,Failed,Mercury Credit,GROCERY,,,1234,Test User
03-22-2026,Shoe Shop,40.00,Sent,Mercury Credit,REFUND,,,1234,Test User
04-23-2026,Mercury Checking xx2222,160.00,Sent,Mercury Credit,IO AUTOPAY,,,,
04-23-2026,Mercury Credit,-160.00,Sent,Mercury Checking xx2222,IO AUTOPAY,,,,
05-02-2026,eToro Seychelles,-1500.00,Sent,Mercury Checking xx2222,eToro,,,9999,Test User
05-10-2026,Wise (US) - Checking xx3333,-2000.00,Sent,Mercury Savings xx1111,Transfer from Mercury to another bank account,,,,
05-15-2026,Acme Corp,5000.00,Sent,Mercury Savings xx1111,,,,,
`

describe('parseBankCsv', () => {
  it('detecta Mercury, descarta Failed y normaliza fechas', () => {
    const r = parseBankCsv(MERCURY_CSV)
    expect(r.format).toBe('mercury')
    expect(r.skippedNotCompleted).toBe(1)
    expect(r.txns).toHaveLength(10)
    expect(r.txns[0].date).toBe('2026-03-15')
  })

  it('lee un CSV genérico date/description/amount', () => {
    const r = parseBankCsv('date,description,amount\n2026-01-05,Salary,"3,000.00"\n2026-01-06,Rent,-1200\n')
    expect(r.format).toBe('generic')
    expect(r.txns.map((t) => t.amount)).toEqual([3000, -1200])
  })

  it('normalizeDate', () => {
    expect(normalizeDate('11-23-2026')).toBe('2026-11-23')
    expect(normalizeDate('1/5/2026')).toBe('2026-01-05')
    expect(normalizeDate('2026-01-05')).toBe('2026-01-05')
    expect(normalizeDate('nope')).toBeNull()
  })
})

describe('clasificación', () => {
  const { txns } = parseBankCsv(MERCURY_CSV)
  const cat = (cp: string) => autoCategory(txns.find((t) => t.counterparty === cp)!)

  it('transferencias entre cuentas propias y pago de tarjeta son internas', () => {
    expect(cat('Mercury Checking xx2222')).toBe('interna')
    expect(cat('Mercury Savings xx1111')).toBe('interna')
    expect(cat('Mercury Credit')).toBe('interna')
  })

  it('tarjeta (incluso devoluciones) es gasto, broker es inversión, cobro es ingreso', () => {
    expect(cat('Grocery Store')).toBe('gasto')
    expect(cat('Shoe Shop')).toBe('gasto')
    expect(cat('eToro Seychelles')).toBe('inversion')
    expect(cat('Acme Corp')).toBe('ingreso')
  })

  it('marca para revisar los envíos a otro banco', () => {
    const groups = groupByCounterparty(txns)
    expect(groups.find((g) => g.counterparty.startsWith('Wise'))!.needsReview).toBe(true)
    expect(groups.find((g) => g.counterparty === 'Grocery Store')!.needsReview).toBe(false)
  })
})

describe('monthlyFlows / summarizeFlows', () => {
  const { txns } = parseBankCsv(MERCURY_CSV)

  it('no cuenta dos veces la tarjeta, la inversión no resta y rellena meses vacíos', () => {
    const flows = monthlyFlows(txns, {})
    expect(flows.map((f) => f.month)).toEqual(['2026-03', '2026-04', '2026-05'])
    expect(flows[0].income).toBe(5000)
    expect(flows[0].expenses).toBe(160) // 200 de compra - 40 de devolución
    expect(flows[1].net).toBe(0) // solo el pago de la tarjeta, que es interno
    expect(flows[2].invested).toBe(1500)
    expect(flows[2].net).toBe(5000 - 2000) // el envío a Wise cuenta como gasto por default
  })

  it('reclasificar el envío a Wise como interno lo saca del gasto', () => {
    const flows = monthlyFlows(txns, { 'Wise (US) - Checking xx3333': 'interna' })
    expect(flows[2].net).toBe(5000)
  })

  it('promedio, mediana y peor mes de los últimos N', () => {
    const s = summarizeFlows(monthlyFlows(txns, {}), 2)
    expect(s.months).toBe(2)
    expect(s.avgNet).toBe(1500)
    expect(s.medianNet).toBe(1500)
    expect(s.worstNet).toBe(0)
  })
})

describe('plan de ahorro', () => {
  const a = defaultGlobalAssumptions()
  const base = { ...defaultSavingsPlanInputs(a), currentSavings: 100_000, targetPrice: 150_000, monthlySavings: 2_000 }

  it('la meta = cash to close de una compra cash + colchón', () => {
    const g = goalForPrice(150_000, base, a)
    const closing = 150_000 * a.financing.cashClosingCostsPct + a.financing.titleEstimate + a.financing.legalEstimate + a.financing.llcSetupCost
    expect(g.cashToClose).toBeCloseTo(150_000 + closing, 6)
    expect(g.cushion).toBeCloseTo(g.monthlyCarry * base.cushionMonths, 6)
    expect(g.total).toBeCloseTo(g.cashToClose + g.cushion, 6)
    const str = goalForPrice(150_000, { ...base, strategy: 'A' }, a)
    expect(str.total - g.total).toBeCloseTo(a.strA.furnitureInitialCost, 6)
  })

  it('el mes en que llega es el primero con ahorro >= meta', () => {
    const r = computeSavingsPlan(base, a)
    expect(r.monthsToGoal).not.toBeNull()
    const m = r.monthsToGoal!
    expect(r.timeline[m].savings).toBeGreaterThanOrEqual(r.timeline[m].goal)
    expect(r.timeline[m - 1].savings).toBeLessThan(r.timeline[m - 1].goal)
  })

  it('si ya alcanza, es el mes 0; sin ahorro y con faltante, nunca llega', () => {
    expect(computeSavingsPlan({ ...base, currentSavings: 1_000_000 }, a).monthsToGoal).toBe(0)
    expect(computeSavingsPlan({ ...base, monthlySavings: 0, savingsReturnPct: 0 }, a).monthsToGoal).toBeNull()
  })

  it('ahorrar lo requerido para N meses llega en N meses', () => {
    for (const n of [12, 24, 36]) {
      const req = requiredMonthlySavings(base, a, n)
      const r = computeSavingsPlan({ ...base, monthlySavings: req + 0.01 }, a)
      expect(r.monthsToGoal).toBe(n)
    }
  })

  it('el precio máximo de hoy deja la meta igual al ahorro', () => {
    const p = maxAffordablePriceToday(base, a)
    expect(goalForPrice(p, base, a).total).toBeCloseTo(base.currentSavings, 0)
  })
})
