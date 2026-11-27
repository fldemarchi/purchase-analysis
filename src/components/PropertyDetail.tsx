import { useEffect, useRef, useState } from 'react'
import { useAppState } from '../state/AppState'
import { diffAssumptions, getEffectiveAssumptions } from '../lib/assumptions'
import { computeDscrTargets, computeFullAnalysis } from '../lib/scenarios'
import { formatDate, formatNumber, formatPct, formatUsd } from '../lib/format'
import PropertyFieldForm from './PropertyFieldForm'
import PropertyPhotos from './PropertyPhotos'
import AssumptionsForm from './AssumptionsForm'
import SeasonalityChart from './SeasonalityChart'
import FinancedVsCash from './FinancedVsCash'
import LoanLevels from './LoanLevels'
import Waterfall, { type WaterfallStep } from './Waterfall'
import type { PropertyDataField } from '../lib/schema'

export default function PropertyDetail({
  propertyId,
  onBack,
  onSelectProperty,
}: {
  propertyId: string | null
  onBack: () => void
  onSelectProperty: (id: string) => void
}) {
  const { properties, globalAssumptions, getOverride, setOverride, getFieldMeta, setFieldMeta, upsertProperty } =
    useAppState()
  const [showRawData, setShowRawData] = useState(false)
  const [showOverrides, setShowOverrides] = useState(false)
  const [showSaved, setShowSaved] = useState(false)
  const savedTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (savedTimeoutRef.current) clearTimeout(savedTimeoutRef.current)
    }
  }, [])

  function flashSaved() {
    setShowSaved(true)
    if (savedTimeoutRef.current) clearTimeout(savedTimeoutRef.current)
    savedTimeoutRef.current = setTimeout(() => setShowSaved(false), 1800)
  }

  const property = properties.find((p) => p.id === propertyId)

  if (!property) {
    return (
      <div className="text-center py-24">
        <p className="text-slate-500 mb-4">Elegí una propiedad del listado.</p>
        <button onClick={onBack} className="rounded-md bg-slate-900 text-white text-sm px-4 py-2">
          Volver al listado
        </button>
      </div>
    )
  }

  const override = getOverride(property.id)
  const effective = getEffectiveAssumptions(globalAssumptions, override)
  const analysis = computeFullAnalysis(property, effective)
  const { resultA, resultB, comparison, financingA, financingB } = analysis
  const meta = getFieldMeta(property.id) ?? {}

  const dscrScenarioType =
    analysis.recommendedStrategy === 'STR' ? 'A' : analysis.recommendedStrategy === 'LTR' ? 'B' : analysis.dscrA >= analysis.dscrB ? 'A' : 'B'
  const dscrTargets = computeDscrTargets(property, effective, dscrScenarioType)

  function handleFieldChange(field: PropertyDataField, value: unknown) {
    if (!property) return
    upsertProperty({ ...property, [field]: value, updatedAt: new Date().toISOString() })
    setFieldMeta(property.id, { ...meta, [field]: 'user' })
    flashSaved()
  }

  function handlePhotosChange(photos: string[]) {
    if (!property) return
    upsertProperty({ ...property, fotos: photos.length > 0 ? photos : null, updatedAt: new Date().toISOString() })
    flashSaved()
  }

  function handleAssumptionsChange(next: typeof effective) {
    if (!property) return
    flashSaved()
    const diff = diffAssumptions(globalAssumptions, next)
    setOverride(property.id, diff)
  }

  const waterfallA: WaterfallStep[] = [
    { label: 'Renta STR', value: resultA.rentRevenue, kind: 'income' },
    { label: 'Cleaning (ingreso)', value: resultA.cleaningIncome, kind: 'income' },
    { label: 'HOA', value: resultA.hoaAnnual, kind: 'expense' },
    { label: 'Impuestos', value: resultA.propertyTaxAnnual, kind: 'expense' },
    { label: 'Seguros', value: resultA.insuranceAnnual, kind: 'expense' },
    { label: 'Servicios', value: resultA.utilitiesAnnual, kind: 'expense' },
    { label: 'Cleaning (costo)', value: resultA.cleaningCost, kind: 'expense' },
    { label: 'Fee plataforma', value: resultA.platformFee, kind: 'expense' },
    { label: 'Management STR', value: resultA.managementFee, kind: 'expense' },
    { label: 'Impuestos alojamiento', value: resultA.lodgingTaxTotal, kind: 'expense' },
    { label: 'Licencia STR', value: resultA.licenseCost, kind: 'expense' },
    { label: 'LLC mantenimiento', value: resultA.llcMaintenanceAnnual, kind: 'expense' },
    { label: 'Mantenimiento gral.', value: resultA.generalMaintenance, kind: 'expense' },
    { label: 'Reserva SIRS', value: resultA.sirsReserve, kind: 'expense' },
    { label: 'CapEx amoblado', value: resultA.capexFurniture, kind: 'expense' },
    { label: 'NOI', value: resultA.noi, kind: 'total' },
    { label: 'Servicio de deuda', value: resultA.annualDebtService, kind: 'expense' },
    { label: 'Cash flow A (caja)', value: resultA.cashFlowAnnual, kind: 'total' },
  ]

  const waterfallB: WaterfallStep[] = [
    { label: 'Renta LTR bruta', value: resultB.grossAnnualRent, kind: 'income' },
    { label: 'Vacancy', value: resultB.vacancyLoss, kind: 'expense' },
    { label: 'HOA', value: resultB.hoaAnnual, kind: 'expense' },
    { label: 'Impuestos', value: resultB.propertyTaxAnnual, kind: 'expense' },
    { label: 'Seguros', value: resultB.insuranceAnnual, kind: 'expense' },
    { label: 'Management LTR', value: resultB.managementFee, kind: 'expense' },
    { label: 'LLC mantenimiento', value: resultB.llcMaintenanceAnnual, kind: 'expense' },
    { label: 'Mantenimiento gral.', value: resultB.generalMaintenance, kind: 'expense' },
    { label: 'Rotación inquilino', value: resultB.tenantTurnoverCost, kind: 'expense' },
    { label: 'Reserva SIRS', value: resultB.sirsReserve, kind: 'expense' },
    { label: 'NOI', value: resultB.noi, kind: 'total' },
    { label: 'Servicio de deuda', value: resultB.annualDebtService, kind: 'expense' },
    { label: 'Cash flow B', value: resultB.cashFlowAnnual, kind: 'total' },
  ]

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-16">
      <div
        aria-live="polite"
        className={`fixed top-4 right-4 z-50 flex items-center gap-1.5 rounded-md bg-emerald-600 text-white text-sm font-medium px-3 py-1.5 shadow-lg transition-opacity duration-300 ${
          showSaved ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        ✓ Guardado
      </div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <button onClick={onBack} className="text-sm text-slate-500 hover:underline mb-1">
            ← Volver al listado
          </button>
          <h2 className="text-xl font-semibold">{property.direccion ?? '(sin dirección)'}</h2>
          <p className="text-sm text-slate-500">
            {property.zona ?? '—'} · {formatUsd(property.precio)} · {formatNumber(property.beds)} bed /{' '}
            {formatNumber(property.baths)} bath · {formatNumber(property.sqft)} sqft
            {property.url && (
              <>
                {' · '}
                <a href={property.url} target="_blank" rel="noreferrer" className="text-sky-600 hover:underline">
                  Ver listing original ↗
                </a>
              </>
            )}
          </p>
        </div>
        <select
          value={property.id}
          onChange={(e) => onSelectProperty(e.target.value)}
          className="rounded-md border border-slate-300 text-sm px-2 py-1.5"
        >
          {properties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.direccion ?? p.id}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-4">
        <PropertyPhotos photos={property.fotos ?? []} onChange={handlePhotosChange} />
      </div>

      {/* Warnings */}
      <div className="space-y-2">
        {!resultA.viable && (
          <div className="rounded-md bg-red-50 border border-red-300 text-red-800 text-sm px-3 py-2 font-medium">
            ⚠️ STR inviable: {resultA.viabilityReason}
          </div>
        )}
        {property.str_permitido === 'prohibido' && (
          <div className="rounded-md bg-red-50 border border-red-300 text-red-800 text-sm px-3 py-2 font-medium">
            ⚠️ El STR está marcado como PROHIBIDO en esta propiedad/zona. No asumas que Escenario A es legal acá.
          </div>
        )}
        {(property.str_permitido === 'restringido' || property.str_permitido === 'desconocido' || property.str_permitido === null) && (
          <div className="rounded-md bg-amber-50 border border-amber-300 text-amber-800 text-sm px-3 py-2">
            ⚠️ Estado legal del STR: {property.str_permitido ?? 'desconocido'}. Verificá el reglamento del condominio
            y la normativa municipal antes de asumir que Escenario A es viable.
          </div>
        )}
        {resultA.irsPersonalUseWarning && (
          <div className="rounded-md bg-amber-50 border border-amber-300 text-amber-800 text-sm px-3 py-2">
            ℹ️ El uso personal ({formatNumber(resultA.personalNightsTotal)} noches) supera el umbral de{' '}
            {effective.irs.personalUseThresholdDays} días o el {formatPct(effective.irs.personalUseThresholdPctOfRentedDays)}{' '}
            de las noches alquiladas: cambia el tratamiento fiscal de las deducciones en EE.UU. (indicativo, no
            asesoramiento fiscal).
          </div>
        )}
        {analysis.dscrA < effective.financing.dscrMinThreshold && resultA.viable && (
          <div className="rounded-md bg-amber-50 border border-amber-300 text-amber-800 text-sm px-3 py-2">
            ⚠️ DSCR Escenario A ({analysis.dscrA.toFixed(2)}) por debajo del mínimo habitual del lender (
            {effective.financing.dscrMinThreshold}).
          </div>
        )}
        {analysis.dscrB < effective.financing.dscrMinThreshold && (
          <div className="rounded-md bg-amber-50 border border-amber-300 text-amber-800 text-sm px-3 py-2">
            ⚠️ DSCR Escenario B ({analysis.dscrB.toFixed(2)}) por debajo del mínimo habitual del lender (
            {effective.financing.dscrMinThreshold}).
          </div>
        )}
      </div>

      {/* Qué haría falta para llegar al DSCR mínimo */}
      {!dscrTargets.alreadyMeetsTarget && (
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <h4 className="font-medium mb-1">
            ¿Qué necesitarías para llegar a DSCR {effective.financing.dscrMinThreshold} (Escenario {dscrScenarioType})?
          </h4>
          {!dscrTargets.achievable ? (
            <p className="text-sm text-slate-600">
              Ni siquiera comprando ~100% cash (sin préstamo) alcanza: el HOA + impuestos + seguro ya superan la
              renta bruta ajustada por el mínimo del lender. Ningún cambio de financiamiento lo arregla — hace falta
              una renta más alta o gastos fijos (HOA, seguro) más bajos.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-slate-400">Down payment necesario (mismo precio)</p>
                <p className="font-semibold text-base">
                  {formatPct(dscrTargets.requiredDownPaymentPct)}{' '}
                  <span className="text-xs text-slate-400 font-normal">
                    (vs {formatPct(effective.financing.downPaymentPct)} actual)
                  </span>
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Precio máximo (mismo down payment)</p>
                <p className="font-semibold text-base">
                  {formatUsd(dscrTargets.requiredMaxPrice)}{' '}
                  <span className="text-xs text-slate-400 font-normal">(vs {formatUsd(property.precio)} actual)</span>
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Veredicto */}
      <div className="bg-slate-900 text-white rounded-lg p-4">
        <p className="text-sm text-slate-300">Veredicto</p>
        <p className="text-lg font-medium mt-1">{comparison.verdictLabel}</p>
        <div className="grid grid-cols-3 gap-4 mt-3 text-sm">
          <div>
            <p className="text-slate-400">Cash flow A (caja)</p>
            <p className="font-semibold text-base">{formatUsd(comparison.cashFlowAPure)}/año</p>
          </div>
          <div>
            <p className="text-slate-400">Cash flow A + vacaciones</p>
            <p className="font-semibold text-base">{formatUsd(comparison.cashFlowAWithImputed)}/año</p>
          </div>
          <div>
            <p className="text-slate-400">Cash flow B (LTR)</p>
            <p className="font-semibold text-base">{formatUsd(comparison.cashFlowB)}/año</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 mt-3 text-sm border-t border-slate-700 pt-3">
          <div>
            <p className="text-slate-400">Punto de indiferencia (noches personales)</p>
            <p className="font-medium">
              {comparison.indifferenceNights === null
                ? 'No se cruza en el rango analizado'
                : `${comparison.indifferenceNights} noches (a ~${formatUsd(comparison.imputedValuePerNightAtIndifference, true)}/noche)`}
            </p>
          </div>
          <div>
            <p className="text-slate-400">Downside regulatorio de A (si se prohíbe STR)</p>
            <p className="font-medium">{formatUsd(comparison.downsideCashFlowA)}/año (converge a B)</p>
          </div>
        </div>
      </div>

      {/* Métricas lado a lado */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <MetricsCard
          title="Escenario A — STR con uso personal"
          noi={resultA.noi}
          cashFlowMonthly={resultA.cashFlowMonthlyAvg}
          cashFlowAnnual={resultA.cashFlowAnnual}
          coc={analysis.cashOnCashA}
          capRate={analysis.capRateA}
          dscr={analysis.dscrA}
          grossRent={resultA.rentRevenue}
          pitia={analysis.pitiaA}
          grm={analysis.grmA}
          breakEven={`${formatPct(resultA.breakEvenOccupancyPct)} ocupación`}
          cashToClose={financingA.cashToClose}
        />
        <MetricsCard
          title="Escenario B — LTR sin uso personal"
          noi={resultB.noi}
          cashFlowMonthly={resultB.cashFlowMonthlyAvg}
          cashFlowAnnual={resultB.cashFlowAnnual}
          coc={analysis.cashOnCashB}
          capRate={analysis.capRateB}
          dscr={analysis.dscrB}
          grossRent={resultB.grossAnnualRent}
          pitia={analysis.pitiaB}
          grm={analysis.grmB}
          breakEven={`${formatUsd(resultB.breakEvenRentMonthly)}/mes`}
          cashToClose={financingB.cashToClose}
        />
      </div>

      {/* Financiado vs cash */}
      <FinancedVsCash analysis={analysis} assumptions={effective} price={property.precio ?? 0} />

      {/* Niveles de préstamo */}
      <LoanLevels
        property={property}
        assumptions={effective}
        defaultScenario={analysis.recommendedStrategy === 'STR' ? 'A' : 'B'}
      />

      {/* Waterfalls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <h4 className="font-medium mb-3">Waterfall — Escenario A</h4>
          <Waterfall steps={waterfallA} />
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <h4 className="font-medium mb-3">Waterfall — Escenario B</h4>
          <Waterfall steps={waterfallB} />
        </div>
      </div>

      {/* Estacionalidad */}
      <div className="bg-white border border-slate-200 rounded-lg p-4">
        <h4 className="font-medium mb-1">Estacionalidad y uso personal (Escenario A)</h4>
        <p className="text-xs text-slate-500 mb-3">
          {formatNumber(resultA.personalNightsTotal)} noches de uso personal/año · {formatNumber(resultA.occupiedNightsTotal, 0)}{' '}
          noches ocupadas/año · ADR promedio ponderado {formatUsd(resultA.blendedAdr, true)}
        </p>
        <SeasonalityChart months={resultA.months} />
      </div>

      {/* Proyección anual */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 overflow-x-auto">
        <h4 className="font-medium mb-3">Proyección — Escenario ganador ({analysis.recommendedStrategy})</h4>
        <ProjectionTable
          rows={analysis.recommendedStrategy === 'LTR' ? analysis.projectionRowsB : analysis.projectionRowsA}
          years={effective.projection.years}
          saleIrr={analysis.recommendedStrategy === 'LTR' ? analysis.saleIrrB : analysis.saleIrrA}
        />
        <p className="text-xs text-slate-400 mt-2">
          Depreciación anual informativa (edificio a {effective.projection.depreciationPeriodYears} años):{' '}
          {formatUsd(analysis.annualDepreciation)}/año. Indicativo, no asesoramiento fiscal.
        </p>
      </div>

      {/* Datos crudos editables */}
      <div className="bg-white border border-slate-200 rounded-lg p-4">
        <button onClick={() => setShowRawData((v) => !v)} className="font-medium flex items-center gap-2">
          {showRawData ? '▾' : '▸'} Datos de la propiedad
        </button>
        {showRawData && (
          <div className="mt-3">
            <PropertyFieldForm data={property} meta={meta} onChange={handleFieldChange} />
            <p className="text-xs text-slate-400 mt-2">
              Cargado: {formatDate(property.createdAt)} · Actualizado: {formatDate(property.updatedAt)}
            </p>
          </div>
        )}
      </div>

      {/* Overrides por propiedad */}
      <div className="bg-white border border-slate-200 rounded-lg p-4">
        <button onClick={() => setShowOverrides((v) => !v)} className="font-medium flex items-center gap-2">
          {showOverrides ? '▾' : '▸'} Supuestos financieros — override de esta propiedad
        </button>
        {showOverrides && (
          <div className="mt-3 space-y-2">
            <p className="text-xs text-slate-500">
              Lo que edites acá solo aplica a esta propiedad. Los campos que no toques siguen el default global.
            </p>
            <AssumptionsForm value={effective} onChange={handleAssumptionsChange} />
          </div>
        )}
      </div>
    </div>
  )
}

function MetricsCard({
  title,
  noi,
  cashFlowMonthly,
  cashFlowAnnual,
  coc,
  capRate,
  dscr,
  grossRent,
  pitia,
  grm,
  breakEven,
  cashToClose,
}: {
  title: string
  noi: number
  cashFlowMonthly: number
  cashFlowAnnual: number
  coc: number
  capRate: number
  dscr: number
  grossRent: number
  pitia: number
  grm: number
  breakEven: string
  cashToClose: number
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4">
      <h4 className="font-medium mb-3">{title}</h4>
      <div className="grid grid-cols-2 gap-3 text-sm">
        <Metric label="NOI" value={formatUsd(noi)} />
        <Metric label="Cash flow mensual" value={formatUsd(cashFlowMonthly)} />
        <Metric label="Cash flow anual" value={formatUsd(cashFlowAnnual)} />
        <Metric label="Cash-on-cash" value={formatPct(coc)} />
        <Metric label="Cap rate" value={formatPct(capRate)} />
        <Metric label="DSCR" value={Number.isFinite(dscr) ? dscr.toFixed(2) : '∞'} />
        <Metric label="GRM" value={grm.toFixed(1)} />
        <Metric label="Break-even" value={breakEven} />
        <Metric label="Cash to close" value={formatUsd(cashToClose)} />
      </div>
      <div className="mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500">
        <span className="font-medium text-slate-600">DSCR</span> = Renta bruta / PITIA (P&I+Taxes+Insurance+HOA) ={' '}
        {formatUsd(grossRent)} / {formatUsd(pitia)} ={' '}
        <span className="font-semibold text-slate-700">{Number.isFinite(dscr) ? dscr.toFixed(2) : '∞'}</span>
        <p className="mt-1 text-[11px] text-slate-400">
          Es el DSCR "de calificación" que mira el lender para aprobar el préstamo — no descuenta vacancy,
          management, mantenimiento, reserva SIRS ni LLC (esos sí están en el NOI y el cash flow de arriba).
        </p>
      </div>
    </div>
  )
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-slate-400">{label}</p>
      <p className="font-semibold">{value}</p>
    </div>
  )
}

function ProjectionTable({
  rows,
  years,
  saleIrr,
}: {
  rows: ReturnType<typeof computeFullAnalysis>['projectionRowsA']
  years: number[]
  saleIrr: ReturnType<typeof computeFullAnalysis>['saleIrrA']
}) {
  const highlighted = rows.filter((r) => years.includes(r.year))
  return (
    <div className="space-y-3">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-slate-500 border-b border-slate-200">
            <th className="py-1.5 pr-3">Año</th>
            <th className="py-1.5 pr-3">Valor propiedad</th>
            <th className="py-1.5 pr-3">Saldo préstamo</th>
            <th className="py-1.5 pr-3">Equity</th>
            <th className="py-1.5 pr-3">Cash flow del año</th>
            <th className="py-1.5 pr-3">Cash flow acumulado</th>
            <th className="py-1.5 pr-3">Venta neta (c/FIRPTA)</th>
            <th className="py-1.5 pr-3">Venta neta (s/FIRPTA)</th>
          </tr>
        </thead>
        <tbody>
          {highlighted.map((row) => (
            <tr key={row.year} className="border-b border-slate-100">
              <td className="py-1.5 pr-3 font-medium">{row.year}</td>
              <td className="py-1.5 pr-3">{formatUsd(row.propertyValue)}</td>
              <td className="py-1.5 pr-3">{formatUsd(row.loanBalance)}</td>
              <td className="py-1.5 pr-3">{formatUsd(row.equity)}</td>
              <td className="py-1.5 pr-3">{formatUsd(row.cashFlowThisYear)}</td>
              <td className="py-1.5 pr-3">{formatUsd(row.cumulativeCashFlow)}</td>
              <td className="py-1.5 pr-3">{formatUsd(row.netSaleProceedsIfSoldNow)}</td>
              <td className="py-1.5 pr-3">{formatUsd(row.netSaleProceedsIfSoldNowNoFirpta)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {years.map((y) => {
          const irr = saleIrr[y]
          if (!irr) return null
          return (
            <div key={y} className="bg-slate-50 rounded-md p-3 text-sm">
              <p className="font-medium mb-1">Venta en el año {y}</p>
              <p>
                IRR c/FIRPTA: <span className="font-semibold">{irr.irrWithFirpta !== null ? formatPct(irr.irrWithFirpta) : '—'}</span>{' '}
                · s/FIRPTA: <span className="font-semibold">{irr.irrWithoutFirpta !== null ? formatPct(irr.irrWithoutFirpta) : '—'}</span>
              </p>
              <p>
                Equity múltiple c/FIRPTA: <span className="font-semibold">{irr.equityMultipleWithFirpta.toFixed(2)}x</span>{' '}
                · s/FIRPTA: <span className="font-semibold">{irr.equityMultipleWithoutFirpta.toFixed(2)}x</span>
              </p>
            </div>
          )
        })}
      </div>
    </div>
  )
}
