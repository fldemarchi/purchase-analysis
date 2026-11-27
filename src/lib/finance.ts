/**
 * Fórmulas financieras puras para el análisis de inversión inmobiliaria.
 * Sin dependencias de React ni de storage: todo son funciones (input) -> output,
 * fáciles de testear unitariamente.
 *
 * Convenciones:
 * - Tasas y porcentajes se pasan como fracción (0.07 = 7%), nunca como "7".
 * - Todos los montos son USD nominales (sin ajustar por inflación) salvo que se indique.
 * - Los flujos de caja "anuales" están en la convención de fin de período salvo que se aclare.
 */

// ---------------------------------------------------------------------------
// Préstamo / financiamiento
// ---------------------------------------------------------------------------

/** Monto de préstamo dado el precio de compra y el down payment (% del precio). */
export function loanAmount(price: number, downPaymentPct: number): number {
  return price * (1 - downPaymentPct)
}

/**
 * Pago mensual (Principal + Interés) de un préstamo amortizable a tasa fija.
 * PMT clásico de anualidades: PMT = P * r / (1 - (1+r)^-n)
 * Si la tasa anual es 0, es simplemente principal / n cuotas.
 */
export function pmt(principal: number, annualRate: number, termYears: number): number {
  const n = termYears * 12
  if (n <= 0) return 0
  const r = annualRate / 12
  if (r === 0) return principal / n
  return (principal * r) / (1 - Math.pow(1 + r, -n))
}

/**
 * Inversa de `pmt`: dado un pago mensual disponible, devuelve el principal máximo
 * que ese pago alcanza a financiar a esa tasa y plazo. Se usa para "¿qué down payment
 * necesito para llegar a determinado DSCR?".
 */
export function loanAmountFromPayment(monthlyPayment: number, annualRate: number, termYears: number): number {
  const n = termYears * 12
  if (n <= 0) return 0
  const r = annualRate / 12
  if (r === 0) return monthlyPayment * n
  return (monthlyPayment * (1 - Math.pow(1 + r, -n))) / r
}

export interface AmortizationRow {
  month: number
  payment: number
  principal: number
  interest: number
  balance: number
}

/** Tabla de amortización mes a mes completa. Útil para proyecciones de equity. */
export function amortizationSchedule(
  principal: number,
  annualRate: number,
  termYears: number,
): AmortizationRow[] {
  const monthlyPayment = pmt(principal, annualRate, termYears)
  const r = annualRate / 12
  const n = termYears * 12
  const rows: AmortizationRow[] = []
  let balance = principal
  for (let month = 1; month <= n; month++) {
    const interest = balance * r
    let principalPaid = monthlyPayment - interest
    if (month === n || principalPaid > balance) principalPaid = balance
    balance = Math.max(0, balance - principalPaid)
    rows.push({ month, payment: principalPaid + interest, principal: principalPaid, interest, balance })
  }
  return rows
}

/** Saldo del préstamo y capital/interés acumulado luego de N años (0 si termYears <= años). */
export function loanBalanceAfterYears(
  principal: number,
  annualRate: number,
  termYears: number,
  years: number,
): { balance: number; cumulativePrincipal: number; cumulativeInterest: number } {
  const schedule = amortizationSchedule(principal, annualRate, termYears)
  const months = Math.min(years * 12, schedule.length)
  if (months <= 0) {
    return { balance: principal, cumulativePrincipal: 0, cumulativeInterest: 0 }
  }
  const row = schedule[months - 1]
  const cumulativePrincipal = schedule.slice(0, months).reduce((s, r) => s + r.principal, 0)
  const cumulativeInterest = schedule.slice(0, months).reduce((s, r) => s + r.interest, 0)
  return { balance: row.balance, cumulativePrincipal, cumulativeInterest }
}

// ---------------------------------------------------------------------------
// Ingresos / gastos operativos / NOI
// ---------------------------------------------------------------------------

