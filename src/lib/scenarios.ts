/**
 * Motor de escenarios: combina una Property + GlobalAssumptions (ya mergeados con
 * overrides de la propiedad) y calcula Escenario A (STR con uso personal) y
 * Escenario B (LTR sin uso personal) en paralelo, más la comparación entre ambos.
 *
 * Todas las fórmulas atómicas viven en `finance.ts`; acá solo se arma el modelo de
 * ingresos/egresos específico de alquiler de Miami y se los combina.
 */
import type { GlobalAssumptions } from './assumptions'
import * as fin from './finance'
import type { Property } from './schema'

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

// ---------------------------------------------------------------------------
// Financiamiento (compartido entre A y B)
// ---------------------------------------------------------------------------

export interface InsuranceBreakdown {
  ho6: number
  wind: number
  flood: number
  total: number
  source: 'listing' | 'estimated'
}

/**
 * Si el listing trae `seguro_estimado`, se usa ese total y se prorratea en las tres
 * líneas usando las proporciones de los defaults (queda marcado como "inferido").
 * Si no, se estima todo desde los % globales sobre precio (+ flood flat default).
 */
export function computeInsuranceBreakdown(property: Property, a: GlobalAssumptions): InsuranceBreakdown {
  const price = property.precio ?? 0
  const estHo6 = price * a.taxesInsurance.insuranceHo6PctOfPrice
  const estWind = price * a.taxesInsurance.insuranceWindPctOfPrice
  const estFlood = a.taxesInsurance.insuranceFloodAnnualDefault
  const estTotal = estHo6 + estWind + estFlood

  if (property.seguro_estimado != null && estTotal > 0) {
    const scale = property.seguro_estimado / estTotal
    return {
      ho6: estHo6 * scale,
      wind: estWind * scale,
      flood: estFlood * scale,
      total: property.seguro_estimado,
      source: 'listing',
    }
  }
  return { ho6: estHo6, wind: estWind, flood: estFlood, total: estTotal, source: 'estimated' }
}

/**
 * Reserva SIRS/special assessments ajustada por el estado real de las reservas del HOA
 * (`reservas_hoa_estado`, típicamente confirmado por "reserves fully funded" / "milestone
 * inspection" en la descripción del listing, o lo contrario). Sin dato, se usa el default
 * global tal cual.
 */
export function computeSirsReserve(property: Property, a: GlobalAssumptions): number {
  const base = a.operating.sirsReserveAnnualDefault
  if (property.reservas_hoa_estado === 'saludable') return base * a.operating.sirsReserveHealthyMultiplier
  if (property.reservas_hoa_estado === 'insuficiente') return base * a.operating.sirsReserveInsufficientMultiplier
  return base
}

export interface FinancingResult {
  loanAmt: number
  monthlyPI: number
  annualDebtServiceAmt: number
  annualPropertyTax: number
  insurance: InsuranceBreakdown
  monthlyPitiAmt: number
  cashToClose: number
  /** Desglose de lo que se paga para cerrar (down, closing, title, legales, LLC, reservas, amoblado...). */
  cashToCloseBreakdown: fin.CashToCloseBreakdown
}

export function computeFinancing(
  property: Property,
  a: GlobalAssumptions,
  furnishingCost: number,
): FinancingResult {
  const price = property.precio ?? 0
  const loanAmt = fin.loanAmount(price, a.financing.downPaymentPct)
  const monthlyPI = fin.pmt(loanAmt, a.financing.interestRatePct, a.financing.loanTermYears)
  const annualPropertyTax = price * a.taxesInsurance.propertyTaxRatePct
  const insurance = computeInsuranceBreakdown(property, a)
  const monthlyHoa = property.hoa_mensual ?? 0
  const monthlyPitiAmt = fin.monthlyPiti(monthlyPI, annualPropertyTax, insurance.total, monthlyHoa)
  const annualDebtServiceAmt = fin.annualDebtService(monthlyPI)
  const breakdown = fin.cashToCloseBreakdown({
    price,
    downPaymentPct: a.financing.downPaymentPct,
    closingCostsPct: a.financing.closingCostsPct,
    titleEstimate: a.financing.titleEstimate,
    appraisalEstimate: a.financing.appraisalEstimate,
    legalEstimate: a.financing.legalEstimate,
    llcSetupCost: a.financing.llcSetupCost,
    lenderReservesMonths: a.financing.lenderReservesMonths,
    monthlyPiti: monthlyPitiAmt,
    furnishingCost,
    pendingAssessment: property.assessment_pendiente ?? 0,
  })
  return {
    loanAmt,
    monthlyPI,
    annualDebtServiceAmt,
    annualPropertyTax,
    insurance,
    monthlyPitiAmt,
    cashToClose: breakdown.total,
    cashToCloseBreakdown: breakdown,
  }
}

/**
 * Compra 100% cash: sin préstamo ni servicio de deuda. Se quitan los costos que solo existen
 * por tener un lender (appraisal, reservas exigidas, puntos y cargos del préstamo dentro del
 * closing %), y se usa `cashClosingCostsPct` en lugar de `closingCostsPct`. Impuestos, seguro,
 * HOA, LLC, legales y title se mantienen: son costos de ser dueño / de cerrar, no del préstamo.
 */
