import { formatUsd } from '../lib/format'

export interface WaterfallStep {
  label: string
  value: number
  kind: 'income' | 'expense' | 'total'
}

/**
 * Waterfall simplificado: barras horizontales proporcionales al valor absoluto,
 * verdes para ingresos, rojas para egresos, azul oscuro para el total final.
 */
export default function Waterfall({ steps }: { steps: WaterfallStep[] }) {
  const max = Math.max(...steps.map((s) => Math.abs(s.value)), 1)
  return (
    <div className="space-y-1.5">
      {steps.map((step, i) => {
        const widthPct = (Math.abs(step.value) / max) * 100
        const color = step.kind === 'income' ? 'bg-emerald-500' : step.kind === 'expense' ? 'bg-red-400' : 'bg-slate-800'
        return (
          <div key={i} className="flex items-center gap-2 text-sm">
            <span className="w-40 shrink-0 text-slate-600 truncate">{step.label}</span>
            <div className="flex-1 bg-slate-100 rounded h-5 relative overflow-hidden">
              <div className={`h-full rounded ${color}`} style={{ width: `${widthPct}%` }} />
            </div>
            <span className={`w-28 shrink-0 text-right font-medium ${step.kind === 'expense' ? 'text-red-600' : step.kind === 'total' ? 'text-slate-900' : 'text-emerald-700'}`}>
              {step.kind === 'expense' && step.value > 0 ? '-' : ''}
              {formatUsd(step.value)}
            </span>
          </div>
        )
      })}
    </div>
  )
}
