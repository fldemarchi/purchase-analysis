import { describe, expect, it } from 'vitest'
import { defaultGlobalAssumptions } from './assumptions'
import { lenderDscr } from './finance'
import { newPropertyId, type Property } from './schema'
import {
  compareScenarios,
  computeDscrTargets,
  computeFinancing,
  computeFullAnalysis,
  computeLoanLevels,
  computeScenarioA,
  computeScenarioB,
  computeSirsReserve,
  projectYears,
} from './scenarios'

function makeProperty(overrides: Partial<Property> = {}): Property {
  const now = new Date().toISOString()
  return {
    id: newPropertyId(),
    url: 'https://example.com/listing/1',
    direccion: '123 Ocean Dr, Miami Beach, FL',
    zip: '33139',
    zona: 'Miami Beach',
    precio: 300_000,
    beds: 2,
    baths: 2,
    sqft: 900,
    año: 1995,
    tipo: 'Condo',
    piso: 5,
    hoa_mensual: 800,
    impuestos_anuales: 6000,
    zestimate: 305_000,
    rent_zestimate: 2800,
    dias_publicado: 30,
    pileta: true,
    gym: true,
    cochera: false,
    min_dias_alquiler: 1,
    str_permitido: 'permitido',
    adr_estimado: 220,
    ocupacion_estimada: 0.65,
    renta_ltr_mercado: 2900,
    seguro_estimado: 3500,
    flood_zone: 'AE',
    assessment_pendiente: 0,
    reservas_hoa_estado: 'saludable',
    notas: null,
    fotos: null,
    interesante: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

describe('computeFinancing', () => {
  it('calcula loan, PI y cash to close consistentes', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty()
    const financing = computeFinancing(property, a, a.strA.furnitureInitialCost)
    expect(financing.loanAmt).toBeCloseTo(300_000 * 0.65, 2)
    expect(financing.monthlyPI).toBeGreaterThan(0)
    expect(financing.cashToClose).toBeGreaterThan(300_000 * 0.35) // incluye closing + reservas + amoblado
  })
})

describe('computeScenarioA (STR)', () => {
  it('es viable cuando min_dias_alquiler <= avgStayNights', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty({ min_dias_alquiler: 1 })
    const financing = computeFinancing(property, a, a.strA.furnitureInitialCost)
    const result = computeScenarioA(property, a, financing)
    expect(result.viable).toBe(true)
  })

  it('es inviable cuando min_dias_alquiler > avgStayNights', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty({ min_dias_alquiler: 30 })
    const financing = computeFinancing(property, a, a.strA.furnitureInitialCost)
    const result = computeScenarioA(property, a, financing)
    expect(result.viable).toBe(false)
    expect(result.viabilityReason).toContain('30')
  })

  it('el uso personal reduce las noches disponibles vs 0 uso personal', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty()
    const financing = computeFinancing(property, a, a.strA.furnitureInitialCost)

    const withPersonalUse = computeScenarioA(property, a, financing)
    const noPersonalUse = computeScenarioA(
      property,
      { ...a, strA: { ...a.strA, personalUseByMonth: Array(12).fill(0) } },
      financing,
    )
    expect(withPersonalUse.occupiedNightsTotal).toBeLessThan(noPersonalUse.occupiedNightsTotal)
  })

  it('detecta warning IRS cuando el uso personal supera 14 días', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty()
    const financing = computeFinancing(property, a, a.strA.furnitureInitialCost)
    const result = computeScenarioA(property, a, financing)
    // default personalUseByMonth suma 21 días > umbral de 14
    expect(result.irsPersonalUseWarning).toBe(true)
  })
})

describe('computeScenarioB (LTR)', () => {
  it('usa renta_ltr_mercado como fuente primaria', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty({ renta_ltr_mercado: 3000, rent_zestimate: 2800 })
    const financing = computeFinancing(property, a, 0)
    const result = computeScenarioB(property, a, financing)
    expect(result.rentMonthly).toBe(3000)
    expect(result.rentSource).toBe('renta_ltr_mercado')
  })

  it('usa rent_zestimate como fallback si falta renta_ltr_mercado', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty({ renta_ltr_mercado: null, rent_zestimate: 2800 })
    const financing = computeFinancing(property, a, 0)
    const result = computeScenarioB(property, a, financing)
    expect(result.rentMonthly).toBe(2800)
    expect(result.rentSource).toBe('rent_zestimate')
  })

  it('sin ningún dato de renta, EGI es 0', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty({ renta_ltr_mercado: null, rent_zestimate: null })
    const financing = computeFinancing(property, a, 0)
    const result = computeScenarioB(property, a, financing)
    expect(result.rentSource).toBe('missing')
    expect(result.egi).toBe(0)
  })
})

