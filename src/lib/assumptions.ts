/**
 * Supuestos financieros globales, editables desde el panel "Supuestos" y con override
 * por propiedad. TODOS los valores por default están marcados `// SUPUESTO – verificar`:
 * no son datos de mercado reales, son puntos de partida razonables para iterar.
 */

export interface MonthSeasonality {
  month: number // 1 = enero ... 12 = diciembre
  occupancyPct: number // 0-1, ocupación de temporada para ese mes
  adrMultiplier: number // multiplica el ADR base de la propiedad
}

export interface GlobalAssumptions {
  financing: {
    downPaymentPct: number
    interestRatePct: number
    loanTermYears: number
    rateType: 'fijo' | 'ARM'
    points: number
    closingCostsPct: number
    titleEstimate: number
    appraisalEstimate: number
    legalEstimate: number
    llcSetupCost: number
    llcAnnualMaintenance: number
    lenderReservesMonths: number
    dscrMinThreshold: number
    /** Closing costs (% del precio) de una compra 100% cash: sin los costos del lender (puntos, doc stamps/intangible del préstamo, póliza del lender). */
    cashClosingCostsPct: number
    /** Tasa anual a la que rendiría el capital que NO se inmoviliza si se financia (para comparar financiado vs cash en valor presente). */
    opportunityCostPct: number
    /** Down payment mínimo que aceptan los lenders (foreign national / DSCR loan vía LLC). Piso de la tabla "niveles de préstamo". */
    lenderMinDownPaymentPct: number
  }
  taxesInsurance: {
    propertyTaxRatePct: number
    insuranceHo6PctOfPrice: number
    insuranceWindPctOfPrice: number
    insuranceFloodAnnualDefault: number
  }
  operating: {
    utilitiesMonthlyDefault: number
    maintenancePctOfGrossIncomeAnnual: number
    sirsReserveAnnualDefault: number
    /** Multiplica la reserva SIRS cuando `reservas_hoa_estado` de la propiedad es 'saludable'. */
    sirsReserveHealthyMultiplier: number
    /** Multiplica la reserva SIRS cuando `reservas_hoa_estado` de la propiedad es 'insuficiente'. */
    sirsReserveInsufficientMultiplier: number
    capexFurnitureReplacementPctAnnual: number
  }
  strA: {
    personalUseDaysPerYear: number
    personalUseByMonth: number[] // 12 valores, días de uso personal por mes
    seasonality: MonthSeasonality[] // 12 entradas
    avgStayNights: number
    cleaningFeeAvg: number
    platformFeePct: number
    managementFeePct: number
    furnitureInitialCost: number
    stateSalesTaxPct: number
    countySurtaxPct: number
    touristDevelopmentTaxPct: number
    licenseCostAnnual: number
    imputedValuePerNightMode: 'seasonalAdr' | 'custom'
    imputedValuePerNightCustom: number | null
  }
  ltrB: {
    annualRentIncreasePct: number
    vacancyPct: number
    managementFeePct: number
    tenantTurnoverCostDefault: number
  }
  projection: {
    appreciationPctAnnual: number
    rentGrowthPctAnnual: number
    sellingCostsPct: number
    firptaWithholdingPct: number
    applyFirptaInProjections: boolean
    years: number[]
    depreciationPeriodYears: number
    landValuePctOfPrice: number
  }
  irs: {
    personalUseThresholdDays: number
    personalUseThresholdPctOfRentedDays: number
  }
}