export function computeCashFinancing(
  property: Property,
  a: GlobalAssumptions,
  furnishingCost: number,
): FinancingResult {
  const price = property.precio ?? 0
  const annualPropertyTax = price * a.taxesInsurance.propertyTaxRatePct
  const insurance = computeInsuranceBreakdown(property, a)
  const monthlyHoa = property.hoa_mensual ?? 0
  const monthlyPitiAmt = fin.monthlyPiti(0, annualPropertyTax, insurance.total, monthlyHoa)
  const breakdown = fin.cashToCloseBreakdown({
    price,
    downPaymentPct: 1,
    closingCostsPct: a.financing.cashClosingCostsPct,
    titleEstimate: a.financing.titleEstimate,
    appraisalEstimate: 0,
    legalEstimate: a.financing.legalEstimate,
    llcSetupCost: a.financing.llcSetupCost,
    lenderReservesMonths: 0,
    monthlyPiti: monthlyPitiAmt,
    furnishingCost,
    pendingAssessment: property.assessment_pendiente ?? 0,
  })
  return {
    loanAmt: 0,
    monthlyPI: 0,
    annualDebtServiceAmt: 0,
    annualPropertyTax,
    insurance,
    monthlyPitiAmt,
    cashToClose: breakdown.total,
    cashToCloseBreakdown: breakdown,
  }
}

// ---------------------------------------------------------------------------
// Escenario A: Short-term rental con uso personal
// ---------------------------------------------------------------------------

export interface MonthBreakdownA {
  month: number
  daysInMonth: number
  personalUseDays: number
  availableDays: number
  occupiedNights: number
  adr: number
  rentRevenue: number
  numStays: number
}

export interface ScenarioAResult {
  viable: boolean
  viabilityReason: string | null
  legalStatus: Property['str_permitido']
  months: MonthBreakdownA[]
  occupiedNightsTotal: number
  personalNightsTotal: number
  numStaysTotal: number
  blendedAdr: number
  rentRevenue: number
  cleaningIncome: number
  cleaningCost: number
  grossRevenue: number
  platformFee: number
  managementFee: number
  lodgingTaxTotal: number
  lodgingTaxBreakdown: { state: number; county: number; tourist: number }
  licenseCost: number
  hoaAnnual: number
  propertyTaxAnnual: number
  insuranceAnnual: number
  utilitiesAnnual: number
  llcMaintenanceAnnual: number
  generalMaintenance: number
  sirsReserve: number
  capexFurniture: number
  totalOperatingExpenses: number
  egi: number
  noi: number
  annualDebtService: number
  cashFlowAnnual: number
  cashFlowMonthlyAvg: number
  imputedVacationValue: number
  cashFlowAnnualWithImputed: number
  breakEvenOccupancyPct: number
  netRevenuePct: number
  furnitureInitialCost: number
  irsPersonalUseWarning: boolean
}

export function computeScenarioA(
  property: Property,
  a: GlobalAssumptions,
  financing: FinancingResult,
): ScenarioAResult {
  const baseAdr = property.adr_estimado ?? 0
  const strA = a.strA

  const months: MonthBreakdownA[] = DAYS_IN_MONTH.map((daysInMonth, idx) => {
    const month = idx + 1
    const seasonality = strA.seasonality.find((s) => s.month === month) ?? {
      month,
      occupancyPct: 0,
      adrMultiplier: 1,
    }
    const personalUseDays = Math.min(daysInMonth, strA.personalUseByMonth[idx] ?? 0)
    const availableDays = Math.max(0, daysInMonth - personalUseDays)
    const occupiedNights = availableDays * seasonality.occupancyPct
    const adr = baseAdr * seasonality.adrMultiplier
    const rentRevenue = occupiedNights * adr
    const numStays = strA.avgStayNights > 0 ? occupiedNights / strA.avgStayNights : 0
    return { month, daysInMonth, personalUseDays, availableDays, occupiedNights, adr, rentRevenue, numStays }
  })

  const occupiedNightsTotal = months.reduce((s, m) => s + m.occupiedNights, 0)
  const personalNightsTotal = months.reduce((s, m) => s + m.personalUseDays, 0)
  const numStaysTotal = months.reduce((s, m) => s + m.numStays, 0)
  const rentRevenue = months.reduce((s, m) => s + m.rentRevenue, 0)
  const blendedAdr = occupiedNightsTotal > 0 ? rentRevenue / occupiedNightsTotal : baseAdr

  const cleaningIncome = numStaysTotal * strA.cleaningFeeAvg
  const cleaningCost = numStaysTotal * strA.cleaningFeeAvg // pass-through: mismo valor por default, editable en overrides
  const grossRevenue = rentRevenue + cleaningIncome

  const platformFee = grossRevenue * strA.platformFeePct
  const managementFee = grossRevenue * strA.managementFeePct

  const stateTax = rentRevenue * strA.stateSalesTaxPct
  const countyTax = rentRevenue * strA.countySurtaxPct
  const touristTax = rentRevenue * strA.touristDevelopmentTaxPct
  const lodgingTaxTotal = stateTax + countyTax + touristTax

  const licenseCost = strA.licenseCostAnnual
  const hoaAnnual = (property.hoa_mensual ?? 0) * 12
  const propertyTaxAnnual = financing.annualPropertyTax
  const insuranceAnnual = financing.insurance.total
  const utilitiesAnnual = a.operating.utilitiesMonthlyDefault * 12
  const llcMaintenanceAnnual = a.financing.llcAnnualMaintenance
  const sirsReserve = computeSirsReserve(property, a)
  const capexFurniture = strA.furnitureInitialCost * a.operating.capexFurnitureReplacementPctAnnual

  const egi = grossRevenue
  const generalMaintenance = egi * a.operating.maintenancePctOfGrossIncomeAnnual

  const totalOperatingExpenses =
    cleaningCost +
    platformFee +
    managementFee +
    lodgingTaxTotal +
    licenseCost +
    hoaAnnual +
    propertyTaxAnnual +
    insuranceAnnual +
    utilitiesAnnual +
    llcMaintenanceAnnual +
    generalMaintenance +
    sirsReserve +
    capexFurniture

  const noi = fin.noi(egi, totalOperatingExpenses)
  const cashFlowAnnual = fin.cashFlow(noi, financing.annualDebtServiceAmt)

  const imputedVacationValue =
    strA.imputedValuePerNightMode === 'custom' && strA.imputedValuePerNightCustom != null
      ? personalNightsTotal * strA.imputedValuePerNightCustom
      : months.reduce((s, m) => s + m.personalUseDays * m.adr, 0)

  const netRevenuePct = Math.max(
    0,
    1 - strA.platformFeePct - strA.managementFeePct - strA.stateSalesTaxPct - strA.countySurtaxPct -
      strA.touristDevelopmentTaxPct - a.operating.maintenancePctOfGrossIncomeAnnual,
  )
  const fixedAnnualCosts =
    hoaAnnual +
    propertyTaxAnnual +
    insuranceAnnual +
    utilitiesAnnual +
    llcMaintenanceAnnual +
    sirsReserve +
    capexFurniture +
    licenseCost +
    financing.annualDebtServiceAmt
  const breakEvenOccupancyPct = fin.breakEvenOccupancyA(fixedAnnualCosts, blendedAdr || baseAdr, netRevenuePct, 0)

  let viable = true
  let viabilityReason: string | null = null
  if (property.min_dias_alquiler != null && property.min_dias_alquiler > a.strA.avgStayNights) {
    viable = false
    viabilityReason = `El reglamento exige un mínimo de ${property.min_dias_alquiler} días por alquiler, mayor a la estadía promedio asumida (${a.strA.avgStayNights} días). El STR tal como está modelado es inviable en esta propiedad.`
  }

  const irsPersonalUseWarning =
    personalNightsTotal > a.irs.personalUseThresholdDays ||
    (occupiedNightsTotal > 0 && personalNightsTotal > a.irs.personalUseThresholdPctOfRentedDays * occupiedNightsTotal)

  return {
    viable,
    viabilityReason,
    legalStatus: property.str_permitido,
    months,
    occupiedNightsTotal,
    personalNightsTotal,
    numStaysTotal,
    blendedAdr,
    rentRevenue,
    cleaningIncome,
    cleaningCost,
    grossRevenue,
    platformFee,
    managementFee,
    lodgingTaxTotal,
    lodgingTaxBreakdown: { state: stateTax, county: countyTax, tourist: touristTax },
    licenseCost,
    hoaAnnual,
    propertyTaxAnnual,
    insuranceAnnual,
    utilitiesAnnual,
    llcMaintenanceAnnual,
    generalMaintenance,
    sirsReserve,
    capexFurniture,
    totalOperatingExpenses,
    egi,
    noi,
    annualDebtService: financing.annualDebtServiceAmt,
    cashFlowAnnual,
    cashFlowMonthlyAvg: cashFlowAnnual / 12,
    imputedVacationValue,
    cashFlowAnnualWithImputed: cashFlowAnnual + imputedVacationValue,
    breakEvenOccupancyPct,
    netRevenuePct,
    furnitureInitialCost: strA.furnitureInitialCost,
    irsPersonalUseWarning,
  }
}