describe('compareScenarios', () => {
  it('produce un veredicto y un cálculo de punto de indiferencia', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty()
    const financing = computeFinancing(property, a, a.strA.furnitureInitialCost)
    const resultA = computeScenarioA(property, a, financing)
    const resultB = computeScenarioB(property, a, financing)
    const cashToCloseA = financing.cashToClose
    const cashToCloseB = financing.cashToClose - a.strA.furnitureInitialCost
    const comparison = compareScenarios(resultA, resultB, cashToCloseA, cashToCloseB)
    expect(['A', 'B', 'empate']).toContain(comparison.cashWinner)
    expect(comparison.verdictLabel.length).toBeGreaterThan(0)
    expect(comparison.initialCashDiff).toBeCloseTo(a.strA.furnitureInitialCost, 2)
  })
})

describe('projectYears', () => {
  it('el equity crece con el tiempo (apreciación + amortización)', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty()
    const financing = computeFinancing(property, a, 0)
    const resultB = computeScenarioB(property, a, financing)
    const rows = projectYears(
      property.precio ?? 0,
      financing.loanAmt,
      a.financing.interestRatePct,
      a.financing.loanTermYears,
      resultB.noi,
      financing.annualDebtServiceAmt,
      a,
      10,
    )
    expect(rows).toHaveLength(10)
    expect(rows[9].equity).toBeGreaterThan(rows[0].equity)
    expect(rows[9].loanBalance).toBeLessThan(rows[0].loanBalance)
  })
})

describe('computeDscrTargets', () => {
  it('si ya cumple el DSCR mínimo, no sugiere cambios', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty({ hoa_mensual: 200, renta_ltr_mercado: 4000 })
    const aHighDown = { ...a, financing: { ...a.financing, downPaymentPct: 0.9 } }
    const result = computeDscrTargets(property, aHighDown, 'B')
    expect(result.achievable).toBe(true)
    expect(result.alreadyMeetsTarget).toBe(true)
    expect(result.requiredDownPaymentPct).toBeNull()
    expect(result.requiredMaxPrice).toBeNull()
  })

  it('si el NOI ya es negativo, no es alcanzable con ningún financiamiento', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty({ hoa_mensual: 5000, renta_ltr_mercado: 500 })
    const result = computeDscrTargets(property, a, 'B')
    expect(result.achievable).toBe(false)
    expect(result.requiredDownPaymentPct).toBeNull()
    expect(result.requiredMaxPrice).toBeNull()
  })

  it('el down payment sugerido efectivamente alcanza el DSCR mínimo', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty()
    const result = computeDscrTargets(property, a, 'B')
    expect(result.achievable).toBe(true)
    expect(result.alreadyMeetsTarget).toBe(false)
    expect(result.requiredDownPaymentPct).not.toBeNull()

    const aAdjusted = { ...a, financing: { ...a.financing, downPaymentPct: result.requiredDownPaymentPct as number } }
    const financing = computeFinancing(property, aAdjusted, 0)
    const resultB = computeScenarioB(property, aAdjusted, financing)
    const pitia = financing.annualDebtServiceAmt + resultB.hoaAnnual + resultB.propertyTaxAnnual + resultB.insuranceAnnual
    const dscrAtSuggested = lenderDscr(resultB.grossAnnualRent, pitia)
    expect(dscrAtSuggested).toBeGreaterThanOrEqual(a.financing.dscrMinThreshold - 0.01)
  })

  it('el precio máximo sugerido efectivamente alcanza el DSCR mínimo', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty()
    const result = computeDscrTargets(property, a, 'B')
    expect(result.requiredMaxPrice).not.toBeNull()
    expect(result.requiredMaxPrice as number).toBeLessThan(property.precio ?? 0)

    const adjustedProperty = { ...property, precio: result.requiredMaxPrice as number }
    const financing = computeFinancing(adjustedProperty, a, 0)
    const resultB = computeScenarioB(adjustedProperty, a, financing)
    const pitia = financing.annualDebtServiceAmt + resultB.hoaAnnual + resultB.propertyTaxAnnual + resultB.insuranceAnnual
    const dscrAtSuggested = lenderDscr(resultB.grossAnnualRent, pitia)
    expect(dscrAtSuggested).toBeCloseTo(a.financing.dscrMinThreshold, 1)
  })
})

