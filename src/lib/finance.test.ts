import { describe, expect, it } from 'vitest'
import {
  amortizationSchedule,
  annualDebtService,
  annualDepreciation,
  breakEvenOccupancyA,
  breakEvenRentB,
  capRate,
  cashFlow,
  cashOnCash,
  dscr,
  firptaWithholding,
  lenderDscr,
  grm,
  irr,
  loanAmount,
  loanAmountFromPayment,
  loanBalanceAfterYears,
  netSaleProceeds,
  noi,
  npv,
  personalUseIndifferenceNights,
  pmt,
  projectedValue,
  totalCashToClose,
} from './finance'

describe('loanAmount', () => {
  it('aplica el down payment sobre el precio', () => {
    expect(loanAmount(300_000, 0.35)).toBeCloseTo(195_000, 6)
  })
})

describe('pmt', () => {
  it('calcula la cuota clásica de un préstamo a 30 años / 6%', () => {
    // Valor de referencia estándar (calculadoras de amortización): ~599.55
    expect(pmt(100_000, 0.06, 30)).toBeCloseTo(599.55, 1)
  })

  it('con tasa 0 es simplemente principal / n cuotas', () => {
    expect(pmt(120_000, 0, 10)).toBeCloseTo(120_000 / 120, 6)
  })

  it('con n <= 0 devuelve 0', () => {
    expect(pmt(100_000, 0.05, 0)).toBe(0)
  })
})

describe('loanAmountFromPayment', () => {
  it('es la inversa de pmt (con tasa)', () => {
    const principal = 200_000
    const payment = pmt(principal, 0.075, 30)
    expect(loanAmountFromPayment(payment, 0.075, 30)).toBeCloseTo(principal, 4)
  })

  it('es la inversa de pmt (tasa 0)', () => {
    const principal = 120_000
    const payment = pmt(principal, 0, 10)
    expect(loanAmountFromPayment(payment, 0, 10)).toBeCloseTo(principal, 6)
  })

  it('con n <= 0 devuelve 0', () => {
    expect(loanAmountFromPayment(500, 0.05, 0)).toBe(0)
  })
})

describe('amortizationSchedule / loanBalanceAfterYears', () => {
  it('el saldo llega a ~0 al final del plazo', () => {
    const schedule = amortizationSchedule(200_000, 0.07, 30)
    expect(schedule).toHaveLength(360)
    expect(schedule[359].balance).toBeCloseTo(0, 2)
  })

  it('la suma de capital amortizado a 30 años iguala el principal', () => {
    const schedule = amortizationSchedule(200_000, 0.07, 30)
    const totalPrincipal = schedule.reduce((s, r) => s + r.principal, 0)
    expect(totalPrincipal).toBeCloseTo(200_000, 1)
  })

  it('el saldo a mitad de camino es mayor a 0 y menor al principal', () => {
    const { balance } = loanBalanceAfterYears(200_000, 0.07, 30, 15)
    expect(balance).toBeGreaterThan(0)
    expect(balance).toBeLessThan(200_000)
  })

  it('con 0 años transcurridos el saldo es igual al principal', () => {
    const { balance, cumulativePrincipal } = loanBalanceAfterYears(200_000, 0.07, 30, 0)
    expect(balance).toBe(200_000)
    expect(cumulativePrincipal).toBe(0)
  })
})

describe('noi / cashFlow / dscr / capRate / cashOnCash / grm', () => {
  it('NOI = ingreso efectivo - gastos operativos', () => {
    expect(noi(50_000, 20_000)).toBe(30_000)
  })

  it('cash flow = NOI - servicio de deuda anual', () => {
    expect(cashFlow(30_000, 25_000)).toBe(5_000)
  })

  it('annualDebtService = cuota mensual * 12', () => {
    expect(annualDebtService(1_200)).toBe(14_400)
  })

  it('DSCR = NOI / servicio de deuda', () => {
    expect(dscr(30_000, 25_000)).toBeCloseTo(1.2, 6)
  })

  it('DSCR sin deuda es infinito', () => {
    expect(dscr(30_000, 0)).toBe(Number.POSITIVE_INFINITY)
  })

  it('cap rate = NOI / precio', () => {
    expect(capRate(30_000, 300_000)).toBeCloseTo(0.1, 6)
  })

  it('cash-on-cash = cash flow anual / cash invertido', () => {
    expect(cashOnCash(6_000, 60_000)).toBeCloseTo(0.1, 6)
  })

  it('GRM = precio / ingreso bruto anual', () => {
    expect(grm(300_000, 36_000)).toBeCloseTo(8.3333, 3)
  })
})

describe('lenderDscr', () => {
  it('renta bruta / PITIA, sin descontar vacancy/management/mantenimiento', () => {
    // $3000/mes de renta bruta, PITIA = $2500/mes -> DSCR = 1.2
    expect(lenderDscr(36_000, 30_000)).toBeCloseTo(1.2, 6)
  })

  it('sin PITIA (100% cash, sin HOA/tax/insurance) es infinito', () => {
    expect(lenderDscr(36_000, 0)).toBe(Number.POSITIVE_INFINITY)
  })

  it('es siempre >= al DSCR económico completo (que sí descuenta opex)', () => {
    // Mismo denominador base, pero el NOI económico (con opex descontado) es menor
    // a la renta bruta, así que el DSCR económico nunca puede superar al de lender.
    const grossRent = 40_000
    const opex = 10_000
    const pitia = 25_000
    const economicNoi = grossRent - opex
    expect(lenderDscr(grossRent, pitia)).toBeGreaterThan(dscr(economicNoi, pitia))
  })
})

