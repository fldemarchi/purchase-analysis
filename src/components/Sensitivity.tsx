import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useAppState } from '../state/AppState'
import { getEffectiveAssumptions, type GlobalAssumptions } from '../lib/assumptions'
import { computeFullAnalysis } from '../lib/scenarios'
import type { Property } from '../lib/schema'
import { formatPct, formatUsd } from '../lib/format'

interface SliderDef {
  key: string
  label: string
  min: number
  max: number
  step: number
  default: number
  format: (v: number) => string
}

const SLIDERS: SliderDef[] = [
  { key: 'interestRateDelta', label: 'Tasa de interés (Δ pts)', min: -3, max: 3, step: 0.1, default: 0, format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}pp` },
  { key: 'downPaymentDelta', label: 'Down payment (Δ pts)', min: -15, max: 15, step: 1, default: 0, format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(0)}pp` },
  { key: 'occupancyPct', label: 'Ocupación STR (Δ %)', min: -30, max: 30, step: 5, default: 0, format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(0)}%` },
  { key: 'adrPct', label: 'ADR (Δ %)', min: -30, max: 30, step: 5, default: 0, format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(0)}%` },
  { key: 'hoaPct', label: 'HOA (Δ %)', min: -30, max: 30, step: 5, default: 0, format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(0)}%` },
  { key: 'appreciationDelta', label: 'Apreciación anual (Δ pts)', min: -3, max: 3, step: 0.1, default: 0, format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}pp` },
]

type SliderValues = Record<string, number>

function applyPerturbation(
  property: Property,
  assumptions: GlobalAssumptions,
  values: SliderValues,
): { property: Property; assumptions: GlobalAssumptions } {
  const nextAssumptions: GlobalAssumptions = JSON.parse(JSON.stringify(assumptions))
  const nextProperty: Property = { ...property }

  nextAssumptions.financing.interestRatePct = Math.max(0.001, assumptions.financing.interestRatePct + values.interestRateDelta / 100)
  nextAssumptions.financing.downPaymentPct = Math.min(0.9, Math.max(0.05, assumptions.financing.downPaymentPct + values.downPaymentDelta / 100))
  nextAssumptions.projection.appreciationPctAnnual = assumptions.projection.appreciationPctAnnual + values.appreciationDelta / 100

  nextAssumptions.strA.seasonality = assumptions.strA.seasonality.map((s) => ({
    ...s,
    occupancyPct: Math.min(1, Math.max(0, s.occupancyPct * (1 + values.occupancyPct / 100))),
  }))

  if (property.adr_estimado != null) {
    nextProperty.adr_estimado = property.adr_estimado * (1 + values.adrPct / 100)
  }
  if (property.hoa_mensual != null) {
    nextProperty.hoa_mensual = property.hoa_mensual * (1 + values.hoaPct / 100)
  }

  return { property: nextProperty, assumptions: nextAssumptions }
}

function metricFromAnalysis(analysis: ReturnType<typeof computeFullAnalysis>, projectionYears: number[]): number {
  const maxYear = Math.max(...projectionYears)
  const irrRecord = analysis.recommendedStrategy === 'LTR' ? analysis.saleIrrB : analysis.saleIrrA
  const irr = irrRecord[maxYear]?.irrWithFirpta
  return irr ?? 0
}

