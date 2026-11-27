import { describe, expect, it } from 'vitest'
import { defaultGlobalAssumptions, type GlobalAssumptions } from './assumptions'
import { computeBuyNowVsWait, type BuyVsWaitInputs } from './buyNowVsWait'
import { emptyPropertyData, type Property } from './schema'

function genericProperty(overrides: Partial<Property> = {}): Property {
  return {
    ...(emptyPropertyData() as unknown as Property),
    id: 'g',
    precio: 150_000,
    hoa_mensual: 500,
    renta_ltr_mercado: 1500,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  }
}

function inputs(over: Partial<BuyVsWaitInputs> = {}, a: GlobalAssumptions = defaultGlobalAssumptions()): BuyVsWaitInputs {
  return {
    property: genericProperty(),
    a,
    scenario: 'B',
    downPaymentPct: 0.35,
    plan: { currentSavings: 100_000, monthlySavings: 3_000, savingsReturnPct: 0.04, priceGrowthPct: 0.03, cushionMonths: 6 },
    horizonYears: 10,
    ...over,
  }
}

describe('computeBuyNowVsWait', () => {
  it('no comprar = solo ahorro compuesto + aportes', () => {
    const r = computeBuyNowVsWait(inputs({ plan: { currentSavings: 100_000, monthlySavings: 1_000, savingsReturnPct: 0, priceGrowthPct: 0.03, cushionMonths: 6 } }))
    const nb = r.strategies.noBuy
    expect(nb.purchaseMonth).toBeNull()
    expect(nb.timeline[12].netWorth).toBeCloseTo(112_000, 6)
    expect(nb.timeline[120].netWorth).toBeCloseTo(220_000, 6)
  })

  it('con préstamo compra antes que esperando cash', () => {
    const r = computeBuyNowVsWait(inputs())
    expect(r.strategies.loan.purchaseMonth).toBe(0)
    expect(r.strategies.waitCash.purchaseMonth!).toBeGreaterThan(0)
  })

  it('al comprar, el ahorro baja exactamente lo gastado al cerrar', () => {
    const r = computeBuyNowVsWait(inputs())
    const loan = r.strategies.loan
    expect(loan.timeline[0].savings).toBeCloseTo(100_000 - loan.cashSpentAtClose, 6)
    expect(loan.timeline[0].loanBalance).toBeCloseTo(loan.loanAmt, 6)
  })

  it('compra solo cuando el ahorro cubre lo que se gasta + colchón/reservas', () => {
    const r = computeBuyNowVsWait(inputs())
    const w = r.strategies.waitCash
    const m = w.purchaseMonth!
    const need = w.cashSpentAtClose + w.liquidityRequired
    // Antes de comprar, el camino de ahorro es el mismo que "no comprar".
    expect(r.strategies.noBuy.timeline[m].savings).toBeGreaterThanOrEqual(need)
    expect(r.strategies.noBuy.timeline[m - 1].savings).toBeLessThan(need)
    expect(w.timeline[m].savings).toBeGreaterThanOrEqual(w.liquidityRequired - 1e-6)
  })

  it('precancelar deja sin deuda antes y paga menos intereses que el préstamo normal', () => {
    const r = computeBuyNowVsWait(inputs())
    const loan = r.strategies.loan
    const pre = r.strategies.loanPrepay
    expect(pre.debtFreeMonth).not.toBeNull()
    expect(loan.debtFreeMonth).toBeNull() // 30 años, horizonte 10
    expect(pre.totalInterest).toBeLessThan(loan.totalInterest)
  })

  it('con deuda muy cara gana no endeudarse; con deuda gratis y apreciación alta gana el préstamo', () => {
    const a = defaultGlobalAssumptions()
    const expensive = { ...a, financing: { ...a.financing, interestRatePct: 0.15, dscrMinThreshold: 0 } }
    const cheap = { ...a, financing: { ...a.financing, interestRatePct: 0, dscrMinThreshold: 0 } }
    const rExp = computeBuyNowVsWait(inputs({}, expensive))
    expect(rExp.best).not.toBe('loan')
    const rCheap = computeBuyNowVsWait(inputs({ plan: { currentSavings: 100_000, monthlySavings: 3_000, savingsReturnPct: 0.0, priceGrowthPct: 0.08, cushionMonths: 6 } }, cheap))
    expect(['loan', 'loanPrepay']).toContain(rCheap.best)
  })

  it('una estrategia que el lender no aprobaría nunca es la mejor', () => {
    const a = defaultGlobalAssumptions()
    const strict = { ...a, financing: { ...a.financing, dscrMinThreshold: 99, interestRatePct: 0 } }
    const r = computeBuyNowVsWait(inputs({ plan: { currentSavings: 100_000, monthlySavings: 3_000, savingsReturnPct: 0, priceGrowthPct: 0.1, cushionMonths: 6 } }, strict))
    expect(r.strategies.loan.lenderApproves).toBe(false)
    expect(['waitCash', 'noBuy']).toContain(r.best)
  })

  it('el patrimonio descuenta los costos de venta y el saldo del préstamo', () => {
    const a = defaultGlobalAssumptions()
    const r = computeBuyNowVsWait(inputs({}, a))
    const t = r.strategies.loan.timeline[0]
    expect(t.netWorth).toBeCloseTo(t.savings + t.propertyValue * (1 - a.projection.sellingCostsPct) - t.loanBalance, 6)
  })
})