/**
 * Cash flow "puro" de A (sin valor imputado) para una cantidad arbitraria de noches
 * personales, usado por el punto de indiferencia. Aproximación: parte de un escenario
 * 100% disponible para alquiler (0 noches personales) y resta el ingreso neto marginal
 * por cada noche personal adicional, a la tarifa ADR promedio ponderada del escenario base.
 */
export function scenarioACashFlowAtPersonalNights(
  baseResult: ScenarioAResult,
  nights: number,
): number {
  const marginalNetPerNight = baseResult.blendedAdr * baseResult.netRevenuePct
  const cashFlowAtZeroPersonalNights = baseResult.cashFlowAnnual + baseResult.personalNightsTotal * marginalNetPerNight
  return cashFlowAtZeroPersonalNights - nights * marginalNetPerNight
}

// ---------------------------------------------------------------------------
// Escenario B: Long-term rental sin uso personal
// ---------------------------------------------------------------------------

export interface ScenarioBResult {
  rentMonthly: number | null
  rentSource: 'renta_ltr_mercado' | 'rent_zestimate' | 'missing'
  grossAnnualRent: number
  vacancyLoss: number
  egi: number
  managementFee: number
  hoaAnnual: number
  propertyTaxAnnual: number
  insuranceAnnual: number
  llcMaintenanceAnnual: number
  generalMaintenance: number
  tenantTurnoverCost: number
  sirsReserve: number
  totalOperatingExpenses: number
  noi: number
  annualDebtService: number
  cashFlowAnnual: number
  cashFlowMonthlyAvg: number
  breakEvenRentMonthly: number
}

