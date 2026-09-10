import { useAppState } from '../state/AppState'
import AssumptionsForm from './AssumptionsForm'

export default function AssumptionsPanel() {
  const { globalAssumptions, setGlobalAssumptions, resetGlobalAssumptions } = useAppState()

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold">Supuestos globales</h2>
          <p className="text-sm text-slate-500 mt-1">
            Todos estos valores son puntos de partida (<span className="font-medium">SUPUESTO – verificar</span>),
            no datos de mercado confirmados. Se pueden overridear por propiedad desde el Detalle.
          </p>
        </div>
        <button
          onClick={() => {
            if (confirm('¿Resetear todos los supuestos globales a los defaults de la app?')) resetGlobalAssumptions()
          }}
          className="rounded-md border border-slate-300 text-sm px-3 py-1.5 hover:bg-slate-100"
        >
          Reset a defaults
        </button>
      </div>

      <AssumptionsForm value={globalAssumptions} onChange={setGlobalAssumptions} />

      <div className="bg-white border border-slate-200 rounded-lg p-4 text-sm text-slate-500">
        <p className="font-medium text-slate-700 mb-1">Umbrales fijos por ley (informativos, no editables)</p>
        <ul className="list-disc list-inside space-y-0.5">
          <li>Uso personal &gt; {globalAssumptions.irs.personalUseThresholdDays} días/año cambia el tratamiento fiscal de las deducciones (IRS).</li>
          <li>
            Uso personal &gt; {formatPctLocal(globalAssumptions.irs.personalUseThresholdPctOfRentedDays)} de las noches
            alquiladas también lo cambia.
          </li>
          <li>Depreciación de edificios residenciales: 27.5 años (informativo, no asesoramiento fiscal).</li>
        </ul>
      </div>
    </div>
  )
}

function formatPctLocal(v: number): string {
  return `${Math.round(v * 100)}%`
}
