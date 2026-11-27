import type { GlobalAssumptions } from '../lib/assumptions'
import type { CashToCloseBreakdown } from '../lib/finance'
import type { FullPropertyAnalysis } from '../lib/scenarios'
import { formatPct, formatUsd } from '../lib/format'

type Row = { label: string; hint?: string; values: string[]; emphasis?: boolean; tone?: (string | null)[] }

/**
 * Compara comprar con préstamo vs. comprar 100% cash, para los dos escenarios (STR y LTR):
 * cuánto hay que desembolsar para cerrar (con cada costo extra), qué ingreso queda después y
 * cuál de las dos formas rinde más a valor presente, considerando que el capital que no se
 * inmoviliza si se financia podría invertirse a otra tasa (costo de oportunidad).
 */
export default function FinancedVsCash({
  analysis,
  assumptions,
  price,
}: {
  analysis: FullPropertyAnalysis
  assumptions: GlobalAssumptions
  price: number
}) {
  const { cash, financingVsCash } = analysis
  const years = assumptions.projection.years
  const opp = assumptions.financing.opportunityCostPct

  const cols = [
    { key: 'A-fin', title: 'STR · Financiado', fin: analysis.financingA, res: analysis.resultA, coc: analysis.cashOnCashA, scenario: 'A' as const, isCash: false },
    { key: 'A-cash', title: 'STR · Cash', fin: cash.financingA, res: cash.resultA, coc: cash.cashOnCashA, scenario: 'A' as const, isCash: true },
    { key: 'B-fin', title: 'LTR · Financiado', fin: analysis.financingB, res: analysis.resultB, coc: analysis.cashOnCashB, scenario: 'B' as const, isCash: false },
    { key: 'B-cash', title: 'LTR · Cash', fin: cash.financingB, res: cash.resultB, coc: cash.cashOnCashB, scenario: 'B' as const, isCash: true },
  ]

  const capRateB = price > 0 ? analysis.resultB.noi / price : 0
  const capRateA = price > 0 ? analysis.resultA.noi / price : 0
  const winnerScenario: 'A' | 'B' = analysis.recommendedStrategy === 'STR' ? 'A' : 'B'
  const winnerCapRate = winnerScenario === 'A' ? capRateA : capRateB
  const mortgageRate = assumptions.financing.interestRatePct
  const negativeLeverage = winnerCapRate < mortgageRate

  const rows: Row[] = [
    {
      label: 'Precio de compra',
      values: cols.map(() => formatUsd(price)),
    },
    {
      label: 'Préstamo',
      values: cols.map((c) => (c.isCash ? '—' : formatUsd(c.fin.loanAmt))),
    },
    {
      label: 'Cuota mensual (P&I)',
      values: cols.map((c) => (c.isCash ? '—' : formatUsd(c.fin.monthlyPI))),
    },
    {
      label: 'Cash para cerrar',
      hint: 'Lo que efectivamente sale de tu bolsillo el día del cierre',
      emphasis: true,
      values: cols.map((c) => formatUsd(c.fin.cashToClose)),
    },
    {
      label: '↳ de eso, costos extra (sin contar el precio/down)',
      hint: 'Closing costs, title, legales, LLC, reservas del lender, amoblado y assessment pendiente',
      values: cols.map((c) => `${formatUsd(c.fin.cashToCloseBreakdown.extraCosts)} (${price > 0 ? formatPct(c.fin.cashToCloseBreakdown.extraCosts / price) : '—'} del precio)`),
    },
    {
      label: 'NOI',
      values: cols.map((c) => formatUsd(c.res.noi)),
    },
    {
      label: 'Cash flow mensual',
      emphasis: true,
      values: cols.map((c) => formatUsd(c.res.cashFlowMonthlyAvg)),
      tone: cols.map((c) => (c.res.cashFlowMonthlyAvg < 0 ? 'text-red-600' : 'text-emerald-700')),
    },
    {
      label: 'Cash flow anual',
      values: cols.map((c) => formatUsd(c.res.cashFlowAnnual)),
      tone: cols.map((c) => (c.res.cashFlowAnnual < 0 ? 'text-red-600' : 'text-emerald-700')),
    },
    {
      label: 'Cash-on-cash',
      hint: 'Cash flow anual / cash para cerrar',
      values: cols.map((c) => formatPct(c.coc)),
    },
    {
      label: 'DSCR (lo mira el lender)',
      values: cols.map((c) =>
        c.isCash ? 'n/a (sin lender)' : (() => {
          const d = c.scenario === 'A' ? analysis.dscrA : analysis.dscrB
          return Number.isFinite(d) ? d.toFixed(2) : '∞'
        })(),
      ),
    },
    {
      label: 'Break-even (STR: ocupación · LTR: renta)',
      values: cols.map((c) =>
        c.scenario === 'A'
          ? `${formatPct((c.res as typeof analysis.resultA).breakEvenOccupancyPct)} ocupación`
          : `${formatUsd((c.res as typeof analysis.resultB).breakEvenRentMonthly)}/mes`,
      ),
    },
  ]

  for (const y of years) {
    rows.push({
      label: `IRR si vendés en el año ${y}`,
      hint: assumptions.projection.applyFirptaInProjections ? 'Con retención FIRPTA' : 'Sin FIRPTA',
      values: cols.map((c) => {
        const r = (c.isCash ? (c.scenario === 'A' ? cash.saleIrrA : cash.saleIrrB) : c.scenario === 'A' ? analysis.saleIrrA : analysis.saleIrrB)[y]
        const v = assumptions.projection.applyFirptaInProjections ? r?.irrWithFirpta : r?.irrWithoutFirpta
        return v != null ? formatPct(v) : '—'
      }),
    })
    rows.push({
      label: `Valor presente neto (año ${y}) al ${formatPct(opp)}`,
      hint: 'Todos los flujos (inversión inicial, cash flows y venta) descontados al costo de oportunidad',
      values: cols.map((c) => {
        const row = financingVsCash[c.scenario][y]
        return formatUsd(c.isCash ? row.npvCash : row.npvFinanced)
      }),
    })
  }

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
      <div>
        <h4 className="font-medium">Comprar con préstamo vs. comprar cash</h4>
        <p className="text-xs text-slate-500 mt-1">
          Misma propiedad, mismo ingreso operativo (el NOI no cambia): lo que cambia es cuánto desembolsás al cerrar,
          la cuota que dejás de pagar y qué hacés con la plata que no inmovilizás si financiás.
        </p>
      </div>

      {/* Veredicto: la decisión financiar-vs-cash no depende de STR vs LTR (los flujos del préstamo son los mismos), así que va una tarjeta por horizonte. */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {years.map((y) => {
          const r = financingVsCash[winnerScenario][y]
          if (!r) return null
          return (
            <div key={y} className="rounded-md p-3 text-sm bg-slate-900 text-white">
              <p className="text-xs text-slate-400">Horizonte de {y} años</p>
              {r.winner === 'empate' ? (
                <p className="font-semibold">Financiado y cash rinden prácticamente lo mismo.</p>
              ) : (
                <p className="font-semibold">
                  Conviene {r.winner === 'cash' ? 'pagar cash' : 'financiar'}: {formatUsd(Math.abs(r.npvAdvantageOfFinancing))} más de valor presente
                </p>
              )}
              <p className="text-xs text-slate-400 mt-1">
                VPN financiado {formatUsd(r.npvFinanced)} · VPN cash {formatUsd(r.npvCash)} (al {formatPct(opp)} de costo de oportunidad)
              </p>
            </div>
          )
        })}
      </div>
      <p className="text-[11px] text-slate-400 -mt-2">
        Esta conclusión vale igual para STR y LTR: lo que decide si financiar conviene es la tasa del préstamo, el costo de oportunidad de tu
        capital y la apreciación, no el tipo de alquiler.
      </p>

      <div className={`text-xs rounded-md px-3 py-2 ${negativeLeverage ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'}`}>
        <span className="font-medium">Apalancamiento {negativeLeverage ? 'negativo' : 'positivo'}:</span> la propiedad rinde{' '}
        {formatPct(winnerCapRate)} sobre el precio (cap rate, escenario {winnerScenario === 'A' ? 'STR' : 'LTR'}) y el préstamo cuesta{' '}
        {formatPct(mortgageRate)}.{' '}
        {negativeLeverage
          ? 'Cada dólar financiado cuesta más de lo que rinde: sin apreciación fuerte, financiar achica el retorno y suma riesgo.'
          : 'Cada dólar financiado rinde más de lo que cuesta, así que el préstamo amplifica el retorno.'}
      </div>

      {/* Tabla */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-slate-500">
              <th className="py-1.5 pr-3 font-normal"> </th>
              {cols.map((c) => (
                <th key={c.key} className={`py-1.5 pr-3 font-medium ${c.isCash ? 'text-emerald-700' : 'text-slate-700'}`}>
                  {c.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-b border-slate-100" title={row.hint}>
                <td className={`py-1.5 pr-3 text-slate-500 ${row.emphasis ? 'font-medium text-slate-700' : ''}`}>{row.label}</td>
                {row.values.map((v, i) => (
                  <td key={cols[i].key} className={`py-1.5 pr-3 ${row.emphasis ? 'font-semibold' : ''} ${row.tone?.[i] ?? ''}`}>
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Desglose del cash para cerrar */}
      <div>
        <h5 className="text-sm font-medium mb-2">¿De dónde sale el cash para cerrar?</h5>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="py-1.5 pr-3 font-normal"> </th>
                {cols.map((c) => (
                  <th key={c.key} className={`py-1.5 pr-3 font-medium ${c.isCash ? 'text-emerald-700' : 'text-slate-700'}`}>
                    {c.title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {BREAKDOWN_LINES.map((line) => {
                const values = cols.map((c) => line.get(c.fin.cashToCloseBreakdown))
                if (values.every((v) => v === 0)) return null
                return (
                  <tr key={line.label} className="border-b border-slate-100">
                    <td className="py-1.5 pr-3 text-slate-500">{line.label}</td>
                    {values.map((v, i) => (
                      <td key={cols[i].key} className="py-1.5 pr-3">
                        {v === 0 ? '—' : formatUsd(v)}
                      </td>
                    ))}
                  </tr>
                )
              })}
              <tr className="font-semibold border-t border-slate-300">
                <td className="py-1.5 pr-3">Total para cerrar</td>
                {cols.map((c) => (
                  <td key={c.key} className="py-1.5 pr-3">
                    {formatUsd(c.fin.cashToClose)}
                  </td>
                ))}
              </tr>
              <tr className="text-slate-600">
                <td className="py-1.5 pr-3">Costos extra (todo menos el precio/down)</td>
                {cols.map((c) => (
                  <td key={c.key} className="py-1.5 pr-3">
                    {formatUsd(c.fin.cashToCloseBreakdown.extraCosts)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-400 mt-2">
          Cash: sin appraisal, sin reservas exigidas por el lender y con closing costs de {formatPct(assumptions.financing.cashClosingCostsPct)} en
          lugar de {formatPct(assumptions.financing.closingCostsPct)} (no hay puntos, doc stamps ni intangible tax del préstamo). Impuestos, seguro, HOA y
          mantenimiento de la LLC son los mismos. Todos son supuestos editables en "Supuestos financieros". Un comprador extranjero que paga cash a
          través de una LLC suele tener además pedidos de identificación de los dueños reales (beneficial owners) por parte del title company: es un
          trámite, no un costo modelado.
        </p>
      </div>
    </div>
  )
}

const BREAKDOWN_LINES: { label: string; get: (b: CashToCloseBreakdown) => number }[] = [
  { label: 'Precio / down payment', get: (b) => b.downPayment },
  { label: 'Closing costs (% del precio)', get: (b) => b.closingCosts },
  { label: 'Title', get: (b) => b.title },
  { label: 'Appraisal (lo exige el lender)', get: (b) => b.appraisal },
  { label: 'Legales', get: (b) => b.legal },
  { label: 'Armado de la LLC', get: (b) => b.llcSetup },
  { label: 'Reservas exigidas por el lender', get: (b) => b.lenderReserves },
  { label: 'Amoblado (solo STR)', get: (b) => b.furnishing },
  { label: 'Assessment pendiente', get: (b) => b.pendingAssessment },
]

