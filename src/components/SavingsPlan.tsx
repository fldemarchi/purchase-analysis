import { useEffect, useMemo, useRef, useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar, BarChart, Cell } from 'recharts'
import { useAppState } from '../state/AppState'
import BuyNowVsWait from './BuyNowVsWait'
import { formatPct, formatUsd } from '../lib/format'
import * as storage from '../lib/storage'
import {
  TXN_CATEGORY_LABELS,
  computeSavingsPlan,
  defaultSavingsPlanInputs,
  groupByCounterparty,
  maxAffordablePriceToday,
  monthlyFlows,
  parseBankCsv,
  requiredMonthlySavings,
  summarizeFlows,
  type ParsedBankCsv,
  type SavingsPlanInputs,
  type TxnCategory,
} from '../lib/savings'

const MONTH_NAMES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return `${MONTH_NAMES[m - 1]} ${String(y).slice(2)}`
}

function futureMonthLabel(monthsFromNow: number): string {
  const d = new Date()
  d.setMonth(d.getMonth() + monthsFromNow)
  return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`
}

function durationLabel(months: number): string {
  if (months === 0) return 'hoy'
  const y = Math.floor(months / 12)
  const m = months % 12
  return [y ? `${y} año${y > 1 ? 's' : ''}` : '', m ? `${m} mes${m > 1 ? 'es' : ''}` : ''].filter(Boolean).join(' y ')
}

function Field({
  label,
  value,
  onChange,
  suffix,
  step = 1,
  hint,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  suffix?: string
  step?: number
  hint?: string
}) {
  return (
    <div title={hint}>
      <label className="block text-xs text-slate-500 mb-1">{label}</label>
      <div className="relative">
        <input
          type="number"
          step={step}
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm outline-none focus:border-slate-500"
        />
        {suffix && <span className="absolute right-2.5 top-1.5 text-xs text-slate-400">{suffix}</span>}
      </div>
    </div>
  )
}

const pctField = (v: number) => Math.round(v * 1000) / 10

export default function SavingsPlan() {
  const { globalAssumptions: a } = useAppState()
  const [inputs, setInputs] = useState<SavingsPlanInputs>(() => ({ ...defaultSavingsPlanInputs(a), ...(storage.loadSavingsPlan() ?? {}) }))
  useEffect(() => storage.saveSavingsPlan(inputs), [inputs])
  const patch = (p: Partial<SavingsPlanInputs>) => setInputs((prev) => ({ ...prev, ...p }))

  // --- Import del banco (solo en memoria) ---
  const [bank, setBank] = useState<ParsedBankCsv | null>(null)
  const [fileName, setFileName] = useState<string>('')
  const [categories, setCategories] = useState<Record<string, TxnCategory>>({})
  const [windowMonths, setWindowMonths] = useState<number | null>(12)
  const fileRef = useRef<HTMLInputElement>(null)

  const groups = useMemo(() => (bank ? groupByCounterparty(bank.txns) : []), [bank])
  const effectiveCategories = useMemo(() => {
    const out: Record<string, TxnCategory> = {}
    for (const g of groups) out[g.counterparty] = categories[g.counterparty] ?? g.autoCategory
    return out
  }, [groups, categories])
  const flows = useMemo(() => (bank ? monthlyFlows(bank.txns, effectiveCategories) : []), [bank, effectiveCategories])
  const summary = useMemo(() => summarizeFlows(flows, windowMonths), [flows, windowMonths])

  const onFile = async (file: File) => {
    const text = await file.text()
    setBank(parseBankCsv(text))
    setFileName(file.name)
    setCategories({})
  }

  // --- Plan ---
  const plan = useMemo(() => computeSavingsPlan(inputs, a), [inputs, a])
  const maxToday = useMemo(() => maxAffordablePriceToday(inputs, a), [inputs, a])
  const horizons = [12, 24, 36, 60]
  const scenarios = useMemo(
    () =>
      [
        { name: 'Conservador', desc: 'ahorrás 25% menos, precios +1.5 pp', p: { monthlySavings: inputs.monthlySavings * 0.75, priceGrowthPct: inputs.priceGrowthPct + 0.015 } },
        { name: 'Base', desc: 'tus supuestos', p: {} },
        { name: 'Optimista', desc: 'ahorrás 25% más, precios −1 pp', p: { monthlySavings: inputs.monthlySavings * 1.25, priceGrowthPct: inputs.priceGrowthPct - 0.01 } },
      ].map((s) => ({ ...s, result: computeSavingsPlan({ ...inputs, ...s.p }, a) })),
    [inputs, a],
  )

  const chartMonths = Math.min(plan.timeline.length - 1, Math.max(36, (plan.monthsToGoal ?? 48) + 12))
  const chartData = plan.timeline.slice(0, chartMonths + 1).map((p) => ({
    label: p.month === 0 ? 'hoy' : futureMonthLabel(p.month),
    Ahorro: Math.round(p.savings),
    Meta: Math.round(p.goal),
  }))

  const g = plan.goalToday

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Plan de ahorro para comprar cash</h2>
        <p className="text-sm text-slate-500 mt-1">
          Cuánto te falta, cuándo llegás y cuánto tenés que ahorrar por mes. La meta incluye todos los costos de cerrar una compra cash y un
          colchón de costos fijos para después de comprar, y se mueve con la suba de precios mientras ahorrás.
        </p>
      </div>

      {/* Parámetros */}
      <div className="bg-white border border-slate-200 rounded-lg p-4">
        <h3 className="font-medium mb-3">Tus números</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Field label="Ahorro disponible hoy" value={inputs.currentSavings} onChange={(v) => patch({ currentSavings: v })} suffix="$" step={1000} />
          <Field label="Precio objetivo (de hoy)" value={inputs.targetPrice} onChange={(v) => patch({ targetPrice: v })} suffix="$" step={5000} />
          <Field
            label="Ahorro neto por mes"
            value={Math.round(inputs.monthlySavings)}
            onChange={(v) => patch({ monthlySavings: v })}
            suffix="$/mes"
            step={100}
            hint="Lo podés calcular abajo importando los movimientos del banco"
          />
          <div>
            <label className="block text-xs text-slate-500 mb-1">Estrategia</label>
            <select
              className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              value={inputs.strategy}
              onChange={(e) => patch({ strategy: e.target.value as 'A' | 'B' })}
            >
              <option value="B">LTR (sin amoblar)</option>
              <option value="A">STR (suma amoblado {formatUsd(a.strA.furnitureInitialCost)})</option>
            </select>
          </div>
          <Field label="Rendimiento del ahorro" value={pctField(inputs.savingsReturnPct)} onChange={(v) => patch({ savingsReturnPct: v / 100 })} suffix="%/año" step={0.1} />
          <Field label="Suba de precios" value={pctField(inputs.priceGrowthPct)} onChange={(v) => patch({ priceGrowthPct: v / 100 })} suffix="%/año" step={0.1} />
          <Field label="HOA mensual estimado" value={inputs.hoaMonthly} onChange={(v) => patch({ hoaMonthly: v })} suffix="$/mes" step={50} />
          <Field label="Colchón post compra" value={inputs.cushionMonths} onChange={(v) => patch({ cushionMonths: v })} suffix="meses" />
        </div>
        <button
          type="button"
          className="mt-3 text-xs text-slate-500 underline"
          onClick={() => {
            if (confirm('¿Volver los parámetros del plan a los valores por default?')) setInputs(defaultSavingsPlanInputs(a))
          }}
        >
          Restaurar defaults
        </button>
      </div>

      {/* Resultado */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="rounded-lg p-4 bg-slate-900 text-white md:col-span-1">
          <p className="text-xs text-slate-400">¿Cuándo podés comprar?</p>
          {plan.monthsToGoal === 0 ? (
            <p className="text-2xl font-semibold mt-1">Ya te alcanza</p>
          ) : plan.monthsToGoal != null ? (
            <>
              <p className="text-2xl font-semibold mt-1">{futureMonthLabel(plan.monthsToGoal)}</p>
              <p className="text-sm text-slate-300">en {durationLabel(plan.monthsToGoal)}</p>
            </>
          ) : (
            <p className="text-lg font-semibold mt-1">
              {inputs.monthlySavings <= 0 ? 'Sin ahorro mensual no llegás' : 'No llegás en 20 años con este ritmo'}
            </p>
          )}
          {plan.goalAtPurchase && plan.monthsToGoal! > 0 && (
            <p className="text-xs text-slate-400 mt-2">
              Para entonces el depto costaría ~{formatUsd(plan.goalAtPurchase.price)} y la meta total sería {formatUsd(plan.goalAtPurchase.total)}.
            </p>
          )}
        </div>
        <div className="rounded-lg p-4 bg-white border border-slate-200">
          <p className="text-xs text-slate-500">Te falta hoy</p>
          <p className={`text-2xl font-semibold mt-1 ${plan.gapToday > 0 ? 'text-slate-900' : 'text-emerald-700'}`}>
            {plan.gapToday > 0 ? formatUsd(plan.gapToday) : `Te sobran ${formatUsd(-plan.gapToday)}`}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Meta hoy {formatUsd(g.total)} vs. ahorro {formatUsd(inputs.currentSavings)} ({formatPct(inputs.currentSavings / g.total, 0)} cubierto)
          </p>
        </div>
        <div className="rounded-lg p-4 bg-white border border-slate-200">
          <p className="text-xs text-slate-500">Con lo que tenés hoy te alcanza para</p>
          <p className="text-2xl font-semibold mt-1">{formatUsd(maxToday)}</p>
          <p className="text-xs text-slate-500 mt-1">de precio, pagando cash con todos los costos y el colchón incluidos.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Desglose de la meta */}
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <h3 className="font-medium mb-2">¿Qué incluye la meta? (precios de hoy)</h3>
          <table className="w-full text-sm">
            <tbody>
              <tr className="border-b border-slate-100">
                <td className="py-1.5 text-slate-500">Precio</td>
                <td className="py-1.5 text-right">{formatUsd(g.price)}</td>
              </tr>
              <tr className="border-b border-slate-100" title="Closing costs cash, title, legales, armado de la LLC y amoblado si es STR">
                <td className="py-1.5 text-slate-500">
                  Costos de cierre cash ({formatPct(a.financing.cashClosingCostsPct)} + title + legales + LLC{inputs.strategy === 'A' ? ' + amoblado' : ''})
                </td>
                <td className="py-1.5 text-right">{formatUsd(g.closingExtras)}</td>
              </tr>
              <tr className="border-b border-slate-100">
                <td className="py-1.5 text-slate-500">
                  Colchón: {inputs.cushionMonths} meses × {formatUsd(g.monthlyCarry)}/mes (HOA + property tax + seguro + LLC)
                </td>
                <td className="py-1.5 text-right">{formatUsd(g.cushion)}</td>
              </tr>
              <tr className="font-semibold">
                <td className="py-1.5">Meta total</td>
                <td className="py-1.5 text-right">{formatUsd(g.total)}</td>
              </tr>
            </tbody>
          </table>
          <p className="text-[11px] text-slate-400 mt-2">
            Los % de closing, title, legales, LLC, property tax y seguro salen de "Supuestos". Una vez comprado, los costos fijos te quedan en{' '}
            {formatUsd(g.monthlyCarry)}/mes aunque el depto esté vacío.
          </p>
        </div>

        {/* Cuánto ahorrar */}
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <h3 className="font-medium mb-2">¿Cuánto tenés que ahorrar por mes para comprar en…?</h3>
          <table className="w-full text-sm">
            <tbody>
              {horizons.map((h) => {
                const req = requiredMonthlySavings(inputs, a, h)
                const ok = inputs.monthlySavings >= req
                return (
                  <tr key={h} className="border-b border-slate-100">
                    <td className="py-1.5 text-slate-500">
                      {durationLabel(h)} ({futureMonthLabel(h)})
                    </td>
                    <td className={`py-1.5 text-right font-medium ${ok ? 'text-emerald-700' : ''}`}>{req === 0 ? 'ya alcanza' : `${formatUsd(req)}/mes`}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <h4 className="text-sm font-medium mt-4 mb-1">Escenarios</h4>
          <table className="w-full text-sm">
            <tbody>
              {scenarios.map((s) => (
                <tr key={s.name} className="border-b border-slate-100">
                  <td className="py-1.5">
                    {s.name} <span className="text-xs text-slate-400">({s.desc})</span>
                  </td>
                  <td className="py-1.5 text-right">
                    {s.result.monthsToGoal == null ? 'no llega' : s.result.monthsToGoal === 0 ? 'hoy' : `${futureMonthLabel(s.result.monthsToGoal)} (${durationLabel(s.result.monthsToGoal)})`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Gráfico */}
      <div className="bg-white border border-slate-200 rounded-lg p-4">
        <h3 className="font-medium mb-2">Ahorro vs. meta</h3>
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="label" fontSize={11} interval={Math.max(0, Math.floor(chartData.length / 12) - 1)} />
            <YAxis fontSize={11} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} width={56} />
            <Tooltip formatter={(v) => formatUsd(Number(v))} />
            <Legend />
            {plan.monthsToGoal != null && plan.monthsToGoal > 0 && plan.monthsToGoal <= chartMonths && (
              <ReferenceLine x={chartData[plan.monthsToGoal].label} stroke="#16a34a" strokeDasharray="4 4" />
            )}
            <Line type="monotone" dataKey="Ahorro" stroke="#0ea5e9" strokeWidth={2} dot={false} />
            <Line type="monotone" dataKey="Meta" stroke="#0f172a" strokeWidth={2} strokeDasharray="6 3" dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Comprar ya vs. esperar */}
      <BuyNowVsWait plan={inputs} onPlanChange={patch} />

      {/* Import del banco */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-medium">Calcular tu ahorro mensual desde el banco</h3>
            <p className="text-xs text-slate-500 mt-1">
              Subí el CSV de movimientos (Mercury u otro con columnas fecha / descripción / monto). Se procesa en tu navegador y{' '}
              <span className="font-medium">no se guarda</span>: si recargás la página lo tenés que volver a subir.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {fileName && <span className="text-xs text-slate-500">{fileName}</span>}
            <button type="button" onClick={() => fileRef.current?.click()} className="rounded-md bg-slate-900 text-white text-sm px-3 py-1.5 hover:bg-slate-700">
              {bank ? 'Cambiar CSV' : 'Subir CSV'}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void onFile(f)
                e.target.value = ''
              }}
            />
          </div>
        </div>

        {bank && (
          <>
            <p className="text-xs text-slate-500">
              {bank.txns.length} movimientos completados ({bank.format === 'mercury' ? 'formato Mercury' : 'formato genérico'})
              {bank.skippedNotCompleted > 0 && `, ${bank.skippedNotCompleted} descartados por no completados (Failed)`}.
            </p>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Clasificación */}
              <div>
                <h4 className="text-sm font-medium mb-1">1. Revisá cómo se clasifica cada contraparte</h4>
                <p className="text-[11px] text-slate-400 mb-2">
                  Las transferencias entre tus cuentas no cuentan (si no, cada compra con tarjeta se contaría dos veces). Lo que mandás a un broker
                  cuenta como ahorro, no como gasto. Las marcadas con ⚠ son transferencias grandes o a otro banco: confirmá si son gasto, inversión
                  o plata que pasaste a otra cuenta tuya.
                </p>
                <div className="max-h-96 overflow-y-auto border border-slate-100 rounded">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-slate-50">
                      <tr className="text-left text-slate-500">
                        <th className="py-1 px-2 font-normal">Contraparte</th>
                        <th className="py-1 px-2 font-normal text-right">Total</th>
                        <th className="py-1 px-2 font-normal">Categoría</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groups.map((gr) => (
                        <tr key={gr.counterparty} className="border-t border-slate-100">
                          <td className="py-1 px-2">
                            {gr.needsReview && <span title="Revisar">⚠ </span>}
                            {gr.counterparty} <span className="text-slate-400">×{gr.count}</span>
                          </td>
                          <td className={`py-1 px-2 text-right ${gr.total < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{formatUsd(gr.total)}</td>
                          <td className="py-1 px-2">
                            <select
                              className={`w-full rounded border px-1 py-0.5 ${gr.needsReview && !categories[gr.counterparty] ? 'border-amber-400' : 'border-slate-300'}`}
                              value={effectiveCategories[gr.counterparty]}
                              onChange={(e) => setCategories((c) => ({ ...c, [gr.counterparty]: e.target.value as TxnCategory }))}
                            >
                              {(Object.keys(TXN_CATEGORY_LABELS) as TxnCategory[]).map((k) => (
                                <option key={k} value={k}>
                                  {TXN_CATEGORY_LABELS[k]}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Resultado mensual */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <h4 className="text-sm font-medium">2. Ahorro neto por mes</h4>
                  <select className="rounded border border-slate-300 text-xs px-1 py-0.5" value={windowMonths ?? 0} onChange={(e) => setWindowMonths(Number(e.target.value) || null)}>
                    <option value={3}>Últimos 3 meses</option>
                    <option value={6}>Últimos 6 meses</option>
                    <option value={12}>Últimos 12 meses</option>
                    <option value={0}>Todo el período ({flows.length} meses)</option>
                  </select>
                </div>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={flows.map((f) => ({ label: monthLabel(f.month), Neto: Math.round(f.net) }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" fontSize={10} />
                    <YAxis fontSize={10} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} width={48} />
                    <Tooltip formatter={(v) => formatUsd(Number(v))} />
                    <ReferenceLine y={0} stroke="#94a3b8" />
                    <Bar dataKey="Neto">
                      {flows.map((f, i) => (
                        <Cell
                          key={f.month}
                          fill={f.net >= 0 ? '#16a34a' : '#dc2626'}
                          fillOpacity={windowMonths == null || i >= flows.length - windowMonths ? 1 : 0.3}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
                <table className="w-full text-sm mt-2">
                  <tbody>
                    <tr className="border-b border-slate-100">
                      <td className="py-1 text-slate-500">Ingresos promedio</td>
                      <td className="py-1 text-right">{formatUsd(summary.avgIncome)}/mes</td>
                    </tr>
                    <tr className="border-b border-slate-100">
                      <td className="py-1 text-slate-500">Gastos promedio</td>
                      <td className="py-1 text-right">{formatUsd(summary.avgExpenses)}/mes</td>
                    </tr>
                    <tr className="border-b border-slate-100 font-semibold">
                      <td className="py-1">Ahorro neto promedio</td>
                      <td className={`py-1 text-right ${summary.avgNet < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{formatUsd(summary.avgNet)}/mes</td>
                    </tr>
                    <tr className="border-b border-slate-100">
                      <td className="py-1 text-slate-500">Mediana / peor mes</td>
                      <td className="py-1 text-right">
                        {formatUsd(summary.medianNet)} / {formatUsd(summary.worstNet)}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div className="flex gap-2 mt-2">
                  <button
                    type="button"
                    className="rounded-md bg-slate-900 text-white text-xs px-3 py-1.5 hover:bg-slate-700"
                    onClick={() => patch({ monthlySavings: Math.round(summary.avgNet) })}
                  >
                    Usar promedio ({formatUsd(summary.avgNet)})
                  </button>
                  <button
                    type="button"
                    className="rounded-md border border-slate-300 text-xs px-3 py-1.5 hover:bg-slate-100"
                    onClick={() => patch({ monthlySavings: Math.round(summary.medianNet) })}
                  >
                    Usar mediana ({formatUsd(summary.medianNet)})
                  </button>
                </div>
                <p className="text-[11px] text-slate-400 mt-2">
                  Si cobrás o gastás también desde otras cuentas u otros bancos, este número solo refleja esta cuenta: ajustá el
                  ahorro mensual a mano arriba.
                </p>
              </div>
            </div>
          </>
        )}
      </div>

      <p className="text-[11px] text-slate-400">
        Es una proyección para planificar, no asesoramiento financiero. Supone ahorro y rendimiento constantes y una suba de precios pareja; los
        costos de cierre fijos (title, legales, LLC, amoblado) no se ajustan por inflación.
      </p>
    </div>
  )
}