describe('totalCashToClose', () => {
  it('suma down + closing + line items + reservas + amoblado + assessment pendiente', () => {
    const total = totalCashToClose({
      price: 300_000,
      downPaymentPct: 0.35,
      closingCostsPct: 0.03,
      titleEstimate: 1_500,
      appraisalEstimate: 650,
      legalEstimate: 2_500,
      llcSetupCost: 500,
      lenderReservesMonths: 6,
      monthlyPiti: 2_000,
      furnishingCost: 15_000,
      pendingAssessment: 8_000,
    })
    // down 105000 + closing 9000 + 1500+650+2500+500 + reservas 12000 + furnishing 15000 + assessment 8000
    expect(total).toBeCloseTo(105_000 + 9_000 + 1_500 + 650 + 2_500 + 500 + 12_000 + 15_000 + 8_000, 2)
  })

  it('sin assessment pendiente no suma nada extra', () => {
    const base = { price: 300_000, downPaymentPct: 0.35, closingCostsPct: 0.03, titleEstimate: 0, appraisalEstimate: 0, legalEstimate: 0, llcSetupCost: 0, lenderReservesMonths: 0, monthlyPiti: 0, furnishingCost: 0 }
    expect(totalCashToClose({ ...base, pendingAssessment: 0 })).toBeCloseTo(300_000 * 0.35 + 300_000 * 0.03, 2)
  })
})

describe('breakEvenOccupancyA', () => {
  it('calcula la ocupación mínima para cubrir costos fijos', () => {
    // netPerNight = 200*0.77 - 50 = 104; breakeven = 20000 / (365*104)
    const result = breakEvenOccupancyA(20_000, 200, 0.77, 50)
    expect(result).toBeCloseTo(20_000 / (365 * 104), 6)
  })

  it('si el neto por noche es <= 0, es inviable (infinito)', () => {
    expect(breakEvenOccupancyA(20_000, 50, 0.77, 100)).toBe(Number.POSITIVE_INFINITY)
  })
})

describe('breakEvenRentB', () => {
  it('calcula la renta mensual mínima para cubrir costos + deuda', () => {
    const result = breakEvenRentB(10_000, 14_000, 0.06, 0.09)
    const factor = 0.94 * 0.91
    expect(result).toBeCloseTo(24_000 / (12 * factor), 6)
  })
})

describe('npv / irr', () => {
  it('NPV a la propia IRR es ~0', () => {
    const cashflows = [-1_000, 1_100]
    expect(npv(0.1, cashflows)).toBeCloseTo(0, 6)
  })

  it('IRR de un flujo simple de un período', () => {
    const result = irr([-1_000, 1_100])
    expect(result).not.toBeNull()
    expect(result as number).toBeCloseTo(0.1, 4)
  })

  it('IRR de un flujo multi-período con venta final', () => {
    // -100 invertidos, +10 anuales por 4 años, +120 en la venta el año 5 (total año5 = 130)
    const cashflows = [-100, 10, 10, 10, 10, 130]
    const result = irr(cashflows)
    expect(result).not.toBeNull()
    // NPV a la tasa encontrada debe ser ~0
    expect(npv(result as number, cashflows)).toBeCloseTo(0, 4)
  })

  it('devuelve null si no hay cambio de signo', () => {
    expect(irr([100, 200, 300])).toBeNull()
  })
})

describe('projectedValue', () => {
  it('aplica apreciación compuesta anual', () => {
    expect(projectedValue(300_000, 0.03, 5)).toBeCloseTo(300_000 * Math.pow(1.03, 5), 2)
  })
})

describe('firptaWithholding / netSaleProceeds', () => {
  it('FIRPTA por defecto es 15% del precio bruto de venta', () => {
    expect(firptaWithholding(400_000)).toBe(60_000)
  })

  it('netSaleProceeds resta deuda, costos de venta y FIRPTA', () => {
    const proceeds = netSaleProceeds({
      salePrice: 400_000,
      loanBalance: 150_000,
      sellingCostsPct: 0.07,
      firptaPct: 0.15,
      applyFirpta: true,
    })
    // 400000 - 150000 - 28000 (7%) - 60000 (15%) = 162000
    expect(proceeds).toBeCloseTo(162_000, 2)
  })

  it('sin FIRPTA, el equity neto es mayor', () => {
    const withFirpta = netSaleProceeds({
      salePrice: 400_000,
      loanBalance: 150_000,
      sellingCostsPct: 0.07,
      firptaPct: 0.15,
      applyFirpta: true,
    })
    const withoutFirpta = netSaleProceeds({
      salePrice: 400_000,
      loanBalance: 150_000,
      sellingCostsPct: 0.07,
      firptaPct: 0.15,
      applyFirpta: false,
    })
    expect(withoutFirpta).toBeGreaterThan(withFirpta)
  })
})

describe('annualDepreciation', () => {
  it('divide el valor del edificio por 27.5 años', () => {
    expect(annualDepreciation(275_000)).toBe(10_000)
  })
})

describe('personalUseIndifferenceNights', () => {
  it('encuentra el punto donde A deja de convenir frente a B', () => {
    // Cash flow A puro cae $50 por cada noche personal usada (se pierde esa noche de alquiler),
    // partiendo de 8000 en 0 noches. Valor imputado = $30/noche (menor al costo de oportunidad).
    // total(n) = 8000 - 50n + 30n = 8000 - 20n
    const cashFlowB = 7_000
    const cashFlowAAtNights = (nights: number) => 8_000 - 50 * nights
    const nights = personalUseIndifferenceNights(cashFlowB, cashFlowAAtNights, 30, 60)
    // 8000 - 20n >= 7000  =>  n <= 50
    expect(nights).toBe(50)
  })

  it('devuelve null si nunca alcanza a B', () => {
    const nights = personalUseIndifferenceNights(100_000, () => 1_000, 10, 30)
    expect(nights).toBeNull()
  })
})