/**
 * NOI = Ingreso Bruto Efectivo - Gastos Operativos.
 * No incluye servicio de deuda. Incluimos como "gasto operativo" las reservas de
 * capex/SIRS que el usuario cargue, por prudencia de análisis (enfoque cash-conservador).
 */
export function noi(effectiveGrossIncome: number, operatingExpenses: number): number {
  return effectiveGrossIncome - operatingExpenses
}

/** Servicio de deuda anual = cuota mensual * 12. */
export function annualDebtService(monthlyPayment: number): number {
  return monthlyPayment * 12
}

/** Cash flow anual antes de impuestos = NOI - Servicio de deuda anual. */
export function cashFlow(noiValue: number, debtServiceAnnual: number): number {
  return noiValue - debtServiceAnnual
}

/** DSCR = NOI / Servicio de deuda anual. Sin deuda (debtService=0) se considera infinito. */
export function dscr(noiValue: number, debtServiceAnnual: number): number {
  if (debtServiceAnnual === 0) return Number.POSITIVE_INFINITY
  return noiValue / debtServiceAnnual
}

/**
 * DSCR "de calificación", como lo calculan la mayoría de los programas de DSCR loan
 * (los que se usan para foreign national buyers): renta BRUTA (sin descontar vacancy,
 * management, mantenimiento, ni nada operativo) sobre PITIA — Principal + Interés +
 * Taxes + Insurance + Association (HOA). No es lo mismo que un DSCR "económico" basado
 * en NOI completo: el lender no le importa cuánto gastás en gestión, mantenimiento,
 * reserva SIRS o LLC — eso es problema del dueño, no afecta si el banco te aprueba.
 */
export function lenderDscr(grossAnnualRent: number, annualPitia: number): number {
  if (annualPitia === 0) return Number.POSITIVE_INFINITY
  return grossAnnualRent / annualPitia
}

/** Cap rate = NOI / Precio de compra. */
export function capRate(noiValue: number, price: number): number {
  if (price === 0) return 0
  return noiValue / price
}

/** Cash-on-cash return = Cash flow anual / Cash total invertido para cerrar. */
export function cashOnCash(annualCashFlow: number, totalCashInvested: number): number {
  if (totalCashInvested === 0) return 0
  return annualCashFlow / totalCashInvested
}

/** Gross Rent Multiplier = Precio / Ingreso bruto anual. */
export function grm(price: number, grossAnnualIncome: number): number {
  if (grossAnnualIncome === 0) return 0
  return price / grossAnnualIncome
}

// ---------------------------------------------------------------------------
// Cash requerido para cerrar
// ---------------------------------------------------------------------------

export interface CashToCloseInputs {
  price: number
  downPaymentPct: number
  closingCostsPct: number
  titleEstimate: number
  appraisalEstimate: number
  legalEstimate: number
  llcSetupCost: number
  lenderReservesMonths: number
  monthlyPiti: number
  furnishingCost: number
  /** Special assessment ya pendiente/aprobado (assessment_pendiente del listing). Se asume a cargo
   *  del comprador salvo que se negocie lo contrario en la oferta — supuesto conservador. */
  pendingAssessment: number
}

export interface CashToCloseBreakdown {
  downPayment: number
  closingCosts: number
  title: number
  appraisal: number
  legal: number
  llcSetup: number
  lenderReserves: number
  furnishing: number
  pendingAssessment: number
  /** Suma de todo lo anterior: el desembolso total para cerrar. */
  total: number
  /** Todo lo que se paga además del capital puesto en la propiedad (down payment): total - downPayment. */
  extraCosts: number
}

