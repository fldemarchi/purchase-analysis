import type { GlobalAssumptions } from '../lib/assumptions'

const MONTH_LABELS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

function NumberField({
  label,
  value,
  onChange,
  suffix,
  step = 1,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  suffix?: string
  step?: number
}) {
  return (
    <div>
      <label className="block text-xs text-slate-500 mb-1">{label}</label>
      <div className="relative">
        <input
          type="number"
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm outline-none focus:border-slate-500"
        />
        {suffix && <span className="absolute right-2.5 top-1.5 text-xs text-slate-400">{suffix}</span>}
      </div>
    </div>
  )
}

function PercentField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <NumberField
      label={label}
      value={Math.round(value * 1000) / 10}
      onChange={(v) => onChange(v / 100)}
      suffix="%"
      step={0.1}
    />
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4">
      <h4 className="font-medium mb-3">{title}</h4>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">{children}</div>
    </div>
  )
}

export default function AssumptionsForm({
  value,
  onChange,
}: {
  value: GlobalAssumptions
  onChange: (next: GlobalAssumptions) => void
}) {
  function patch(partial: Partial<GlobalAssumptions>) {
    onChange({ ...value, ...partial })
  }

  return (
    <div className="space-y-4">
      <Section title="Financiamiento (foreign national loan vía LLC)">
        <PercentField label="Down payment" value={value.financing.downPaymentPct} onChange={(v) => patch({ financing: { ...value.financing, downPaymentPct: v } })} />
        <PercentField label="Tasa de interés" value={value.financing.interestRatePct} onChange={(v) => patch({ financing: { ...value.financing, interestRatePct: v } })} />
        <NumberField label="Plazo (años)" value={value.financing.loanTermYears} onChange={(v) => patch({ financing: { ...value.financing, loanTermYears: v } })} />
        <div>
          <label className="block text-xs text-slate-500 mb-1">Tipo de tasa</label>
          <select
            className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
            value={value.financing.rateType}
            onChange={(e) => patch({ financing: { ...value.financing, rateType: e.target.value as 'fijo' | 'ARM' } })}
          >
            <option value="fijo">Fijo</option>
            <option value="ARM">ARM</option>
          </select>
        </div>
        <NumberField label="Puntos" value={value.financing.points} onChange={(v) => patch({ financing: { ...value.financing, points: v } })} />
        <PercentField label="Closing costs" value={value.financing.closingCostsPct} onChange={(v) => patch({ financing: { ...value.financing, closingCostsPct: v } })} />
        <NumberField label="Title" value={value.financing.titleEstimate} onChange={(v) => patch({ financing: { ...value.financing, titleEstimate: v } })} suffix="$" />
        <NumberField label="Appraisal" value={value.financing.appraisalEstimate} onChange={(v) => patch({ financing: { ...value.financing, appraisalEstimate: v } })} suffix="$" />
        <NumberField label="Legales" value={value.financing.legalEstimate} onChange={(v) => patch({ financing: { ...value.financing, legalEstimate: v } })} suffix="$" />
        <NumberField label="Armado LLC (una vez)" value={value.financing.llcSetupCost} onChange={(v) => patch({ financing: { ...value.financing, llcSetupCost: v } })} suffix="$" />
        <NumberField label="Mantenimiento LLC (anual)" value={value.financing.llcAnnualMaintenance} onChange={(v) => patch({ financing: { ...value.financing, llcAnnualMaintenance: v } })} suffix="$" />
        <NumberField label="Reservas exigidas" value={value.financing.lenderReservesMonths} onChange={(v) => patch({ financing: { ...value.financing, lenderReservesMonths: v } })} suffix="meses PITI" />
        <NumberField label="DSCR mínimo (alerta)" value={value.financing.dscrMinThreshold} onChange={(v) => patch({ financing: { ...value.financing, dscrMinThreshold: v } })} step={0.05} />
        <PercentField label="Closing costs (compra cash)" value={value.financing.cashClosingCostsPct} onChange={(v) => patch({ financing: { ...value.financing, cashClosingCostsPct: v } })} />
        <PercentField label="Costo de oportunidad del capital" value={value.financing.opportunityCostPct} onChange={(v) => patch({ financing: { ...value.financing, opportunityCostPct: v } })} />
        <PercentField label="Down payment mínimo del lender" value={value.financing.lenderMinDownPaymentPct} onChange={(v) => patch({ financing: { ...value.financing, lenderMinDownPaymentPct: v } })} />
      </Section>

      <Section title="Impuestos y seguros">
        <PercentField label="Property tax (sin homestead)" value={value.taxesInsurance.propertyTaxRatePct} onChange={(v) => patch({ taxesInsurance: { ...value.taxesInsurance, propertyTaxRatePct: v } })} />
        <PercentField label="Seguro HO-6 (% precio)" value={value.taxesInsurance.insuranceHo6PctOfPrice} onChange={(v) => patch({ taxesInsurance: { ...value.taxesInsurance, insuranceHo6PctOfPrice: v } })} />
        <PercentField label="Seguro wind (% precio)" value={value.taxesInsurance.insuranceWindPctOfPrice} onChange={(v) => patch({ taxesInsurance: { ...value.taxesInsurance, insuranceWindPctOfPrice: v } })} />
        <NumberField label="Seguro flood (default)" value={value.taxesInsurance.insuranceFloodAnnualDefault} onChange={(v) => patch({ taxesInsurance: { ...value.taxesInsurance, insuranceFloodAnnualDefault: v } })} suffix="$/año" />
      </Section>

      <Section title="Operativo general">
        <NumberField label="Servicios (internet/luz/agua)" value={value.operating.utilitiesMonthlyDefault} onChange={(v) => patch({ operating: { ...value.operating, utilitiesMonthlyDefault: v } })} suffix="$/mes" />
        <PercentField label="Mantenimiento (% ingreso bruto)" value={value.operating.maintenancePctOfGrossIncomeAnnual} onChange={(v) => patch({ operating: { ...value.operating, maintenancePctOfGrossIncomeAnnual: v } })} />
        <NumberField label="Reserva SIRS/assessments (default)" value={value.operating.sirsReserveAnnualDefault} onChange={(v) => patch({ operating: { ...value.operating, sirsReserveAnnualDefault: v } })} suffix="$/año" />
        <NumberField
          label="Multiplicador si reservas HOA saludables"
          value={value.operating.sirsReserveHealthyMultiplier}
          onChange={(v) => patch({ operating: { ...value.operating, sirsReserveHealthyMultiplier: v } })}
          suffix="×"
          step={0.1}
        />
        <NumberField
          label="Multiplicador si reservas HOA insuficientes"
          value={value.operating.sirsReserveInsufficientMultiplier}
          onChange={(v) => patch({ operating: { ...value.operating, sirsReserveInsufficientMultiplier: v } })}
          suffix="×"
          step={0.1}
        />
        <PercentField label="CapEx reposición amoblado" value={value.operating.capexFurnitureReplacementPctAnnual} onChange={(v) => patch({ operating: { ...value.operating, capexFurnitureReplacementPctAnnual: v } })} />
      </Section>

      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <h4 className="font-medium">Escenario A — Short-term rental</h4>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          <NumberField label="Estadía promedio" value={value.strA.avgStayNights} onChange={(v) => patch({ strA: { ...value.strA, avgStayNights: v } })} suffix="noches" />
          <NumberField label="Cleaning fee promedio" value={value.strA.cleaningFeeAvg} onChange={(v) => patch({ strA: { ...value.strA, cleaningFeeAvg: v } })} suffix="$" />
          <PercentField label="Fee plataforma" value={value.strA.platformFeePct} onChange={(v) => patch({ strA: { ...value.strA, platformFeePct: v } })} />
          <PercentField label="Management STR" value={value.strA.managementFeePct} onChange={(v) => patch({ strA: { ...value.strA, managementFeePct: v } })} />
          <NumberField label="Amoblado inicial" value={value.strA.furnitureInitialCost} onChange={(v) => patch({ strA: { ...value.strA, furnitureInitialCost: v } })} suffix="$" />
          <NumberField label="Licencia/permiso STR" value={value.strA.licenseCostAnnual} onChange={(v) => patch({ strA: { ...value.strA, licenseCostAnnual: v } })} suffix="$/año" />
          <PercentField label="Sales tax estatal" value={value.strA.stateSalesTaxPct} onChange={(v) => patch({ strA: { ...value.strA, stateSalesTaxPct: v } })} />
          <PercentField label="Surtax condado" value={value.strA.countySurtaxPct} onChange={(v) => patch({ strA: { ...value.strA, countySurtaxPct: v } })} />
          <PercentField label="Tourist development tax" value={value.strA.touristDevelopmentTaxPct} onChange={(v) => patch({ strA: { ...value.strA, touristDevelopmentTaxPct: v } })} />
          <NumberField label="Días de uso personal (total)" value={value.strA.personalUseDaysPerYear} onChange={(v) => patch({ strA: { ...value.strA, personalUseDaysPerYear: v } })} suffix="días/año" />
        </div>

        <div>
          <p className="text-xs text-slate-500 mb-1.5">Uso personal por mes (días)</p>
          <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
            {MONTH_LABELS.map((label, idx) => (
              <div key={label}>
                <label className="block text-[10px] text-slate-400 text-center">{label}</label>
                <input
                  type="number"
                  min={0}
                  value={value.strA.personalUseByMonth[idx] ?? 0}
                  onChange={(e) => {
                    const next = [...value.strA.personalUseByMonth]
                    next[idx] = Number(e.target.value)
                    patch({ strA: { ...value.strA, personalUseByMonth: next } })
                  }}
                  className="w-full rounded border border-slate-300 px-1 py-1 text-xs text-center"
                />
              </div>
            ))}
          </div>
        </div>

        <div>
          <p className="text-xs text-slate-500 mb-1.5">Estacionalidad: ocupación % y multiplicador de ADR por mes</p>
          <div className="overflow-x-auto">
            <table className="text-xs">
              <thead>
                <tr className="text-slate-400">
                  <th className="pr-2 text-left"> </th>
                  {MONTH_LABELS.map((l) => (
                    <th key={l} className="px-1 font-normal">
                      {l}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="pr-2 text-slate-500">Ocup. %</td>
                  {value.strA.seasonality.map((s, idx) => (
                    <td key={s.month} className="px-1 py-0.5">
                      <input
                        type="number"
                        value={Math.round(s.occupancyPct * 100)}
                        onChange={(e) => {
                          const next = [...value.strA.seasonality]
                          next[idx] = { ...next[idx], occupancyPct: Number(e.target.value) / 100 }
                          patch({ strA: { ...value.strA, seasonality: next } })
                        }}
                        className="w-12 rounded border border-slate-300 px-1 py-1 text-center"
                      />
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="pr-2 text-slate-500">Mult. ADR</td>
                  {value.strA.seasonality.map((s, idx) => (
                    <td key={s.month} className="px-1 py-0.5">
                      <input
                        type="number"
                        step={0.05}
                        value={s.adrMultiplier}
                        onChange={(e) => {
                          const next = [...value.strA.seasonality]
                          next[idx] = { ...next[idx], adrMultiplier: Number(e.target.value) }
                          patch({ strA: { ...value.strA, seasonality: next } })
                        }}
                        className="w-12 rounded border border-slate-300 px-1 py-1 text-center"
                      />
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <label className="block text-xs text-slate-500 mb-1">Valor imputado de la noche de vacaciones</label>
          <div className="flex gap-3 items-center">
            <select
              className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
              value={value.strA.imputedValuePerNightMode}
              onChange={(e) =>
                patch({ strA: { ...value.strA, imputedValuePerNightMode: e.target.value as 'seasonalAdr' | 'custom' } })
              }
            >
              <option value="seasonalAdr">ADR de temporada (default)</option>
              <option value="custom">Valor fijo custom</option>
            </select>
            {value.strA.imputedValuePerNightMode === 'custom' && (
              <input
                type="number"
                value={value.strA.imputedValuePerNightCustom ?? 0}
                onChange={(e) => patch({ strA: { ...value.strA, imputedValuePerNightCustom: Number(e.target.value) } })}
                className="w-28 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                placeholder="$/noche"
              />
            )}
          </div>
        </div>
      </div>

      <Section title="Escenario B — Long-term rental">
        <PercentField label="Aumento anual de renta" value={value.ltrB.annualRentIncreasePct} onChange={(v) => patch({ ltrB: { ...value.ltrB, annualRentIncreasePct: v } })} />
        <PercentField label="Vacancy" value={value.ltrB.vacancyPct} onChange={(v) => patch({ ltrB: { ...value.ltrB, vacancyPct: v } })} />
        <PercentField label="Management LTR" value={value.ltrB.managementFeePct} onChange={(v) => patch({ ltrB: { ...value.ltrB, managementFeePct: v } })} />
        <NumberField label="Costo rotación inquilino" value={value.ltrB.tenantTurnoverCostDefault} onChange={(v) => patch({ ltrB: { ...value.ltrB, tenantTurnoverCostDefault: v } })} suffix="$" />
      </Section>

      <Section title="Proyección / venta">
        <PercentField label="Apreciación anual" value={value.projection.appreciationPctAnnual} onChange={(v) => patch({ projection: { ...value.projection, appreciationPctAnnual: v } })} />
        <PercentField label="Crecimiento de renta anual" value={value.projection.rentGrowthPctAnnual} onChange={(v) => patch({ projection: { ...value.projection, rentGrowthPctAnnual: v } })} />
        <PercentField label="Costos de venta" value={value.projection.sellingCostsPct} onChange={(v) => patch({ projection: { ...value.projection, sellingCostsPct: v } })} />
        <PercentField label="Retención FIRPTA" value={value.projection.firptaWithholdingPct} onChange={(v) => patch({ projection: { ...value.projection, firptaWithholdingPct: v } })} />
        <PercentField label="Terreno (% del precio)" value={value.projection.landValuePctOfPrice} onChange={(v) => patch({ projection: { ...value.projection, landValuePctOfPrice: v } })} />
        <NumberField label="Período depreciación" value={value.projection.depreciationPeriodYears} onChange={(v) => patch({ projection: { ...value.projection, depreciationPeriodYears: v } })} suffix="años" step={0.5} />
      </Section>
    </div>
  )
}