export function computeScenarioB(
  property: Property,
  a: GlobalAssumptions,
  financing: FinancingResult,
): ScenarioBResult {
  let rentMonthly = property.renta_ltr_mercado
  let rentSource: ScenarioBResult['rentSource'] = 'renta_ltr_mercado'
  if (rentMonthly == null) {
    rentMonthly = property.rent_zestimate
    rentSource = rentMonthly != null ? 'rent_zestimate' : 'missing'
  }
  const grossAnnualRent = (rentMonthly ?? 0) * 12
  const vacancyLoss = grossAnnualRent * a.ltrB.vacancyPct
  const egi = grossAnnualRent - vacancyLoss
  const managementFee = egi * a.ltrB.managementFeePct
  const hoaAnnual = (property.hoa_mensual ?? 0) * 12
  const propertyTaxAnnual = financing.annualPropertyTax
  const insuranceAnnual = financing.insurance.total
  const llcMaintenanceAnnual = a.financing.llcAnnualMaintenance
  const generalMaintenance = egi * a.operating.maintenancePctOfGrossIncomeAnnual
  const tenantTurnoverCost = a.ltrB.tenantTurnoverCostDefault
  const sirsReserve = computeSirsReserve(property, a)

  const totalOperatingExpenses =
    managementFee +
    hoaAnnual +
    propertyTaxAnnual +
    insuranceAnnual +
    llcMaintenanceAnnual +
    generalMaintenance +
    tenantTurnoverCost +
    sirsReserve

  const noi = fin.noi(egi, totalOperatingExpenses)
  const cashFlowAnnual = fin.cashFlow(noi, financing.annualDebtServiceAmt)

  const fixedAnnualCosts =
    hoaAnnual + propertyTaxAnnual + insuranceAnnual + llcMaintenanceAnnual + tenantTurnoverCost + sirsReserve
  const breakEvenRentMonthly = fin.breakEvenRentB(
    fixedAnnualCosts,
    financing.annualDebtServiceAmt,
    a.ltrB.vacancyPct,
    a.ltrB.managementFeePct + a.operating.maintenancePctOfGrossIncomeAnnual,
  )

  return {
    rentMonthly,
    rentSource,
    grossAnnualRent,
    vacancyLoss,
    egi,
    managementFee,
    hoaAnnual,
    propertyTaxAnnual,
    insuranceAnnual,
    llcMaintenanceAnnual,
    generalMaintenance,
    tenantTurnoverCost,
    sirsReserve,
    totalOperatingExpenses,
    noi,
    annualDebtService: financing.annualDebtServiceAmt,
    cashFlowAnnual,
    cashFlowMonthlyAvg: cashFlowAnnual / 12,
    breakEvenRentMonthly,
  }
}

// ---------------------------------------------------------------------------
// Comparación A vs B
// ---------------------------------------------------------------------------