/** Desglose del cash necesario para cerrar: down + closing costs + reservas del lender + amoblado + assessment pendiente. */
export function cashToCloseBreakdown(inputs: CashToCloseInputs): CashToCloseBreakdown {
  const downPayment = inputs.price * inputs.downPaymentPct
  const closingCosts = inputs.price * inputs.closingCostsPct
  const lenderReserves = inputs.monthlyPiti * inputs.lenderReservesMonths
  const extraCosts =
    closingCosts +
    inputs.titleEstimate +
    inputs.appraisalEstimate +
    inputs.legalEstimate +
    inputs.llcSetupCost +
    lenderReserves +
    inputs.furnishingCost +
    inputs.pendingAssessment
  return {
    downPayment,
    closingCosts,
    title: inputs.titleEstimate,
    appraisal: inputs.appraisalEstimate,
    legal: inputs.legalEstimate,
    llcSetup: inputs.llcSetupCost,
    lenderReserves,
    furnishing: inputs.furnishingCost,
    pendingAssessment: inputs.pendingAssessment,
    total: downPayment + extraCosts,
    extraCosts,
  }
}

/** Cash total necesario para cerrar (ver `cashToCloseBreakdown`). */
export function totalCashToClose(inputs: CashToCloseInputs): number {
  return cashToCloseBreakdown(inputs).total
}

/** PITI mensual = Principal+Interés + Impuestos/12 + Seguros/12 + HOA. */
export function monthlyPiti(
  monthlyPI: number,
  annualPropertyTax: number,
  annualInsurance: number,
  monthlyHoa: number,
): number {
  return monthlyPI + annualPropertyTax / 12 + annualInsurance / 12 + monthlyHoa
}

// ---------------------------------------------------------------------------
// Break-even
// ---------------------------------------------------------------------------

/**
 * Break-even occupancy (Escenario A, STR): ocupación mínima (0-1) para que
 * el ingreso neto de variable costs cubra costos fijos anuales + servicio de deuda.
 *
 * Ingreso variable neto por noche ocupada = ADR * (1 - fee plataforma - mgmt%) - costo variable/noche
 * Break-even = CostosFijosAnuales / (365 * IngresoVariableNetoPorNoche)
 */
export function breakEvenOccupancyA(
  fixedAnnualCosts: number,
  adr: number,
  netRevenuePerOccupiedNightPct: number,
  variableCostPerNight: number,
): number {
  const netPerNight = adr * netRevenuePerOccupiedNightPct - variableCostPerNight
  if (netPerNight <= 0) return Number.POSITIVE_INFINITY
  return fixedAnnualCosts / (365 * netPerNight)
}

/**
 * Break-even rent (Escenario B, LTR): renta mensual mínima para cubrir costos fijos +
 * servicio de deuda, dado un % de vacancia y management sobre la renta cobrada.
 * fixedCosts + debtService = 12 * rent * (1 - vacancyPct) * (1 - managementPct)
 */
export function breakEvenRentB(
  fixedAnnualCosts: number,
  debtServiceAnnual: number,
  vacancyPct: number,
  managementPct: number,
): number {
  const factor = (1 - vacancyPct) * (1 - managementPct)
  if (factor <= 0) return Number.POSITIVE_INFINITY
  return (fixedAnnualCosts + debtServiceAnnual) / (12 * factor)
}

// ---------------------------------------------------------------------------
// IRR / NPV
// ---------------------------------------------------------------------------

/** NPV a una tasa dada, cashflows[0] es el flujo del período 0 (típicamente negativo). */
export function npv(rate: number, cashflows: number[]): number {
  return cashflows.reduce((sum, cf, t) => sum + cf / Math.pow(1 + rate, t), 0)
}

/**
 * IRR por bisección sobre NPV(rate) = 0. Robusto para flujos con un solo cambio de signo
 * (típico de una inversión inmobiliaria: -equity inicial, luego cash flows +, luego +venta).
 * Devuelve null si no encuentra raíz en el rango [-0.99, 10] (1000%).
 */
