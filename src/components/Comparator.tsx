import { useMemo, useState } from 'react'
import { useAppState } from '../state/AppState'
import { getEffectiveAssumptions } from '../lib/assumptions'
import { computeFullAnalysis } from '../lib/scenarios'
import { formatNumber, formatPct, formatUsd } from '../lib/format'

export default function Comparator({ initialIds, onBack }: { initialIds: string[]; onBack: () => void }) {
  const { properties, globalAssumptions, getOverride } = useAppState()
  const [selectedIds, setSelectedIds] = useState<string[]>(initialIds.slice(0, 4))

  const selected = selectedIds.map((id) => properties.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p)

  const analyses = useMemo(
    () =>
      selected.map((property) => {
        const effective = getEffectiveAssumptions(globalAssumptions, getOverride(property.id))
        return { property, effective, analysis: computeFullAnalysis(property, effective) }
      }),
    [selected, globalAssumptions, getOverride],
  )

  function toggle(id: string) {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id)
      if (prev.length >= 4) return prev
      return [...prev, id]
    })
  }

  const rows: { label: string; get: (a: (typeof analyses)[number]) => string }[] = [
    { label: 'Precio', get: (a) => formatUsd(a.property.precio) },
    { label: 'Zona', get: (a) => a.property.zona ?? '—' },
    { label: 'HOA mensual', get: (a) => formatUsd(a.property.hoa_mensual) },
    {
      label: 'Down payment',
      get: (a) =>
        `${formatPct(a.effective.financing.downPaymentPct)} (${formatUsd((a.property.precio ?? 0) * a.effective.financing.downPaymentPct)})`,
    },
    { label: 'Estrategia recomendada', get: (a) => a.analysis.recommendedStrategy },
    { label: 'STR viable', get: (a) => (a.analysis.resultA.viable ? 'Sí' : 'No') },
    { label: 'Estado legal STR', get: (a) => a.property.str_permitido ?? 'desconocido' },
    { label: 'ADR promedio (A)', get: (a) => (a.analysis.resultA.blendedAdr > 0 ? `${formatUsd(a.analysis.resultA.blendedAdr, true)}/noche` : '—') },
    { label: 'Renta mensual (B)', get: (a) => (a.analysis.resultB.rentMonthly != null ? `${formatUsd(a.analysis.resultB.rentMonthly)}/mes` : '—') },
    { label: 'NOI A / B', get: (a) => `${formatUsd(a.analysis.resultA.noi)} / ${formatUsd(a.analysis.resultB.noi)}` },
    { label: 'Cash flow A (caja)', get: (a) => formatUsd(a.analysis.comparison.cashFlowAPure) },
    { label: 'Cash flow A + vacaciones', get: (a) => formatUsd(a.analysis.comparison.cashFlowAWithImputed) },
    { label: 'Cash flow B', get: (a) => formatUsd(a.analysis.comparison.cashFlowB) },
    { label: 'Cash-on-cash A / B', get: (a) => `${formatPct(a.analysis.cashOnCashA)} / ${formatPct(a.analysis.cashOnCashB)}` },
    { label: 'Cap rate A / B', get: (a) => `${formatPct(a.analysis.capRateA)} / ${formatPct(a.analysis.capRateB)}` },
    {
      label: 'DSCR A / B',
      get: (a) => `${Number.isFinite(a.analysis.dscrA) ? a.analysis.dscrA.toFixed(2) : '∞'} / ${Number.isFinite(a.analysis.dscrB) ? a.analysis.dscrB.toFixed(2) : '∞'}`,
    },
    { label: 'GRM A / B', get: (a) => `${a.analysis.grmA.toFixed(1)} / ${a.analysis.grmB.toFixed(1)}` },
    { label: 'Break-even ocupación A', get: (a) => formatPct(a.analysis.resultA.breakEvenOccupancyPct) },
    { label: 'Break-even renta B', get: (a) => formatUsd(a.analysis.resultB.breakEvenRentMonthly) },
    { label: 'Cash to close A', get: (a) => formatUsd(a.analysis.financingA.cashToClose) },
    { label: 'Cash to close B', get: (a) => formatUsd(a.analysis.financingB.cashToClose) },
    { label: 'Compra cash: cash to close A / B', get: (a) => `${formatUsd(a.analysis.cash.financingA.cashToClose)} / ${formatUsd(a.analysis.cash.financingB.cashToClose)}` },
    { label: 'Compra cash: cash flow mensual A / B', get: (a) => `${formatUsd(a.analysis.cash.resultA.cashFlowMonthlyAvg)} / ${formatUsd(a.analysis.cash.resultB.cashFlowMonthlyAvg)}` },
    { label: 'Compra cash: cash-on-cash A / B', get: (a) => `${formatPct(a.analysis.cash.cashOnCashA)} / ${formatPct(a.analysis.cash.cashOnCashB)}` },
    {
      label: 'Conviene (VPN) A / B',
      get: (a) => {
        const y = a.effective.projection.years[a.effective.projection.years.length - 1]
        const w = (x: 'financiado' | 'cash' | 'empate') => (x === 'empate' ? 'empate' : x === 'cash' ? 'cash' : 'financiar')
        return y == null ? '—' : `${w(a.analysis.financingVsCash.A[y].winner)} / ${w(a.analysis.financingVsCash.B[y].winner)} (año ${y})`
      },
    },
    { label: 'Punto de indiferencia (noches)', get: (a) => (a.analysis.comparison.indifferenceNights === null ? '—' : formatNumber(a.analysis.comparison.indifferenceNights)) },
  ]

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <button onClick={onBack} className="text-sm text-slate-500 hover:underline mb-1">
            ← Volver al listado
          </button>
          <h2 className="text-xl font-semibold">Comparador (hasta 4 propiedades)</h2>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-3">
        <p className="text-xs text-slate-500 mb-2">Elegí hasta 4 propiedades:</p>
        <div className="flex flex-wrap gap-2">
          {properties.map((p) => (
            <label
              key={p.id}
              className={`text-xs px-2 py-1 rounded-md border cursor-pointer ${
                selectedIds.includes(p.id) ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-300 text-slate-600'
              }`}
            >
              <input type="checkbox" className="hidden" checked={selectedIds.includes(p.id)} onChange={() => toggle(p.id)} />
              {p.direccion ?? p.id}
            </label>
          ))}
        </div>
      </div>

      {analyses.length === 0 ? (
        <p className="text-center text-slate-400 py-16">Seleccioná al menos una propiedad para comparar.</p>
      ) : (
        <div className="overflow-x-auto bg-white border border-slate-200 rounded-lg">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="py-2 px-3 text-left text-slate-400 font-normal w-56">Métrica</th>
                {analyses.map(({ property }) => (
                  <th key={property.id} className="py-2 px-3 text-left font-medium min-w-[180px]">
                    {property.direccion ?? '(sin dirección)'}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className="border-b border-slate-100">
                  <td className="py-2 px-3 text-slate-500">{row.label}</td>
                  {analyses.map((a) => (
                    <td key={a.property.id} className="py-2 px-3">
                      {row.get(a)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
