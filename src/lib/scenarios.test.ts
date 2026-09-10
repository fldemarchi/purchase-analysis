import { describe, expect, it } from 'vitest'
import { defaultGlobalAssumptions } from './assumptions'
import { lenderDscr } from './finance'
import { newPropertyId, type Property } from './schema'
import {
  compareScenarios,
  computeDscrTargets,
  computeFinancing,
  computeFullAnalysis,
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
