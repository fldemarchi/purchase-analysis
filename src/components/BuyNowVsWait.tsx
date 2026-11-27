import { useMemo, useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useAppState } from '../state/AppState'
import { getEffectiveAssumptions } from '../lib/assumptions'
import { computeBuyNowVsWait, STRATEGY_LABELS, type StrategyId } from '../lib/buyNowVsWait'
import { formatPct, formatUsd } from '../lib/format'
import { emptyPropertyData, type Property } from '../lib/schema'
import type { SavingsPlanInputs } from '../lib/savings'

const STRATEGY_COLORS: Record<StrategyId, string> = {
  loan: '#7c3aed',
  loanPrepay: '#0ea5e9',
  waitCash: '#16a34a',
  noBuy: '#94a3b8',
}
const IDS: StrategyId[] = ['loan', 'loanPrepay', 'waitCash', 'noBuy']
const MONTH_NAMES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function whenLabel(m: number | null): string {
  if (m === null) return 'no compra'
  if (m === 0) return 'hoy'
  const d = new Date()
  d.setMonth(d.getMonth() + m)
  return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`
}

/**
 * ¿Comprar ya con préstamo o esperar y comprar cash? Simula el patrimonio mes a mes con los
 * parámetros del plan de ahorro, para una propiedad del listado o un depto genérico.
 */
export default function BuyNowVsWait({ plan, onPlanChange }: { plan: SavingsPlanInputs; onPlanChange: (p: Partial<SavingsPlanInputs>) => void }) {
  const { properties, globalAssumptions, overrides } = useAppState()
  const [propertyId, setPropertyId] = useState<string>('generic')
  const [scenario, setScenario] = useState<'A' | 'B'>('B')
  const [horizonYears, setHorizonYears] = useState(10)
  const selected = properties.find((p) => p.id === propertyId) ?? null
  const a = useMemo(
    () => (selected ? getEffectiveAssumptions(globalAssumptions, overrides[selected.id]) : globalAssumptions),
    [selected, globalAssumptions, overrides],
  )
  const [downPaymentPct, setDownPaymentPct] = useState<number>(Math.max(a.financing.downPaymentPct, a.financing.lenderMinDownPaymentPct))
  const effectiveScenario = selected ? scenario : 'B'

  const property: Property = useMemo(
    () =>
      selected ?? {
        ...(emptyPropertyData() as unknown as Property),
        id: 'generic',
        precio: plan.targetPrice,
        hoa_mensual: plan.hoaMonthly,
        renta_ltr_mercado: plan.genericRentMonthly,
        createdAt: '',
        updatedAt: '',
      },
    [selected, plan.targetPrice, plan.hoaMonthly, plan.genericRentMonthly],
  )

  const result = useMemo(
    () => computeBuyNowVsWait({ property, a, scenario: effectiveScenario, downPaymentPct, plan, horizonYears }),
    [property, a, effectiveScenario, downPaymentPct, plan, horizonYears],
  )
  const H = result.horizonMonths
  const best = result.strategies[result.best]
  const noBuyEnd = result.strategies.noBuy.timeline[H].netWorth

  const dpOptions = [...new Set([0.25, 0.3, 0.35, 0.4, 0.5, 0.6, 0.75, a.financing.downPaymentPct].filter((d) => d >= a.financing.lenderMinDownPaymentPct && d < 1))].sort((x, y) => x - y)
  const checkpoints = [1, 3, 5, 10, 15, 20].filter((y) => y <= horizonYears)

  const chartData = result.strategies.noBuy.timeline
    .filter((p) => p.month % 3 === 0)
    .map((p) => {
      const row: Record<string, number | string> = { label: p.month === 0 ? 'hoy' : `${(p.month / 12).toFixed(p.month % 12 ? 1 : 0)}a` }
      for (const id of IDS) row[STRATEGY_LABELS[id]] = Math.round(result.strategies[id].timeline[p.month].netWorth)
      return row
    })

  const select = 'rounded-md border border-slate-300 px-2.5 py-1.5 text-sm w-full'

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
      <div>
        <h3 className="font-medium">¿Comprar ya con préstamo o esperar y comprar cash?</h3>
        <p className="text-xs text-slate-500 mt-1">
          Simula tu patrimonio mes a mes con el ahorro, el rendimiento y la suba de precios de arriba. Patrimonio = ahorro líquido + lo que te
          quedaría si vendieras el depto (valor − {formatPct(a.projection.sellingCostsPct, 0)} de costos de venta − saldo del préstamo). Cada
          estrategia compra recién cuando el ahorro cubre todos los costos de cierre y además te deja el colchón (o las reservas que pide el
          lender, lo que sea mayor).
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="col-span-2">
          <label className="block text-xs text-slate-500 mb-1">Propiedad</label>
          <select className={select} value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
            <option value="generic">Depto genérico del plan ({formatUsd(plan.targetPrice)}, LTR)</option>
            {properties
              .filter((p) => p.precio)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.direccion ?? p.id} — {formatUsd(p.precio)}
                </option>
              ))}
          </select>
        </div>
        {selected ? (
          <div>
            <label className="block text-xs text-slate-500 mb-1">Estrategia de alquiler</label>
            <select className={select} value={scenario} onChange={(e) => setScenario(e.target.value as 'A' | 'B')}>
              <option value="B">LTR</option>
              <option value="A">STR</option>
            </select>
          </div>
        ) : (
          <div>
            <label className="block text-xs text-slate-500 mb-1">Renta LTR estimada</label>
            <div className="relative">
              <input
                type="number"
                step={50}
                value={plan.genericRentMonthly}
                onChange={(e) => onPlanChange({ genericRentMonthly: Number(e.target.value) })}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
              <span className="absolute right-2.5 top-1.5 text-xs text-slate-400">$/mes</span>
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs text-slate-500 mb-1">Down payment</label>
            <select className={select} value={downPaymentPct} onChange={(e) => setDownPaymentPct(Number(e.target.value))}>
              {dpOptions.map((d) => (
                <option key={d} value={d}>
                  {formatPct(d, 0)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Horizonte</label>
            <select className={select} value={horizonYears} onChange={(e) => setHorizonYears(Number(e.target.value))}>
              {[5, 10, 15, 20].map((y) => (
                <option key={y} value={y}>
                  {y} años
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {plan.monthlySavings <= 0 && (
        <p className="text-xs rounded-md px-3 py-2 bg-amber-50 text-amber-800 border border-amber-200">
          El ahorro mensual del plan está en {formatUsd(plan.monthlySavings)}: cargalo arriba para que la comparación tenga sentido.
        </p>
      )}

      <div className="rounded-md p-3 text-sm bg-slate-900 text-white">
        <p className="font-semibold">
          A {horizonYears} años, lo que más patrimonio deja es: {STRATEGY_LABELS[result.best].toLowerCase()}
        </p>
        <p className="text-xs text-slate-400 mt-1">
          {formatUsd(best.timeline[H].netWorth)} de patrimonio
          {result.best !== 'noBuy' && <> ({formatUsd(best.timeline[H].netWorth - noBuyEnd)} más que no comprar)</>}
          {best.purchaseMonth !== null && <>, comprando {whenLabel(best.purchaseMonth) === 'hoy' ? 'hoy' : `en ${whenLabel(best.purchaseMonth)}`}</>}.
          {IDS.filter((id) => !result.strategies[id].lenderApproves).length > 0 && (
            <> Las estrategias con préstamo que el lender no aprobaría (DSCR bajo) no se consideran.</>
          )}
        </p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-slate-500">
              <th className="py-1.5 pr-3 font-normal"> </th>
              {IDS.map((id) => (
                <th key={id} className="py-1.5 pr-3 font-medium" style={{ color: STRATEGY_COLORS[id] }}>
                  {STRATEGY_LABELS[id]}
                  {id === result.best && ' ★'}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <Row label="Cuándo comprás" values={IDS.map((id) => (id === 'noBuy' ? '—' : whenLabel(result.strategies[id].purchaseMonth)))} />
            <Row label="Precio al comprar" values={IDS.map((id) => formatUsd(result.strategies[id].purchasePrice))} />
            <Row label="Préstamo" values={IDS.map((id) => (result.strategies[id].loanAmt ? formatUsd(result.strategies[id].loanAmt) : '—'))} />
            <Row
              label="Cash que ponés al cerrar"
              hint="Down/precio + closing + title + legales + LLC + appraisal + amoblado (las reservas del lender no se gastan)"
              values={IDS.map((id) => (result.strategies[id].cashSpentAtClose ? formatUsd(result.strategies[id].cashSpentAtClose) : '—'))}
            />
            <Row
              label="DSCR (lender)"
              values={IDS.map((id) => {
                const s = result.strategies[id]
                if (s.dscrAtPurchase == null) return '—'
                return `${s.dscrAtPurchase.toFixed(2)}${s.lenderApproves ? '' : ' ✗ no aprueba'}`
              })}
              tones={IDS.map((id) => (result.strategies[id].lenderApproves ? '' : 'text-red-600'))}
            />
            <Row
              label="Cash flow del depto (1er año)"
              values={IDS.map((id) => {
                const v = result.strategies[id].monthlyCashFlowAtPurchase
                return v == null ? '—' : `${formatUsd(v)}/mes`
              })}
              tones={IDS.map((id) => ((result.strategies[id].monthlyCashFlowAtPurchase ?? 0) < 0 ? 'text-red-600' : ''))}
            />
            <Row
              label="Sin deuda desde"
              values={IDS.map((id) => {
                const s = result.strategies[id]
                if (!s.loanAmt) return '—'
                return s.debtFreeMonth != null ? whenLabel(s.debtFreeMonth) : `después de ${horizonYears} años`
              })}
            />
            <Row label={`Intereses pagados (${horizonYears} años)`} values={IDS.map((id) => (result.strategies[id].totalInterest ? formatUsd(result.strategies[id].totalInterest) : '—'))} />
            {checkpoints.map((y) => (
              <Row
                key={y}
                emphasis={y === horizonYears}
                label={`Patrimonio a ${y} año${y > 1 ? 's' : ''}`}
                values={IDS.map((id) => formatUsd(result.strategies[id].timeline[y * 12].netWorth))}
              />
            ))}
          </tbody>
        </table>
      </div>

      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="label" fontSize={11} interval={Math.max(0, Math.floor(chartData.length / 10) - 1)} />
          <YAxis fontSize={11} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} width={60} />
          <Tooltip formatter={(v) => formatUsd(Number(v))} />
          <Legend />
          {IDS.map((id) => (
            <Line
              key={id}
              type="monotone"
              dataKey={STRATEGY_LABELS[id]}
              stroke={STRATEGY_COLORS[id]}
              strokeWidth={id === result.best ? 3 : 1.5}
              strokeDasharray={result.strategies[id].lenderApproves ? undefined : '4 4'}
              dot={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>

      <p className="text-[11px] text-slate-400">
        Supuestos: tasa del préstamo {formatPct(a.financing.interestRatePct)} a {a.financing.loanTermYears} años, apreciación y suba de precios{' '}
        {formatPct(plan.priceGrowthPct)}/año, renta y HOA +{formatPct(a.projection.rentGrowthPctAnnual)}/año, ahorro rinde{' '}
        {formatPct(plan.savingsReturnPct)}/año. "Precancelar" manda todo el ahorro mensual y el cash flow del depto a bajar el préstamo hasta
        cancelarlo. Si el cash flow es negativo, lo cubre tu ahorro. No incluye impuestos sobre la renta ni FIRPTA (es una retención a cuenta,
        no un costo).
      </p>
    </div>
  )
}

function Row({ label, values, hint, emphasis, tones }: { label: string; values: string[]; hint?: string; emphasis?: boolean; tones?: string[] }) {
  return (
    <tr className={`border-b border-slate-100 ${emphasis ? 'font-semibold' : ''}`} title={hint}>
      <td className="py-1.5 pr-3 text-slate-500">{label}</td>
      {values.map((v, i) => (
        <td key={i} className={`py-1.5 pr-3 ${tones?.[i] ?? ''}`}>
          {v}
        </td>
      ))}
    </tr>
  )
}