describe('computeSirsReserve', () => {
  it('reservas saludables reducen la reserva SIRS vs el default', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty({ reservas_hoa_estado: 'saludable' })
    expect(computeSirsReserve(property, a)).toBeCloseTo(a.operating.sirsReserveAnnualDefault * a.operating.sirsReserveHealthyMultiplier, 2)
  })

  it('reservas insuficientes aumentan la reserva SIRS vs el default', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty({ reservas_hoa_estado: 'insuficiente' })
    expect(computeSirsReserve(property, a)).toBeCloseTo(a.operating.sirsReserveAnnualDefault * a.operating.sirsReserveInsufficientMultiplier, 2)
  })

  it('sin dato (desconocido o null) usa el default sin ajustar', () => {
    const a = defaultGlobalAssumptions()
    expect(computeSirsReserve(makeProperty({ reservas_hoa_estado: 'desconocido' }), a)).toBe(a.operating.sirsReserveAnnualDefault)
    expect(computeSirsReserve(makeProperty({ reservas_hoa_estado: null }), a)).toBe(a.operating.sirsReserveAnnualDefault)
  })

  it('el ajuste se refleja en el NOI de ambos escenarios', () => {
    const a = defaultGlobalAssumptions()
    const healthy = makeProperty({ reservas_hoa_estado: 'saludable' })
    const insufficient = makeProperty({ reservas_hoa_estado: 'insuficiente' })
    const financingHealthy = computeFinancing(healthy, a, 0)
    const financingInsufficient = computeFinancing(insufficient, a, 0)
    const noiHealthy = computeScenarioB(healthy, a, financingHealthy).noi
    const noiInsufficient = computeScenarioB(insufficient, a, financingInsufficient).noi
    expect(noiHealthy).toBeGreaterThan(noiInsufficient)
  })
})

describe('assessment_pendiente en cash to close', () => {
  it('un assessment pendiente aumenta el cash to close en esa misma cantidad', () => {
    const a = defaultGlobalAssumptions()
    const withoutAssessment = makeProperty({ assessment_pendiente: 0 })
    const withAssessment = makeProperty({ assessment_pendiente: 12_000 })
    const cashWithout = computeFinancing(withoutAssessment, a, 0).cashToClose
    const cashWith = computeFinancing(withAssessment, a, 0).cashToClose
    expect(cashWith - cashWithout).toBeCloseTo(12_000, 2)
  })
})

describe('DSCR de calificación (lender): renta bruta / PITIA', () => {
  it('DSCR B es exactamente grossAnnualRent / (debtService + HOA + tax + insurance)', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty()
    const analysis = computeFullAnalysis(property, a)
    expect(analysis.dscrB).toBeCloseTo(analysis.resultB.grossAnnualRent / analysis.pitiaB, 6)
    expect(analysis.pitiaB).toBeCloseTo(
      analysis.financingB.annualDebtServiceAmt + analysis.resultB.hoaAnnual + analysis.resultB.propertyTaxAnnual + analysis.resultB.insuranceAnnual,
      2,
    )
  })

  it('el mantenimiento de la LLC NO afecta el DSCR, pero sí el NOI/cash flow', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty()
    const cheapLlc = { ...a, financing: { ...a.financing, llcAnnualMaintenance: 0 } }
    const expensiveLlc = { ...a, financing: { ...a.financing, llcAnnualMaintenance: 5_000 } }
    const analysisCheap = computeFullAnalysis(property, cheapLlc)
    const analysisExpensive = computeFullAnalysis(property, expensiveLlc)
    expect(analysisCheap.dscrB).toBeCloseTo(analysisExpensive.dscrB, 6)
    expect(analysisCheap.resultB.noi).toBeGreaterThan(analysisExpensive.resultB.noi)
  })

  it('management fee, mantenimiento general y reserva SIRS tampoco afectan el DSCR', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty()
    const lowOpex = {
      ...a,
      ltrB: { ...a.ltrB, managementFeePct: 0 },
      operating: { ...a.operating, maintenancePctOfGrossIncomeAnnual: 0, sirsReserveAnnualDefault: 0 },
    }
    const analysisBase = computeFullAnalysis(property, a)
    const analysisLowOpex = computeFullAnalysis(property, lowOpex)
    expect(analysisBase.dscrB).toBeCloseTo(analysisLowOpex.dscrB, 6)
    expect(analysisLowOpex.resultB.noi).toBeGreaterThan(analysisBase.resultB.noi)
  })

  it('el DSCR de calificación es siempre >= al DSCR económico (NOI completo) equivalente', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty()
    const analysis = computeFullAnalysis(property, a)
    const economicDscrB = analysis.resultB.noi / analysis.financingB.annualDebtServiceAmt
    expect(analysis.dscrB).toBeGreaterThan(economicDscrB)
  })
})