export function irr(cashflows: number[], precision = 1e-7): number | null {
  if (cashflows.length < 2) return null
  let low = -0.99
  let high = 10
  const fLow = npv(low, cashflows)
  const fHigh = npv(high, cashflows)
  if (Number.isNaN(fLow) || Number.isNaN(fHigh)) return null
  if (fLow * fHigh > 0) {
    // No hay cambio de signo detectable en el rango: probamos igual con Newton simple desde 0.1
    return null
  }
  let mid = 0
  for (let i = 0; i < 200; i++) {
    mid = (low + high) / 2
    const fMid = npv(mid, cashflows)
    if (Math.abs(fMid) < precision) return mid
    if (fLow * fMid < 0) {
      high = mid
    } else {
      low = mid
    }
  }
  return mid
}

// ---------------------------------------------------------------------------
// Proyección de valor / equity / venta
// ---------------------------------------------------------------------------

/** Valor futuro con apreciación anual compuesta. */
export function projectedValue(price: number, appreciationPctAnnual: number, years: number): number {
  return price * Math.pow(1 + appreciationPctAnnual, years)
}

/** Renta/ingreso proyectado con crecimiento anual compuesto. */
export function grownAnnualValue(baseAnnual: number, growthPctAnnual: number, years: number): number {
  return baseAnnual * Math.pow(1 + growthPctAnnual, years)
}

/** Costos de venta = % sobre el precio de venta (comisiones, título, etc). */
export function sellingCosts(salePrice: number, sellingCostsPct: number): number {
  return salePrice * sellingCostsPct
}

/**
 * Retención FIRPTA: 15% (default legal, editable) sobre el PRECIO BRUTO de venta,
 * no sobre la ganancia. Aplica a extranjeros no residentes salvo excepciones/certificado de retención reducida.
 */
export function firptaWithholding(salePrice: number, firptaPct = 0.15): number {
  return salePrice * firptaPct
}

export interface SaleProceedsInputs {
  salePrice: number
  loanBalance: number
  sellingCostsPct: number
  firptaPct: number
  applyFirpta: boolean
}

/** Equity neto al vender: precio - saldo de deuda - costos de venta - (FIRPTA opcional). */
export function netSaleProceeds(inputs: SaleProceedsInputs): number {
  const costs = sellingCosts(inputs.salePrice, inputs.sellingCostsPct)
  const firpta = inputs.applyFirpta ? firptaWithholding(inputs.salePrice, inputs.firptaPct) : 0
  return inputs.salePrice - inputs.loanBalance - costs - firpta
}

/** Depreciación anual informativa (edificio a 27.5 años, terreno no deprecia). */
export function annualDepreciation(buildingValue: number, periodYears = 27.5): number {
  if (periodYears === 0) return 0
  return buildingValue / periodYears
}

// ---------------------------------------------------------------------------
// Punto de indiferencia (noches personales) STR con uso personal vs LTR
// ---------------------------------------------------------------------------

/**
 * Dado el cash flow B (LTR) y una función que recalcula el cash flow A "en caja"
 * (sin valor imputado) para N noches personales, encuentra por búsqueda binaria el
 * número de noches personales a partir del cual A dejar de convenir a B en valor total
 * (cash flow A + valor imputado de esas noches >= cash flow B).
 * Devuelve la cantidad de noches de equilibrio (redondeada) o null si nunca se cruza
 * dentro de [0, maxNights].
 */
export function personalUseIndifferenceNights(
  cashFlowBAnnual: number,
  cashFlowAAtNights: (nights: number) => number,
  imputedValuePerNight: number,
  maxNights = 365,
): number | null {
  const totalValueAt = (nights: number) => cashFlowAAtNights(nights) + nights * imputedValuePerNight
  // Si incluso en 0 noches A+imputado < B, y la función es decreciente en cash flow puro
  // a medida que aumentan noches (menos noches disponibles para alquilar), buscamos el
  // último N donde totalValueAt(N) >= cashFlowBAnnual.
  let lastOk: number | null = null
  for (let n = 0; n <= maxNights; n++) {
    if (totalValueAt(n) >= cashFlowBAnnual) {
      lastOk = n
    }
  }
  return lastOk
}