export function defaultGlobalAssumptions(): GlobalAssumptions {
  return {
    financing: {
      downPaymentPct: 0.35, // SUPUESTO – verificar (típico foreign national loan)
      interestRatePct: 0.075, // SUPUESTO – verificar
      loanTermYears: 30,
      rateType: 'fijo',
      points: 0, // SUPUESTO – verificar
      closingCostsPct: 0.03, // SUPUESTO – verificar
      titleEstimate: 1500, // SUPUESTO – verificar
      appraisalEstimate: 650, // SUPUESTO – verificar
      legalEstimate: 3000, // SUPUESTO – verificar
      llcSetupCost: 500, // SUPUESTO – verificar
      llcAnnualMaintenance: 550, // SUPUESTO – verificar (registered agent + annual report + contable)
      lenderReservesMonths: 6, // SUPUESTO – verificar
      dscrMinThreshold: 1.2,
      cashClosingCostsPct: 0.01, // SUPUESTO – verificar (cash: settlement, recording, aprobación del HOA; sin costos del lender)
      opportunityCostPct: 0.05, // SUPUESTO – verificar (alternativa de inversión del capital liberado)
      lenderMinDownPaymentPct: 0.25, // SUPUESTO – verificar (foreign nationals vía LLC suelen pedir 25–40%)
    },
    taxesInsurance: {
      propertyTaxRatePct: 0.02, // SUPUESTO – verificar (sin homestead, sin Save Our Homes cap)
      insuranceHo6PctOfPrice: 0.004, // SUPUESTO – verificar
      insuranceWindPctOfPrice: 0.006, // SUPUESTO – verificar
      insuranceFloodAnnualDefault: 1200, // SUPUESTO – verificar
    },
    operating: {
      utilitiesMonthlyDefault: 150, // SUPUESTO – verificar
      maintenancePctOfGrossIncomeAnnual: 0.05, // SUPUESTO – verificar
      sirsReserveAnnualDefault: 1500, // SUPUESTO – verificar (reserva SIRS post-Surfside)
      sirsReserveHealthyMultiplier: 0.5, // SUPUESTO – verificar (reservas_hoa_estado = 'saludable')
      sirsReserveInsufficientMultiplier: 2, // SUPUESTO – verificar (reservas_hoa_estado = 'insuficiente')
      capexFurnitureReplacementPctAnnual: 0.1, // SUPUESTO – verificar
    },
    strA: {
      personalUseDaysPerYear: 21, // SUPUESTO – verificar
      personalUseByMonth: [0, 0, 7, 0, 0, 0, 7, 0, 0, 0, 0, 7], // SUPUESTO – verificar (mar/jul/dic)
      seasonality: [
        { month: 1, occupancyPct: 0.75, adrMultiplier: 1.15 }, // SUPUESTO – verificar
        { month: 2, occupancyPct: 0.8, adrMultiplier: 1.2 }, // SUPUESTO – verificar
        { month: 3, occupancyPct: 0.85, adrMultiplier: 1.25 }, // SUPUESTO – verificar
        { month: 4, occupancyPct: 0.75, adrMultiplier: 1.1 }, // SUPUESTO – verificar
        { month: 5, occupancyPct: 0.6, adrMultiplier: 0.95 }, // SUPUESTO – verificar
        { month: 6, occupancyPct: 0.55, adrMultiplier: 0.85 }, // SUPUESTO – verificar
        { month: 7, occupancyPct: 0.6, adrMultiplier: 0.9 }, // SUPUESTO – verificar
        { month: 8, occupancyPct: 0.55, adrMultiplier: 0.85 }, // SUPUESTO – verificar
        { month: 9, occupancyPct: 0.45, adrMultiplier: 0.8 }, // SUPUESTO – verificar
        { month: 10, occupancyPct: 0.55, adrMultiplier: 0.9 }, // SUPUESTO – verificar
        { month: 11, occupancyPct: 0.65, adrMultiplier: 1.0 }, // SUPUESTO – verificar
        { month: 12, occupancyPct: 0.8, adrMultiplier: 1.2 }, // SUPUESTO – verificar
      ],
      avgStayNights: 4, // SUPUESTO – verificar
      cleaningFeeAvg: 150, // SUPUESTO – verificar
      platformFeePct: 0.03, // SUPUESTO – verificar
      managementFeePct: 0.2, // SUPUESTO – verificar
      furnitureInitialCost: 15000, // SUPUESTO – verificar
      stateSalesTaxPct: 0.06, // SUPUESTO – verificar (FL sales tax alquiler transitorio)
      countySurtaxPct: 0.01, // SUPUESTO – verificar (surtax discrecional del condado)
      touristDevelopmentTaxPct: 0.06, // SUPUESTO – verificar (tourist development tax Miami-Dade)
      licenseCostAnnual: 500, // SUPUESTO – verificar (licencia/permiso STR)
      imputedValuePerNightMode: 'seasonalAdr',
      imputedValuePerNightCustom: null,
    },
    ltrB: {
      annualRentIncreasePct: 0.03, // SUPUESTO – verificar
      vacancyPct: 0.06,
      managementFeePct: 0.09,
      tenantTurnoverCostDefault: 500, // SUPUESTO – verificar
    },
    projection: {
      appreciationPctAnnual: 0.03, // SUPUESTO – verificar
      rentGrowthPctAnnual: 0.03, // SUPUESTO – verificar
      sellingCostsPct: 0.07,
      firptaWithholdingPct: 0.15,
      applyFirptaInProjections: true,
      years: [5, 10],
      depreciationPeriodYears: 27.5,
      landValuePctOfPrice: 0.2, // SUPUESTO – verificar (asignación terreno vs edificio en condo)
    },
    irs: {
      personalUseThresholdDays: 14,
      personalUseThresholdPctOfRentedDays: 0.1,
    },
  }
}