describe('compra 100% cash', () => {
  it('no tiene préstamo ni servicio de deuda: el cash flow es el NOI completo', () => {
    const a = defaultGlobalAssumptions()
    const { cash, resultA, resultB } = computeFullAnalysis(makeProperty(), a)
    expect(cash.financingB.loanAmt).toBe(0)
    expect(cash.financingB.annualDebtServiceAmt).toBe(0)
    expect(cash.resultB.cashFlowAnnual).toBeCloseTo(cash.resultB.noi, 6)
    expect(cash.resultA.cashFlowAnnual).toBeCloseTo(cash.resultA.noi, 6)
    // La operación es idéntica: el NOI no depende de cómo se financió.
    expect(cash.resultB.noi).toBeCloseTo(resultB.noi, 6)
    expect(cash.resultA.noi).toBeCloseTo(resultA.noi, 6)
  })

  it('cash to close = precio + closing cash% + title + legales + LLC (+ amoblado en A + assessment)', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty({ assessment_pendiente: 4000 })
    const { cash } = computeFullAnalysis(property, a)
    const expectedB =
      300_000 * (1 + a.financing.cashClosingCostsPct) +
      a.financing.titleEstimate +
      a.financing.legalEstimate +
      a.financing.llcSetupCost +
      4000
    expect(cash.financingB.cashToClose).toBeCloseTo(expectedB, 6)
    expect(cash.financingA.cashToClose).toBeCloseTo(expectedB + a.strA.furnitureInitialCost, 6)
    // Sin costos de lender: ni appraisal ni reservas exigidas.
    expect(cash.financingB.cashToCloseBreakdown.appraisal).toBe(0)
    expect(cash.financingB.cashToCloseBreakdown.lenderReserves).toBe(0)
    expect(cash.financingB.cashToCloseBreakdown.extraCosts).toBeCloseTo(expectedB - 300_000, 6)
  })

  it('el desglose del cash to close suma exactamente el total (financiado y cash)', () => {
    const a = defaultGlobalAssumptions()
    const { financingA, cash } = computeFullAnalysis(makeProperty(), a)
    for (const f of [financingA, cash.financingA]) {
      const b = f.cashToCloseBreakdown
      const sum =
        b.downPayment + b.closingCosts + b.title + b.appraisal + b.legal + b.llcSetup + b.lenderReserves + b.furnishing + b.pendingAssessment
      expect(sum).toBeCloseTo(b.total, 6)
      expect(b.total).toBeCloseTo(f.cashToClose, 6)
    }
  })

  it('la proyección cash no tiene saldo de deuda: equity = valor de la propiedad', () => {
    const a = defaultGlobalAssumptions()
    const { cash } = computeFullAnalysis(makeProperty(), a)
    for (const row of cash.projectionRowsB) {
      expect(row.loanBalance).toBe(0)
      expect(row.equity).toBeCloseTo(row.propertyValue, 6)
    }
  })

  it('con apalancamiento negativo (tasa > cap rate) conviene cash; con tasa baja conviene financiar', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty()
    const expensiveDebt = { ...a, financing: { ...a.financing, interestRatePct: 0.12 } }
    const cheapDebt = { ...a, financing: { ...a.financing, interestRatePct: 0.0 }, projection: { ...a.projection, appreciationPctAnnual: 0.06 } }
    const y = a.projection.years[0]
    expect(computeFullAnalysis(property, expensiveDebt).financingVsCash.B[y].winner).toBe('cash')
    expect(computeFullAnalysis(property, cheapDebt).financingVsCash.B[y].winner).toBe('financiado')
  })

  it('con costo de oportunidad 0%, el NPV es la suma simple de los flujos', () => {
    const a = defaultGlobalAssumptions()
    const noOpp = { ...a, financing: { ...a.financing, opportunityCostPct: 0 } }
    const analysis = computeFullAnalysis(makeProperty(), noOpp)
    const y = a.projection.years[0]
    const rows = analysis.cash.projectionRowsB.filter((r) => r.year <= y)
    const expected = -analysis.cash.financingB.cashToClose + rows.reduce((s, r) => s + r.cashFlowThisYear, 0) + rows[rows.length - 1].netSaleProceedsIfSoldNow
    expect(analysis.financingVsCash.B[y].npvCash).toBeCloseTo(expected, 4)
  })
})