export interface ComparisonResult {
  cashFlowAPure: number
  cashFlowAWithImputed: number
  cashFlowB: number
  cashWinner: 'A' | 'B' | 'empate'
  cashDiff: number
  valueWinner: 'A' | 'B' | 'empate'
  valueDiff: number
  verdictLabel: string
  indifferenceNights: number | null
  imputedValuePerNightAtIndifference: number
  downsideCashFlowA: number
  initialCashDiff: number
  seasonalVolatilityA: number
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export function compareScenarios(
  a: ScenarioAResult,
  b: ScenarioBResult,
  cashToCloseA: number,
  cashToCloseB: number,
): ComparisonResult {
  const cashFlowAPure = a.cashFlowAnnual
  const cashFlowAWithImputed = a.cashFlowAnnualWithImputed
  const cashFlowB = b.cashFlowAnnual

  const cashDiff = cashFlowAPure - cashFlowB
  const cashWinner = Math.abs(cashDiff) < 1 ? 'empate' : cashDiff > 0 ? 'A' : 'B'

  const valueDiff = cashFlowAWithImputed - cashFlowB
  const valueWinner = Math.abs(valueDiff) < 1 ? 'empate' : valueDiff > 0 ? 'A' : 'B'

  let verdictLabel: string
  if (cashWinner === valueWinner) {
    verdictLabel =
      cashWinner === 'empate'
        ? 'LTR y STR empatan tanto en caja como en valor total.'
        : `${cashWinner === 'A' ? 'STR' : 'LTR'} gana tanto en caja (${cashWinner === 'A' ? '+' : ''}$${Math.abs(round2(cashDiff)).toLocaleString('en-US')}/año) como en valor total.`
  } else {
    const cashLoserLabel = cashWinner === 'A' ? 'STR' : 'LTR'
    const impliedNightValue = a.personalNightsTotal > 0 ? Math.abs(valueDiff) / a.personalNightsTotal + (a.imputedVacationValue / Math.max(1, a.personalNightsTotal)) : 0
    verdictLabel =
      cashWinner === 'B'
        ? `LTR gana por $${Math.abs(round2(cashDiff)).toLocaleString('en-US')}/año en caja, pero STR gana en valor total si valorás tus ${a.personalNightsTotal} noches en más de ~$${round2(impliedNightValue).toLocaleString('en-US')}/noche.`
        : `${cashLoserLabel} gana en caja, pero el resultado se invierte al sumar el valor imputado de las vacaciones.`
  }

  const indifferenceNights = fin.personalUseIndifferenceNights(
    cashFlowB,
    (nights) => scenarioACashFlowAtPersonalNights(a, nights),
    a.blendedAdr,
    365,
  )

  // Riesgo regulatorio: si el STR se prohíbe, el downside es converger al resultado de LTR.
  const downsideCashFlowA = cashFlowB

  const initialCashDiff = cashToCloseA - cashToCloseB

  const monthlyContribs = a.months.map((m) => m.rentRevenue - (a.grossRevenue > 0 ? (a.totalOperatingExpenses / 12) : 0))
  const meanMonthly = monthlyContribs.reduce((s, v) => s + v, 0) / 12
  const variance = monthlyContribs.reduce((s, v) => s + (v - meanMonthly) ** 2, 0) / 12
  const seasonalVolatilityA = Math.sqrt(variance)

  return {
    cashFlowAPure,
    cashFlowAWithImputed,
    cashFlowB,
    cashWinner,
    cashDiff,
    valueWinner,
    valueDiff,
    verdictLabel,
    indifferenceNights,
    imputedValuePerNightAtIndifference: a.blendedAdr,
    downsideCashFlowA,
    initialCashDiff,
    seasonalVolatilityA,
  }
}

// ---------------------------------------------------------------------------
// Proyección multianual + escenario de venta
// ---------------------------------------------------------------------------

export interface ProjectionYearRow {
  year: number
  propertyValue: number
  loanBalance: number
  equity: number
  cashFlowThisYear: number
  cumulativeCashFlow: number
  netSaleProceedsIfSoldNow: number
  netSaleProceedsIfSoldNowNoFirpta: number
}

export function projectYears(
  price: number,
  loanAmt: number,
  interestRatePct: number,
  loanTermYears: number,
  noiYear1: number,
  annualDebtServiceAmt: number,
  a: GlobalAssumptions,
  maxYears: number,
): ProjectionYearRow[] {
  const rows: ProjectionYearRow[] = []
  let cumulativeCashFlow = 0
  for (let year = 1; year <= maxYears; year++) {
    const propertyValue = fin.projectedValue(price, a.projection.appreciationPctAnnual, year)
    const { balance } = fin.loanBalanceAfterYears(loanAmt, interestRatePct, loanTermYears, year)
    const noiThisYear = fin.grownAnnualValue(noiYear1, a.projection.rentGrowthPctAnnual, year - 1)
    const cashFlowThisYear = fin.cashFlow(noiThisYear, annualDebtServiceAmt)
    cumulativeCashFlow += cashFlowThisYear
    const equity = propertyValue - balance
    const netSaleProceedsIfSoldNow = fin.netSaleProceeds({
      salePrice: propertyValue,
      loanBalance: balance,
      sellingCostsPct: a.projection.sellingCostsPct,
      firptaPct: a.projection.firptaWithholdingPct,
      applyFirpta: true,
    })
    const netSaleProceedsIfSoldNowNoFirpta = fin.netSaleProceeds({
      salePrice: propertyValue,
      loanBalance: balance,
      sellingCostsPct: a.projection.sellingCostsPct,
      firptaPct: a.projection.firptaWithholdingPct,
      applyFirpta: false,
    })
    rows.push({
      year,
      propertyValue,
      loanBalance: balance,
      equity,
      cashFlowThisYear,
      cumulativeCashFlow,
      netSaleProceedsIfSoldNow,
      netSaleProceedsIfSoldNowNoFirpta,
    })
  }
  return rows
}

export interface SaleIrrResult {
  irrWithFirpta: number | null
  irrWithoutFirpta: number | null
  equityMultipleWithFirpta: number
  equityMultipleWithoutFirpta: number
  /** Valor presente neto de los flujos (incluida la inversión inicial) descontado a `discountRate`. */
  npvWithFirpta: number
  npvWithoutFirpta: number
}

export function computeSaleIrr(
  initialCashInvested: number,
  rows: ProjectionYearRow[],
  exitYear: number,
  discountRate = 0,
): SaleIrrResult {
  const relevantRows = rows.filter((r) => r.year <= exitYear)
  const buildCashflows = (withFirpta: boolean) => {
    const cfs = [-initialCashInvested]
    for (const row of relevantRows) {
      const isExitYear = row.year === exitYear
      const saleProceeds = isExitYear
        ? withFirpta
          ? row.netSaleProceedsIfSoldNow
          : row.netSaleProceedsIfSoldNowNoFirpta
        : 0
      cfs.push(row.cashFlowThisYear + saleProceeds)
    }
    return cfs
  }
  const cfsWith = buildCashflows(true)
  const cfsWithout = buildCashflows(false)
  const irrWithFirpta = fin.irr(cfsWith)
  const irrWithoutFirpta = fin.irr(cfsWithout)
  const totalReturnedWith = cfsWith.slice(1).reduce((s, v) => s + v, 0)
  const totalReturnedWithout = cfsWithout.slice(1).reduce((s, v) => s + v, 0)
  return {
    irrWithFirpta,
    irrWithoutFirpta,
    equityMultipleWithFirpta: initialCashInvested > 0 ? totalReturnedWith / initialCashInvested : 0,
    equityMultipleWithoutFirpta: initialCashInvested > 0 ? totalReturnedWithout / initialCashInvested : 0,
    npvWithFirpta: fin.npv(discountRate, cfsWith),
    npvWithoutFirpta: fin.npv(discountRate, cfsWithout),
  }
}

/** Depreciación anual informativa: precio - % asignado a terreno, a 27.5 años. */
export function computeAnnualDepreciation(price: number, a: GlobalAssumptions): number {
  const buildingValue = price * (1 - a.projection.landValuePctOfPrice)
  return fin.annualDepreciation(buildingValue, a.projection.depreciationPeriodYears)
}

// ---------------------------------------------------------------------------
// "Reverse DSCR": qué down payment o qué precio máximo hacen falta para
// alcanzar el DSCR mínimo del lender, manteniendo todo lo demás fijo.
// ---------------------------------------------------------------------------

export interface DscrTargetResult {
  /** false si ni siquiera al ~100% cash se alcanza el mínimo: el problema es que HOA +
   *  impuestos + seguro ya superan la renta bruta ajustada por el umbral, no el financiamiento. */
  achievable: boolean
  /** true si ya cumple el DSCR mínimo con el financiamiento actual (no hace falta nada). */
  alreadyMeetsTarget: boolean
  /** % de down payment necesario manteniendo el precio actual fijo. */
  requiredDownPaymentPct: number | null
  /** Precio de compra máximo necesario manteniendo el down payment % actual fijo. */
  requiredMaxPrice: number | null
}

export function computeDscrTargets(
  property: Property,
  a: GlobalAssumptions,
  scenarioType: 'A' | 'B',
): DscrTargetResult {
  const price = property.precio ?? 0
  const threshold = a.financing.dscrMinThreshold
  const furnitureCost = scenarioType === 'A' ? a.strA.furnitureInitialCost : 0

  // Mismo DSCR "de calificación" (renta bruta / PITIA) que usa computeFullAnalysis,
  // pero parametrizado en precio y down payment% para poder buscar el punto de cruce.
  function dscrAt(hypotheticalPrice: number, downPaymentPct: number): number {
    const hypAssumptions: GlobalAssumptions = { ...a, financing: { ...a.financing, downPaymentPct } }
    const hypProperty: Property = { ...property, precio: hypotheticalPrice }
    const financing = computeFinancing(hypProperty, hypAssumptions, furnitureCost)
    const pitia = financing.annualDebtServiceAmt + (hypProperty.hoa_mensual ?? 0) * 12 + financing.annualPropertyTax + financing.insurance.total
    const grossRent =
      scenarioType === 'A'
        ? computeScenarioA(hypProperty, hypAssumptions, financing).rentRevenue
        : computeScenarioB(hypProperty, hypAssumptions, financing).grossAnnualRent
    return fin.lenderDscr(grossRent, pitia)
  }

  const currentDscr = dscrAt(price, a.financing.downPaymentPct)
  if (currentDscr >= threshold) {
    return { achievable: true, alreadyMeetsTarget: true, requiredDownPaymentPct: null, requiredMaxPrice: null }
  }

  // ¿Alcanza incluso a ~100% cash (down payment máximo, servicio de deuda ~0)? Si no,
  // ningún cambio de financiamiento lo arregla: HOA+impuestos+seguro ya son demasiado
  // altos frente a la renta bruta.
  const dscrAllCash = dscrAt(price, 0.99)
  if (dscrAllCash < threshold) {
    return { achievable: false, alreadyMeetsTarget: false, requiredDownPaymentPct: null, requiredMaxPrice: null }
  }

  // Down payment necesario (bisección, precio fijo): monótono, a mayor down payment menor
  // deuda y por lo tanto mayor DSCR.
  let lowDp = a.financing.downPaymentPct
  let highDp = 0.99
  for (let i = 0; i < 60; i++) {
    const mid = (lowDp + highDp) / 2
    if (dscrAt(price, mid) >= threshold) highDp = mid
    else lowDp = mid
  }
  const requiredDownPaymentPct = highDp

  // Precio máximo (bisección, down payment % fijo): monótono, a menor precio menor deuda
  // Y menor impuesto inmobiliario a la vez, por lo tanto mayor DSCR.
  let lowPrice = 0
  let highPrice = price
  for (let i = 0; i < 60; i++) {
    const mid = (lowPrice + highPrice) / 2
    if (dscrAt(mid, a.financing.downPaymentPct) >= threshold) lowPrice = mid
    else highPrice = mid
  }

  return { achievable: true, alreadyMeetsTarget: false, requiredDownPaymentPct, requiredMaxPrice: lowPrice }
}

// ---------------------------------------------------------------------------
// Agregador: todo lo que necesita una propiedad para listado/detalle/comparador
// ---------------------------------------------------------------------------

export interface FullPropertyAnalysis {
  financingA: FinancingResult
  financingB: FinancingResult
  resultA: ScenarioAResult
  resultB: ScenarioBResult
  comparison: ComparisonResult
  cashOnCashA: number
  cashOnCashB: number
  capRateA: number
  capRateB: number
  dscrA: number
  dscrB: number
  /** PITIA anual (Principal+Interés+Taxes+Insurance+Association/HOA) usado como denominador del DSCR. */
  pitiaA: number
  pitiaB: number
  grmA: number
  grmB: number
  projectionRowsA: ProjectionYearRow[]
  projectionRowsB: ProjectionYearRow[]
  saleIrrA: Record<number, SaleIrrResult>
  saleIrrB: Record<number, SaleIrrResult>
  annualDepreciation: number
  recommendedStrategy: 'STR' | 'LTR' | 'empate'
  /** Misma propiedad comprada 100% cash (sin préstamo). */
  cash: CashPurchaseAnalysis
  /** Financiado vs cash por escenario y año de salida, en valor presente al costo de oportunidad. */
  financingVsCash: Record<'A' | 'B', Record<number, FinancingVsCashRow>>
}

export interface CashPurchaseAnalysis {
  financingA: FinancingResult
  financingB: FinancingResult
  resultA: ScenarioAResult
  resultB: ScenarioBResult
  cashOnCashA: number
  cashOnCashB: number
  projectionRowsA: ProjectionYearRow[]
  projectionRowsB: ProjectionYearRow[]
  saleIrrA: Record<number, SaleIrrResult>
  saleIrrB: Record<number, SaleIrrResult>
}

export interface FinancingVsCashRow {
  npvFinanced: number
  npvCash: number
  /** npvFinanced - npvCash: positivo = conviene financiar, negativo = conviene pagar cash. */
  npvAdvantageOfFinancing: number
  winner: 'financiado' | 'cash' | 'empate'
}

export function computeFullAnalysis(property: Property, a: GlobalAssumptions): FullPropertyAnalysis {
  const price = property.precio ?? 0
  const financingA = computeFinancing(property, a, a.strA.furnitureInitialCost)
  const financingB = computeFinancing(property, a, 0)

  const resultA = computeScenarioA(property, a, financingA)
  const resultB = computeScenarioB(property, a, financingB)

  const comparison = compareScenarios(resultA, resultB, financingA.cashToClose, financingB.cashToClose)
  if (!resultA.viable) {
    // Si el STR es inviable por reglamento, no tiene sentido "elegir ganador" entre A y B:
    // el veredicto debe reflejar que LTR es la única opción realista, no un resultado de caja.
    comparison.cashWinner = 'B'
    comparison.valueWinner = 'B'
    comparison.verdictLabel =
      'STR inviable según el reglamento del condominio (mínimo de días de alquiler mayor a la estadía promedio asumida): la comparación de conveniencia no aplica. LTR es la única opción realista.'
  }

  const cashOnCashA = fin.cashOnCash(resultA.cashFlowAnnual, financingA.cashToClose)
  const cashOnCashB = fin.cashOnCash(resultB.cashFlowAnnual, financingB.cashToClose)
  const capRateA = fin.capRate(resultA.noi, price)
  const capRateB = fin.capRate(resultB.noi, price)
  // DSCR "de calificación" (lo que efectivamente mira el lender para aprobar el préstamo):
  // renta bruta / PITIA. No es el NOI completo (ese sigue existiendo para cash flow/cap rate/
  // cash-on-cash) — el banco no descuenta management, mantenimiento, reserva SIRS ni LLC.
  const pitiaA = financingA.annualDebtServiceAmt + resultA.hoaAnnual + resultA.propertyTaxAnnual + resultA.insuranceAnnual
  const pitiaB = financingB.annualDebtServiceAmt + resultB.hoaAnnual + resultB.propertyTaxAnnual + resultB.insuranceAnnual
  const dscrA = fin.lenderDscr(resultA.rentRevenue, pitiaA)
  const dscrB = fin.lenderDscr(resultB.grossAnnualRent, pitiaB)
  const grmA = fin.grm(price, resultA.egi)
  const grmB = fin.grm(price, resultB.egi)

  const maxYears = Math.max(...a.projection.years, 10)
  const projectionRowsA = projectYears(
    price,
    financingA.loanAmt,
    a.financing.interestRatePct,
    a.financing.loanTermYears,
    resultA.noi,
    financingA.annualDebtServiceAmt,
    a,
    maxYears,
  )
  const projectionRowsB = projectYears(
    price,
    financingB.loanAmt,
    a.financing.interestRatePct,
    a.financing.loanTermYears,
    resultB.noi,
    financingB.annualDebtServiceAmt,
    a,
    maxYears,
  )

  const saleIrrA: Record<number, SaleIrrResult> = {}
  const saleIrrB: Record<number, SaleIrrResult> = {}

  const annualDepreciation = computeAnnualDepreciation(price, a)

  // --- Misma propiedad, comprada cash ---
  const cashFinancingA = computeCashFinancing(property, a, a.strA.furnitureInitialCost)
  const cashFinancingB = computeCashFinancing(property, a, 0)
  const cashResultA = computeScenarioA(property, a, cashFinancingA)
  const cashResultB = computeScenarioB(property, a, cashFinancingB)
  const cashProjectionRowsA = projectYears(price, 0, a.financing.interestRatePct, a.financing.loanTermYears, cashResultA.noi, 0, a, maxYears)
  const cashProjectionRowsB = projectYears(price, 0, a.financing.interestRatePct, a.financing.loanTermYears, cashResultB.noi, 0, a, maxYears)
  const opp = a.financing.opportunityCostPct
  const cashSaleIrrA: Record<number, SaleIrrResult> = {}
  const cashSaleIrrB: Record<number, SaleIrrResult> = {}
  const financingVsCash: FullPropertyAnalysis['financingVsCash'] = { A: {}, B: {} }
  const useFirpta = a.projection.applyFirptaInProjections
  for (const y of a.projection.years) {
    // Los IRR/múltiplos ya cargados arriba (saleIrrA/B) se recalculan con la tasa de descuento
    // para poder comparar valores presentes en igualdad de condiciones.
    saleIrrA[y] = computeSaleIrr(financingA.cashToClose, projectionRowsA, y, opp)
    saleIrrB[y] = computeSaleIrr(financingB.cashToClose, projectionRowsB, y, opp)
    cashSaleIrrA[y] = computeSaleIrr(cashFinancingA.cashToClose, cashProjectionRowsA, y, opp)
    cashSaleIrrB[y] = computeSaleIrr(cashFinancingB.cashToClose, cashProjectionRowsB, y, opp)
    for (const [key, financed, cash] of [
      ['A', saleIrrA[y], cashSaleIrrA[y]],
      ['B', saleIrrB[y], cashSaleIrrB[y]],
    ] as const) {
      const npvFinanced = useFirpta ? financed.npvWithFirpta : financed.npvWithoutFirpta
      const npvCash = useFirpta ? cash.npvWithFirpta : cash.npvWithoutFirpta
      const diff = npvFinanced - npvCash
      financingVsCash[key][y] = {
        npvFinanced,
        npvCash,
        npvAdvantageOfFinancing: diff,
        winner: Math.abs(diff) < 1 ? 'empate' : diff > 0 ? 'financiado' : 'cash',
      }
    }
  }

  let recommendedStrategy: FullPropertyAnalysis['recommendedStrategy']
  if (!resultA.viable) {
    recommendedStrategy = 'LTR'
  } else if (comparison.valueWinner === 'empate') {
    recommendedStrategy = 'empate'
  } else {
    recommendedStrategy = comparison.valueWinner === 'A' ? 'STR' : 'LTR'
  }

  return {
    financingA,
    financingB,
    resultA,
    resultB,
    comparison,
    cashOnCashA,
    cashOnCashB,
    capRateA,
    capRateB,
    pitiaA,
    pitiaB,
    dscrA,
    dscrB,
    grmA,
    grmB,
    projectionRowsA,
    projectionRowsB,
    saleIrrA,
    saleIrrB,
    annualDepreciation,
    recommendedStrategy,
    cash: {
      financingA: cashFinancingA,
      financingB: cashFinancingB,
      resultA: cashResultA,
      resultB: cashResultB,
      cashOnCashA: fin.cashOnCash(cashResultA.cashFlowAnnual, cashFinancingA.cashToClose),
      cashOnCashB: fin.cashOnCash(cashResultB.cashFlowAnnual, cashFinancingB.cashToClose),
      projectionRowsA: cashProjectionRowsA,
      projectionRowsB: cashProjectionRowsB,
      saleIrrA: cashSaleIrrA,
      saleIrrB: cashSaleIrrB,
    },
    financingVsCash,
  }
}

// ---------------------------------------------------------------------------
// Niveles de préstamo: misma propiedad con distintos down payments (hasta 100% cash)
// ---------------------------------------------------------------------------

/** Down payments que se prueban por default (se filtran por el mínimo del lender; 1 = 100% cash). */
export const DEFAULT_DOWN_PAYMENT_LEVELS = [0.25, 0.3, 0.35, 0.4, 0.5, 0.6, 0.75, 1]

export interface LoanLevelRow {
  /** Fracción del precio que se paga con capital propio (1 = cash, sin préstamo). */
  downPaymentPct: number
  isCash: boolean
  loanAmt: number
  monthlyPI: number
  cashToClose: number
  /** Costos extra del cierre (todo menos el down payment / precio). */
  extraCosts: number
  cashFlowMonthly: number
  cashFlowAnnual: number
  cashOnCash: number
  /** DSCR de calificación (renta bruta / PITIA). Infinito si es cash. */
  dscr: number
  /** Por año de salida (a.projection.years): VPN al costo de oportunidad e IRR, con o sin FIRPTA según supuestos. */
  npvByYear: Record<number, number>
  irrByYear: Record<number, number | null>
  /** true si cumple el DSCR mínimo del lender y no deja cash flow negativo. */
  feasible: boolean
  /** Motivos por los que no es viable (vacío si es viable). */
  issues: string[]
}

export interface LoanLevelsResult {
  scenario: 'A' | 'B'
  rows: LoanLevelRow[]
  /** Año de salida que se usa para elegir el mejor nivel (el más largo de la proyección). */
  decisionYear: number
  /** Índice en `rows` del nivel viable con mayor VPN en `decisionYear` (null si ninguno es viable). */
  bestIndex: number | null
}

/**
 * Prueba la misma propiedad con distintos down payments y devuelve, para cada nivel, cuánto
 * cash hay que poner para cerrar (con los costos del lender cuando hay préstamo), el cash flow
 * resultante, el DSCR que mira el lender y el VPN al costo de oportunidad. El "mejor" nivel es
 * el viable (DSCR >= mínimo y cash flow >= 0) con mayor VPN al horizonte más largo.
 *
 * Nota: con tasa, apreciación y costo de oportunidad fijos, el VPN es casi lineal en el monto
 * del préstamo, así que el óptimo suele caer en un extremo (máximo préstamo viable o cash). Lo
 * útil de la tabla es ver cuánto VPN se gana o pierde por cada escalón y qué restricción frena.
 */
export function computeLoanLevels(
  property: Property,
  a: GlobalAssumptions,
  scenario: 'A' | 'B',
  levels: number[] = DEFAULT_DOWN_PAYMENT_LEVELS,
): LoanLevelsResult {
  const price = property.precio ?? 0
  const furnishing = scenario === 'A' ? a.strA.furnitureInitialCost : 0
  const minDown = a.financing.lenderMinDownPaymentPct
  const candidates = new Set<number>(levels.filter((l) => l >= minDown - 1e-9 && l <= 1))
  candidates.add(1)
  if (a.financing.downPaymentPct >= minDown && a.financing.downPaymentPct < 1) candidates.add(a.financing.downPaymentPct)
  const sorted = [...candidates].sort((x, y) => x - y)

  const maxYears = Math.max(...a.projection.years, 10)
  const decisionYear = Math.max(...a.projection.years)
  const opp = a.financing.opportunityCostPct
  const useFirpta = a.projection.applyFirptaInProjections

  const rows: LoanLevelRow[] = sorted.map((dp) => {
    const isCash = dp >= 1
    const hyp: GlobalAssumptions = { ...a, financing: { ...a.financing, downPaymentPct: dp } }
    const financing = isCash ? computeCashFinancing(property, hyp, furnishing) : computeFinancing(property, hyp, furnishing)
    const result = scenario === 'A' ? computeScenarioA(property, hyp, financing) : computeScenarioB(property, hyp, financing)
    const grossRent = scenario === 'A' ? (result as ScenarioAResult).rentRevenue : (result as ScenarioBResult).grossAnnualRent
    const pitia = financing.annualDebtServiceAmt + result.hoaAnnual + result.propertyTaxAnnual + result.insuranceAnnual
    const dscr = isCash ? Number.POSITIVE_INFINITY : fin.lenderDscr(grossRent, pitia)
    const projection = projectYears(
      price,
      financing.loanAmt,
      a.financing.interestRatePct,
      a.financing.loanTermYears,
      result.noi,
      financing.annualDebtServiceAmt,
      hyp,
      maxYears,
    )
    const npvByYear: Record<number, number> = {}
    const irrByYear: Record<number, number | null> = {}
    for (const y of a.projection.years) {
      const s = computeSaleIrr(financing.cashToClose, projection, y, opp)
      npvByYear[y] = useFirpta ? s.npvWithFirpta : s.npvWithoutFirpta
      irrByYear[y] = useFirpta ? s.irrWithFirpta : s.irrWithoutFirpta
    }
    const issues: string[] = []
    if (!isCash && dscr < a.financing.dscrMinThreshold) issues.push(`DSCR ${dscr.toFixed(2)} < ${a.financing.dscrMinThreshold.toFixed(2)}`)
    if (result.cashFlowAnnual < 0) issues.push('cash flow negativo')
    return {
      downPaymentPct: Math.min(dp, 1),
      isCash,
      loanAmt: financing.loanAmt,
      monthlyPI: financing.monthlyPI,
      cashToClose: financing.cashToClose,
      extraCosts: financing.cashToCloseBreakdown.extraCosts,
      cashFlowMonthly: result.cashFlowMonthlyAvg,
      cashFlowAnnual: result.cashFlowAnnual,
      cashOnCash: fin.cashOnCash(result.cashFlowAnnual, financing.cashToClose),
      dscr,
      npvByYear,
      irrByYear,
      feasible: issues.length === 0,
      issues,
    }
  })

  let bestIndex: number | null = null
  rows.forEach((r, i) => {
    if (!r.feasible) return
    if (bestIndex === null || r.npvByYear[decisionYear] > rows[bestIndex].npvByYear[decisionYear]) bestIndex = i
  })

  return { scenario, rows, decisionYear, bestIndex }
}