export type DeepPartial<T> = T extends (infer U)[]
  ? U[] | undefined extends T
    ? T
    : DeepPartial<U>[]
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T

export type PropertyOverrides = DeepPartial<GlobalAssumptions>

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Merge profundo: el override gana campo por campo; arrays se reemplazan enteros (no se mergean por índice). */
export function mergeAssumptions<T>(base: T, override: DeepPartial<T> | undefined | null): T {
  if (!override) return base
  if (Array.isArray(base)) return (override as unknown as T) ?? base
  if (isPlainObject(base)) {
    const result: Record<string, unknown> = { ...(base as Record<string, unknown>) }
    for (const key of Object.keys(override as Record<string, unknown>)) {
      const overrideValue = (override as Record<string, unknown>)[key]
      if (overrideValue === undefined) continue
      const baseValue = (base as Record<string, unknown>)[key]
      result[key] = isPlainObject(baseValue) && isPlainObject(overrideValue)
        ? mergeAssumptions(baseValue, overrideValue)
        : overrideValue
    }
    return result as T
  }
  return (override as unknown as T) ?? base
}

/**
 * Diferencia `edited` contra `base` y devuelve solo las hojas que cambiaron, como
 * DeepPartial. Se usa para guardar overrides por propiedad sin "congelar" los campos
 * que el usuario no tocó (esos siguen el default global si cambia después).
 */
export function diffAssumptions<T>(base: T, edited: T): DeepPartial<T> {
  if (Array.isArray(base) || Array.isArray(edited)) {
    return (JSON.stringify(base) === JSON.stringify(edited) ? undefined : edited) as DeepPartial<T>
  }
  if (isPlainObject(base) && isPlainObject(edited)) {
    const result: Record<string, unknown> = {}
    for (const key of Object.keys(edited)) {
      const diffed = diffAssumptions((base as Record<string, unknown>)[key], (edited as Record<string, unknown>)[key])
      if (diffed !== undefined) result[key] = diffed
    }
    return result as DeepPartial<T>
  }
  return (base === edited ? undefined : edited) as DeepPartial<T>
}

export function getEffectiveAssumptions(
  global: GlobalAssumptions,
  override: PropertyOverrides | undefined | null,
): GlobalAssumptions {
  return mergeAssumptions<GlobalAssumptions>(global, override)
}
