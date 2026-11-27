import { useMemo, useState } from 'react'
import type { GlobalAssumptions } from '../lib/assumptions'
import type { Property } from '../lib/schema'
import { computeLoanLevels } from '../lib/scenarios'
import { formatPct, formatUsd } from '../lib/format'

/**
 * Misma propiedad con distintos niveles de préstamo (down payment del mínimo del lender hasta
 * 100% cash): cuánto cash hay que poner, qué cash flow queda, si el lender lo aprueba (DSCR) y
 * cuál rinde más a valor presente al costo de oportunidad.
 */
export default function LoanLevels({
  property,
  assumptions,
  defaultScenario,
}: {
  property: Property
  assumptions: GlobalAssumptions
  defaultScenario: 'A' | 'B'
}) {
  const [scenario, setScenario] = useState<'A' | 'B'>(defaultScenario)
  const result = useMemo(() => computeLoanLevels(property, assumptions, scenario), [property, assumptions, scenario])
  const { rows, decisionYear, bestIndex } = result
  const years = assumptions.projection.years
  const best = bestIndex != null ? rows[bestIndex] : null
  const cashRow = rows.find((r) => r.isCash)
  const maxLoanRow = rows.find((r) => !r.isCash)

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="font-medium">¿Cuánto préstamo pedir?</h4>
          <p className="text-xs text-slate-500 mt-1">
            Misma propiedad con distintos down payments, desde el mínimo que suele aceptar el lender (
            {formatPct(assumptions.financing.lenderMinDownPaymentPct, 0)}) hasta 100% cash. Incluye closing costs y costos del lender
            (appraisal, reservas) cuando hay préstamo.
          </p>
        </div>
        <div className="inline-flex rounded-md border border-slate-300 overflow-hidden text-sm">
          {(['A', 'B'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setScenario(s)}
              className={`px-3 py-1 ${scenario === s ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}
            >
              {s === 'A' ? 'STR' : 'LTR'}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-md p-3 text-sm bg-slate-900 text-white">
        {best ? (
          <>
            <p className="font-semibold">
              {best.isCash
                ? 'Lo que más rinde es comprar 100% cash'
                : `Lo que más rinde es ${formatPct(best.downPaymentPct, 0)} de down payment (préstamo de ${formatUsd(best.loanAmt)})`}
            </p>
            <p className="text-xs text-slate-400 mt-1">
              Mayor valor presente a {decisionYear} años ({formatUsd(best.npvByYear[decisionYear])}) entre los niveles que el lender aprobaría y
              no dejan cash flow negativo. Cash para cerrar: {formatUsd(best.cashToClose)}.
              {cashRow && !best.isCash && (
                <> Frente a comprar cash, ganás {formatUsd(best.npvByYear[decisionYear] - cashRow.npvByYear[decisionYear])} de valor presente y
                  ponés {formatUsd(cashRow.cashToClose - best.cashToClose)} menos al cerrar.</>
              )}
              {cashRow && best.isCash && maxLoanRow && (
                <> Financiar al máximo ({formatPct(maxLoanRow.downPaymentPct, 0)} down) daría{' '}
                  {formatUsd(maxLoanRow.npvByYear[decisionYear] - cashRow.npvByYear[decisionYear])} de valor presente respecto de cash.</>
              )}
            </p>
          </>
        ) : (
          <p className="font-semibold">Ningún nivel es viable: todos tienen DSCR bajo el mínimo o cash flow negativo, incluso cash.</p>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-slate-500">
              <th className="py-1.5 pr-3 font-normal">Down payment</th>
              <th className="py-1.5 pr-3 font-normal">Préstamo</th>
              <th className="py-1.5 pr-3 font-normal">Cuota P&I</th>
              <th className="py-1.5 pr-3 font-normal" title="Down + closing + title + legales + LLC + appraisal + reservas + amoblado + assessment">Cash para cerrar</th>
              <th className="py-1.5 pr-3 font-normal" title="Todo lo que se paga además del down/precio">Costos extra</th>
              <th className="py-1.5 pr-3 font-normal">Cash flow/mes</th>
              <th className="py-1.5 pr-3 font-normal">Cash-on-cash</th>
              <th className="py-1.5 pr-3 font-normal" title="Renta bruta / PITIA, lo que mira el lender">DSCR</th>
              {years.map((y) => (
                <th key={y} className="py-1.5 pr-3 font-normal" title={`Valor presente al ${formatPct(assumptions.financing.opportunityCostPct)} vendiendo en el año ${y}`}>
                  VPN {y} a.
                </th>
              ))}
              <th className="py-1.5 pr-3 font-normal">IRR {decisionYear} a.</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const isBest = i === bestIndex
              const isCurrent = !r.isCash && Math.abs(r.downPaymentPct - assumptions.financing.downPaymentPct) < 1e-9
              return (
                <tr
                  key={r.downPaymentPct}
                  className={`border-b border-slate-100 ${isBest ? 'bg-emerald-50 font-medium' : ''} ${!r.feasible ? 'text-slate-400' : ''}`}
                  title={r.issues.join(' · ') || undefined}
                >
                  <td className="py-1.5 pr-3 whitespace-nowrap">
                    {r.isCash ? '100% cash' : formatPct(r.downPaymentPct, 0)}
                    {isBest && <span className="ml-1 text-emerald-700">★</span>}
                    {isCurrent && <span className="ml-1 text-[10px] text-slate-400">(actual)</span>}
                  </td>
                  <td className="py-1.5 pr-3">{r.isCash ? '—' : formatUsd(r.loanAmt)}</td>
                  <td className="py-1.5 pr-3">{r.isCash ? '—' : formatUsd(r.monthlyPI)}</td>
                  <td className="py-1.5 pr-3">{formatUsd(r.cashToClose)}</td>
                  <td className="py-1.5 pr-3">{formatUsd(r.extraCosts)}</td>
                  <td className={`py-1.5 pr-3 ${r.cashFlowMonthly < 0 ? 'text-red-600' : ''}`}>{formatUsd(r.cashFlowMonthly)}</td>
                  <td className="py-1.5 pr-3">{formatPct(r.cashOnCash)}</td>
                  <td className={`py-1.5 pr-3 ${!r.isCash && r.dscr < assumptions.financing.dscrMinThreshold ? 'text-red-600' : ''}`}>
                    {r.isCash ? 'n/a' : r.dscr.toFixed(2)}
                  </td>
                  {years.map((y) => (
                    <td key={y} className="py-1.5 pr-3">{formatUsd(r.npvByYear[y])}</td>
                  ))}
                  <td className="py-1.5 pr-3">{formatPct(r.irrByYear[decisionYear])}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-400">
        Filas grises: el lender no lo aprobaría (DSCR menor a {assumptions.financing.dscrMinThreshold.toFixed(2)}) o deja cash flow negativo; pasá el
        mouse para ver el motivo. Con tasa, apreciación y costo de oportunidad fijos, el valor presente cambia casi en línea recta con el monto
        prestado, así que el mejor nivel suele ser un extremo (el máximo préstamo viable o cash). Lo que decide de qué lado cae es si la tasa del
        préstamo ({formatPct(assumptions.financing.interestRatePct)}) es mayor o menor que lo que rinde la propiedad más la apreciación, comparado
        con tu costo de oportunidad ({formatPct(assumptions.financing.opportunityCostPct)}). La diferencia entre el primer escalón con préstamo y
        cash incluye los costos fijos del lender (appraisal, puntos y cargos dentro del closing %).
      </p>
    </div>
  )
}