export default function Sensitivity() {
  const { properties, globalAssumptions, getOverride } = useAppState()
  const [propertyId, setPropertyId] = useState<string>(properties[0]?.id ?? '')
  const [sliders, setSliders] = useState<SliderValues>(() =>
    Object.fromEntries(SLIDERS.map((s) => [s.key, s.default])),
  )

  const property = properties.find((p) => p.id === propertyId)

  if (properties.length === 0) {
    return <p className="text-center text-slate-500 py-24">Cargá al menos una propiedad para ver el análisis de sensibilidad.</p>
  }
  if (!property) {
    return <p className="text-center text-slate-500 py-24">Elegí una propiedad.</p>
  }

  const baseAssumptions = getEffectiveAssumptions(globalAssumptions, getOverride(property.id))

  const liveAnalysis = useMemo(() => {
    const perturbed = applyPerturbation(property, baseAssumptions, sliders)
    return computeFullAnalysis(perturbed.property, perturbed.assumptions)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [property, baseAssumptions, sliders])

  const baseAnalysis = useMemo(() => computeFullAnalysis(property, baseAssumptions), [property, baseAssumptions])
  const baseMetric = metricFromAnalysis(baseAnalysis, baseAssumptions.projection.years)
  const liveMetric = metricFromAnalysis(liveAnalysis, baseAssumptions.projection.years)

  const tornadoData = useMemo(() => {
    return SLIDERS.map((def) => {
      const lowValues = { ...Object.fromEntries(SLIDERS.map((s) => [s.key, 0])), [def.key]: def.min }
      const highValues = { ...Object.fromEntries(SLIDERS.map((s) => [s.key, 0])), [def.key]: def.max }
      const lowAnalysis = computeFullAnalysis(...Object.values(applyPerturbation(property, baseAssumptions, lowValues)) as [Property, GlobalAssumptions])
      const highAnalysis = computeFullAnalysis(...Object.values(applyPerturbation(property, baseAssumptions, highValues)) as [Property, GlobalAssumptions])
      const lowMetric = metricFromAnalysis(lowAnalysis, baseAssumptions.projection.years) - baseMetric
      const highMetric = metricFromAnalysis(highAnalysis, baseAssumptions.projection.years) - baseMetric
      const rangeMin = Math.min(lowMetric, highMetric)
      const rangeMax = Math.max(lowMetric, highMetric)
      return {
        name: def.label.replace(/ \(.*\)/, ''),
        base: rangeMin, // invisible offset bar
        range: rangeMax - rangeMin, // visible bar, stacked on top of `base`
        low: rangeMin,
        high: rangeMax,
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }).sort((a, b) => b.range - a.range)
  }, [property, baseAssumptions, baseMetric])

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold">Sensibilidad</h2>
          <p className="text-sm text-slate-500 mt-1">
            Métrica de salida: IRR a {Math.max(...baseAssumptions.projection.years)} años (con FIRPTA) del escenario
            recomendado.
          </p>
        </div>
        <select value={propertyId} onChange={(e) => setPropertyId(e.target.value)} className="rounded-md border border-slate-300 text-sm px-2 py-1.5">
          {properties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.direccion ?? p.id}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-2 sm:grid-cols-3 gap-4">
        <div>
          <p className="text-xs text-slate-400">IRR base</p>
          <p className="text-xl font-semibold">{formatPct(baseMetric)}</p>
        </div>
        <div>
          <p className="text-xs text-slate-400">IRR con sliders actuales</p>
          <p className="text-xl font-semibold">{formatPct(liveMetric)}</p>
        </div>
        <div>
          <p className="text-xs text-slate-400">Cash flow anual (recomendado)</p>
          <p className="text-xl font-semibold">
            {formatUsd(liveAnalysis.recommendedStrategy === 'LTR' ? liveAnalysis.comparison.cashFlowB : liveAnalysis.comparison.cashFlowAPure)}
          </p>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
        <h4 className="font-medium">Sliders en vivo</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {SLIDERS.map((def) => (
            <div key={def.key}>
              <div className="flex justify-between text-xs text-slate-500 mb-1">
                <span>{def.label}</span>
                <span className="font-medium">{def.format(sliders[def.key])}</span>
              </div>
              <input
                type="range"
                min={def.min}
                max={def.max}
                step={def.step}
                value={sliders[def.key]}
                onChange={(e) => setSliders((prev) => ({ ...prev, [def.key]: Number(e.target.value) }))}
                className="w-full"
              />
            </div>
          ))}
        </div>
        <button
          onClick={() => setSliders(Object.fromEntries(SLIDERS.map((s) => [s.key, s.default])))}
          className="text-xs text-slate-500 underline"
        >
          Resetear sliders
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-4">
        <h4 className="font-medium mb-1">Tornado — qué variable mueve más el retorno</h4>
        <p className="text-xs text-slate-500 mb-3">
          Impacto en IRR ({Math.max(...baseAssumptions.projection.years)} años) al mover cada variable a su extremo,
          manteniendo las demás en su valor base.
        </p>
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={tornadoData} layout="vertical" margin={{ left: 40 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis type="number" tickFormatter={(v) => `${(v * 100).toFixed(0)}%`} fontSize={12} />
            <YAxis type="category" dataKey="name" width={140} fontSize={12} />
            <Tooltip
              formatter={(_value, key, entry: { payload?: { low: number; high: number } }) => {
                if (key !== 'range' || !entry.payload) return null
                const p = entry.payload
                return [`${(p.low * 100).toFixed(1)}pp a ${(p.high * 100).toFixed(1)}pp`, 'Rango IRR']
              }}
            />
            <Bar dataKey="base" stackId="t" fill="transparent" />
            <Bar dataKey="range" stackId="t" fill="#38bdf8">
              {tornadoData.map((_, i) => (
                <Cell key={i} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