describe('computeLoanLevels (niveles de préstamo)', () => {
  it('arranca en el down payment mínimo del lender y termina en 100% cash', () => {
    const a = defaultGlobalAssumptions()
    const { rows } = computeLoanLevels(makeProperty(), a, 'B')
    expect(rows[0].downPaymentPct).toBeCloseTo(a.financing.lenderMinDownPaymentPct, 9)
    expect(rows[rows.length - 1].isCash).toBe(true)
    expect(rows[rows.length - 1].loanAmt).toBe(0)
    const higherMin = { ...a, financing: { ...a.financing, lenderMinDownPaymentPct: 0.4 } }
    expect(computeLoanLevels(makeProperty(), higherMin, 'B').rows.every((r) => r.downPaymentPct >= 0.4)).toBe(true)
  })

  it('el nivel igual al down payment actual coincide con el análisis financiado, y el de cash con el análisis cash', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty()
    const analysis = computeFullAnalysis(property, a)
    const { rows } = computeLoanLevels(property, a, 'B')
    const current = rows.find((r) => !r.isCash && Math.abs(r.downPaymentPct - a.financing.downPaymentPct) < 1e-9)!
    const cash = rows.find((r) => r.isCash)!
    const y = a.projection.years[0]
    expect(current.cashToClose).toBeCloseTo(analysis.financingB.cashToClose, 6)
    expect(current.cashFlowAnnual).toBeCloseTo(analysis.resultB.cashFlowAnnual, 6)
    expect(current.npvByYear[y]).toBeCloseTo(analysis.financingVsCash.B[y].npvFinanced, 4)
    expect(cash.cashToClose).toBeCloseTo(analysis.cash.financingB.cashToClose, 6)
    expect(cash.npvByYear[y]).toBeCloseTo(analysis.financingVsCash.B[y].npvCash, 4)
  })

  it('a más down payment, más cash para cerrar y menos cuota', () => {
    const { rows } = computeLoanLevels(makeProperty(), defaultGlobalAssumptions(), 'A')
    const financed = rows.filter((r) => !r.isCash)
    for (let i = 1; i < financed.length; i++) {
      expect(financed[i].cashToClose).toBeGreaterThan(financed[i - 1].cashToClose)
      expect(financed[i].monthlyPI).toBeLessThan(financed[i - 1].monthlyPI)
    }
  })

  it('el mejor nivel es viable y tiene el mayor VPN entre los viables', () => {
    const a = defaultGlobalAssumptions()
    const { rows, bestIndex, decisionYear } = computeLoanLevels(makeProperty(), a, 'B')
    if (bestIndex === null) {
      expect(rows.every((r) => !r.feasible)).toBe(true)
      return
    }
    expect(rows[bestIndex].feasible).toBe(true)
    for (const r of rows.filter((r) => r.feasible)) {
      expect(rows[bestIndex].npvByYear[decisionYear]).toBeGreaterThanOrEqual(r.npvByYear[decisionYear])
    }
  })

  it('deuda cara elige cash; deuda barata con apreciación elige el máximo préstamo viable', () => {
    const a = defaultGlobalAssumptions()
    const property = makeProperty()
    const expensive = { ...a, financing: { ...a.financing, interestRatePct: 0.12 } }
    const cheap = { ...a, financing: { ...a.financing, interestRatePct: 0.01 }, projection: { ...a.projection, appreciationPctAnnual: 0.06 } }
    const e = computeLoanLevels(property, expensive, 'B')
    expect(e.bestIndex).not.toBeNull()
    expect(e.rows[e.bestIndex!].isCash).toBe(true)
    const c = computeLoanLevels(property, cheap, 'B')
    expect(c.bestIndex).not.toBeNull()
    const firstFeasible = c.rows.findIndex((r) => r.feasible)
    expect(c.bestIndex).toBe(firstFeasible)
    expect(c.rows[c.bestIndex!].isCash).toBe(false)
  })

  it('marca como no viable un nivel con DSCR bajo el mínimo', () => {
    const a = defaultGlobalAssumptions()
    const strict = { ...a, financing: { ...a.financing, dscrMinThreshold: 50 } }
    const { rows, bestIndex } = computeLoanLevels(makeProperty(), strict, 'B')
    for (const r of rows.filter((r) => !r.isCash)) {
      expect(r.feasible).toBe(false)
      expect(r.issues.some((m) => m.startsWith('DSCR'))).toBe(true)
    }
    if (bestIndex !== null) expect(rows[bestIndex].isCash).toBe(true)
  })
})
