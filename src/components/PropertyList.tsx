import { useMemo, useRef, useState } from 'react'
import { useAppState } from '../state/AppState'
import { getEffectiveAssumptions } from '../lib/assumptions'
import { computeFullAnalysis, type FullPropertyAnalysis } from '../lib/scenarios'
import type { Property } from '../lib/schema'
import { formatNumber, formatPct, formatUsd } from '../lib/format'
import { downloadTextFile, propertiesToCsv, propertiesToJson } from '../lib/exportData'
import { buildBackup, backupToJson, parseBackup } from '../lib/backup'

type SortKey =
  | 'precio'
  | 'hoa_mensual'
  | 'pricePerSqft'
  | 'rentToPrice'
  | 'zona'
  | 'cashOnCash'
  | 'dscr'
  | 'cashFlow'
  | 'gap'

type SemaforoLight = 'green' | 'yellow' | 'red'

interface Row {
  property: Property
  analysis: FullPropertyAnalysis
  pricePerSqft: number | null
  rentToPriceRatio: number | null
  winnerCashFlow: number
  winnerCashFlowMonthly: number
  winnerCoC: number
  winnerDscr: number
  /** $/mes de NOI adicional necesario para llegar al DSCR mínimo. <=0 significa que ya lo cumple. */
  gapMonthly: number
  light: SemaforoLight
  cfLight: SemaforoLight
}

/** Verde si cf >= greenThreshold; rojo si cf < yellowThreshold; amarillo en el medio. Todo editable en la UI. */
function cashFlowSemaforo(monthlyCashFlow: number, greenThreshold: number, yellowThreshold: number): SemaforoLight {
  if (monthlyCashFlow >= greenThreshold) return 'green'
  if (monthlyCashFlow >= yellowThreshold) return 'yellow'
  return 'red'
}

const SEMAFORO_DOT: Record<SemaforoLight, string> = {
  green: 'bg-emerald-500',
  yellow: 'bg-amber-500',
  red: 'bg-red-500',
}

const SEMAFORO_LABEL: Record<SemaforoLight, string> = {
  green: 'Verde',
  yellow: 'Amarillo',
  red: 'Rojo',
}

const ALL_LIGHTS: SemaforoLight[] = ['green', 'yellow', 'red']

export default function PropertyList({
  onOpenDetail,
  onOpenCompare,
  onAddNew,
}: {
  onOpenDetail: (id: string) => void
  onOpenCompare: (ids: string[]) => void
  onAddNew: () => void
}) {
  const { properties, globalAssumptions, getOverride, deleteProperty, overrides, fieldMeta, restoreBackup, upsertProperty } =
    useAppState()
  const backupFileInputRef = useRef<HTMLInputElement>(null)

  const [sortKey, setSortKey] = useState<SortKey>('cashFlow')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const [priceMin, setPriceMin] = useState('')
  const [priceMax, setPriceMax] = useState('')
  const [bedsMin, setBedsMin] = useState('')
  const [bathsMax, setBathsMax] = useState('')
  const [zonaFilter, setZonaFilter] = useState('')
  const [requirePileta, setRequirePileta] = useState(false)
  const [requireGym, setRequireGym] = useState(false)
  const [requireCochera, setRequireCochera] = useState(false)
  const [rentToPriceMinPct, setRentToPriceMinPct] = useState('')
  const [semaforoFilter, setSemaforoFilter] = useState<Set<SemaforoLight>>(new Set(ALL_LIGHTS))
  const [cfGreenThreshold, setCfGreenThreshold] = useState(0)
  const [cfYellowThreshold, setCfYellowThreshold] = useState(-700)
  const [cfSemaforoFilter, setCfSemaforoFilter] = useState<Set<SemaforoLight>>(new Set(ALL_LIGHTS))
  const [hoverPreview, setHoverPreview] = useState<{ src: string; x: number; y: number } | null>(null)
  const [onlyInteresante, setOnlyInteresante] = useState(false)

  const dscrThreshold = globalAssumptions.financing.dscrMinThreshold

  const rows: Row[] = useMemo(() => {
    return properties.map((property) => {
      const effective = getEffectiveAssumptions(globalAssumptions, getOverride(property.id))
      const analysis = computeFullAnalysis(property, effective)
      const pricePerSqft = property.precio && property.sqft ? property.precio / property.sqft : null
      const winner = analysis.recommendedStrategy

      const winnerCashFlow =
        winner === 'STR' ? analysis.comparison.cashFlowAPure : winner === 'LTR' ? analysis.comparison.cashFlowB : Math.max(analysis.comparison.cashFlowAPure, analysis.comparison.cashFlowB)
      const winnerCoC = winner === 'STR' ? analysis.cashOnCashA : winner === 'LTR' ? analysis.cashOnCashB : Math.max(analysis.cashOnCashA, analysis.cashOnCashB)
      const winnerDscrRaw = winner === 'STR' ? analysis.dscrA : winner === 'LTR' ? analysis.dscrB : Math.max(analysis.dscrA, analysis.dscrB)
      const winnerDscr = Number.isFinite(winnerDscrRaw) ? winnerDscrRaw : 99
      // DSCR = renta bruta / PITIA (lo que mira el lender): resolvemos qué escenario ganó
      // y usamos SU renta y SU PITIA juntos, no un máximo independiente de cada uno.
      const winnerScenario: 'A' | 'B' = winner === 'STR' ? 'A' : winner === 'LTR' ? 'B' : analysis.dscrA >= analysis.dscrB ? 'A' : 'B'
      const winnerGrossAnnualRent = winnerScenario === 'A' ? analysis.resultA.rentRevenue : analysis.resultB.grossAnnualRent
      const winnerPitia = winnerScenario === 'A' ? analysis.pitiaA : analysis.pitiaB
      const rentToPriceRatio = property.precio ? winnerGrossAnnualRent / property.precio : null

      // Brecha de DSCR (no de cash flow): cuánta renta bruta mensual adicional haría
      // falta para que el lender apruebe, manteniendo el PITIA actual. Ojo: como el DSCR
      // ahora no descuenta vacancy/management/mantenimiento, cumplirlo NO garantiza cash
      // flow positivo — son dos gates independientes (por eso el semáforo chequea ambos).
      const requiredAnnualGrossRent = dscrThreshold * winnerPitia
      const gapMonthly = (requiredAnnualGrossRent - winnerGrossAnnualRent) / 12

      const cashOk = winnerCashFlow > 0
      const dscrOk = winnerDscr >= dscrThreshold
      const light: SemaforoLight = cashOk && dscrOk ? 'green' : cashOk || dscrOk ? 'yellow' : 'red'

      const winnerCashFlowMonthly = winnerCashFlow / 12
      const cfLight = cashFlowSemaforo(winnerCashFlowMonthly, cfGreenThreshold, cfYellowThreshold)

      return {
        property,
        analysis,
        pricePerSqft,
        rentToPriceRatio,
        winnerCashFlow,
        winnerCashFlowMonthly,
        winnerCoC,
        winnerDscr,
        gapMonthly,
        light,
        cfLight,
      }
    })
  }, [properties, globalAssumptions, getOverride, dscrThreshold, cfGreenThreshold, cfYellowThreshold])

  const zonas = useMemo(() => {
    const set = new Set<string>()
    for (const p of properties) if (p.zona) set.add(p.zona)
    return Array.from(set).sort()
  }, [properties])

  const filtered = rows.filter((row) => {
    const p = row.property
    if (priceMin && (p.precio ?? -Infinity) < Number(priceMin)) return false
    if (priceMax && (p.precio ?? Infinity) > Number(priceMax)) return false
    if (bedsMin && (p.beds ?? -Infinity) < Number(bedsMin)) return false
    if (bathsMax && (p.baths ?? Infinity) > Number(bathsMax)) return false
    if (zonaFilter && p.zona !== zonaFilter) return false
    if (requirePileta && p.pileta !== true) return false
    if (requireGym && p.gym !== true) return false
    if (requireCochera && p.cochera !== true) return false
    if (rentToPriceMinPct && (row.rentToPriceRatio ?? -Infinity) < Number(rentToPriceMinPct) / 100) return false
    if (!semaforoFilter.has(row.light)) return false
    if (!cfSemaforoFilter.has(row.cfLight)) return false
    if (onlyInteresante && !row.property.interesante) return false
    return true
  })

  const sorted = [...filtered].sort((a, b) => {
    let cmp = 0
    switch (sortKey) {
      case 'precio':
        cmp = (a.property.precio ?? 0) - (b.property.precio ?? 0)
        break
      case 'hoa_mensual':
        cmp = (a.property.hoa_mensual ?? 0) - (b.property.hoa_mensual ?? 0)
        break
      case 'pricePerSqft':
        cmp = (a.pricePerSqft ?? 0) - (b.pricePerSqft ?? 0)
        break
      case 'rentToPrice':
        cmp = (a.rentToPriceRatio ?? 0) - (b.rentToPriceRatio ?? 0)
        break
      case 'zona':
        cmp = (a.property.zona ?? '').localeCompare(b.property.zona ?? '')
        break
      case 'cashOnCash':
        cmp = a.winnerCoC - b.winnerCoC
        break
      case 'dscr':
        cmp = a.winnerDscr - b.winnerDscr
        break
      case 'cashFlow':
        cmp = a.winnerCashFlow - b.winnerCashFlow
        break
      case 'gap':
        // Orden ascendente "natural" = de más cerca de verde a más lejos.
        cmp = b.gapMonthly - a.gapMonthly
        break
    }
    return sortDir === 'asc' ? cmp : -cmp
  })

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir('desc')
    }
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else if (next.size < 4) next.add(id)
      return next
    })
  }

  function toggleSemaforoFilter(light: SemaforoLight) {
    setSemaforoFilter((prev) => {
      const next = new Set(prev)
      if (next.has(light)) next.delete(light)
      else next.add(light)
      return next
    })
  }

  function toggleCfSemaforoFilter(light: SemaforoLight) {
    setCfSemaforoFilter((prev) => {
      const next = new Set(prev)
      if (next.has(light)) next.delete(light)
      else next.add(light)
      return next
    })
  }

  function toggleInteresante(property: Property) {
    upsertProperty({ ...property, interesante: !property.interesante, updatedAt: new Date().toISOString() })
  }

  function handleExportBackup() {
    const backup = buildBackup(properties, globalAssumptions, overrides, fieldMeta)
    const date = new Date().toISOString().slice(0, 10)
    downloadTextFile(`backup-analizador-miami-${date}.json`, backupToJson(backup), 'application/json')
  }

  function handleRestoreFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const { backup, skippedProperties } = parseBackup(String(reader.result))
        const skippedNote = skippedProperties > 0 ? ` (${skippedProperties} fila(s) inválida(s) se van a ignorar)` : ''
        const confirmed = confirm(
          `Vas a restaurar ${backup.properties.length} propiedad(es) junto con todos los supuestos y overrides${skippedNote}. Esto REEMPLAZA los datos actuales de la app. ¿Continuar?`,
        )
        if (confirmed) restoreBackup(backup)
      } catch (err) {
        alert(err instanceof Error ? err.message : 'No se pudo leer el archivo de backup.')
      }
    }
    reader.readAsText(file)
  }

  const headerBtn = (key: SortKey, label: string) => (
    <button onClick={() => toggleSort(key)} className="flex items-center gap-1 hover:text-slate-900">
      {label} {sortKey === key && (sortDir === 'asc' ? '↑' : '↓')}
    </button>
  )

  if (properties.length === 0) {
    return (
      <div className="text-center py-24">
        <p className="text-slate-500 mb-4">Todavía no cargaste ninguna propiedad.</p>
        <div className="flex items-center justify-center gap-3">
          <button onClick={onAddNew} className="rounded-md bg-slate-900 text-white text-sm font-medium px-4 py-2">
            Agregar la primera propiedad
          </button>
          <button
            onClick={() => backupFileInputRef.current?.click()}
            className="rounded-md border border-slate-300 text-sm px-4 py-2 hover:bg-slate-100"
          >
            Restaurar backup
          </button>
        </div>
        <input
          ref={backupFileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={handleRestoreFile}
        />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 bg-white border border-slate-200 rounded-lg p-3">
        <div>
          <label className="block text-xs text-slate-500 mb-1">Precio min</label>
          <input value={priceMin} onChange={(e) => setPriceMin(e.target.value)} type="number" className="w-28 rounded-md border border-slate-300 px-2 py-1 text-sm" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Precio max</label>
          <input value={priceMax} onChange={(e) => setPriceMax(e.target.value)} type="number" className="w-28 rounded-md border border-slate-300 px-2 py-1 text-sm" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Dormitorios min</label>
          <input value={bedsMin} onChange={(e) => setBedsMin(e.target.value)} type="number" className="w-24 rounded-md border border-slate-300 px-2 py-1 text-sm" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Baños max</label>
          <input value={bathsMax} onChange={(e) => setBathsMax(e.target.value)} type="number" className="w-24 rounded-md border border-slate-300 px-2 py-1 text-sm" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Zona</label>
          <select value={zonaFilter} onChange={(e) => setZonaFilter(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-sm">
            <option value="">Todas</option>
            {zonas.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Renta/Precio mín</label>
          <div className="relative">
            <input
              value={rentToPriceMinPct}
              onChange={(e) => setRentToPriceMinPct(e.target.value)}
              type="number"
              placeholder="ej. 7"
              className="w-24 rounded-md border border-slate-300 px-2 py-1 pr-6 text-sm"
            />
            <span className="absolute right-2 top-1 text-xs text-slate-400">%</span>
          </div>
        </div>
        <label className="flex items-center gap-1.5 text-sm text-slate-600">
          <input type="checkbox" checked={requirePileta} onChange={(e) => setRequirePileta(e.target.checked)} /> Pileta
        </label>
        <label className="flex items-center gap-1.5 text-sm text-slate-600">
          <input type="checkbox" checked={requireGym} onChange={(e) => setRequireGym(e.target.checked)} /> Gimnasio
        </label>
        <label className="flex items-center gap-1.5 text-sm text-slate-600">
          <input type="checkbox" checked={requireCochera} onChange={(e) => setRequireCochera(e.target.checked)} /> Cochera
        </label>
        <label className="flex items-center gap-1.5 text-sm text-slate-600">
          <input type="checkbox" checked={onlyInteresante} onChange={(e) => setOnlyInteresante(e.target.checked)} /> ★ Solo interesantes
        </label>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Semáforo (DSCR)</label>
          <div className="flex gap-1">
            {ALL_LIGHTS.map((light) => {
              const active = semaforoFilter.has(light)
              return (
                <button
                  key={light}
                  onClick={() => toggleSemaforoFilter(light)}
                  title={SEMAFORO_LABEL[light]}
                  className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs ${
                    active ? 'border-slate-400 bg-slate-100' : 'border-slate-200 text-slate-300'
                  }`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full ${SEMAFORO_DOT[light]} ${active ? '' : 'opacity-30'}`} />
                  {SEMAFORO_LABEL[light]}
                </button>
              )
            })}
          </div>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Semáforo (cash flow $/mes)</label>
          <div className="flex items-center gap-1 mb-1">
            <span className="text-xs text-slate-400">Verde ≥</span>
            <input
              type="number"
              value={cfGreenThreshold}
              onChange={(e) => setCfGreenThreshold(Number(e.target.value))}
              className="w-20 rounded-md border border-slate-300 px-1.5 py-1 text-xs"
            />
            <span className="text-xs text-slate-400">Rojo &lt;</span>
            <input
              type="number"
              value={cfYellowThreshold}
              onChange={(e) => setCfYellowThreshold(Number(e.target.value))}
              className="w-20 rounded-md border border-slate-300 px-1.5 py-1 text-xs"
            />
          </div>
          <div className="flex gap-1">
            {ALL_LIGHTS.map((light) => {
              const active = cfSemaforoFilter.has(light)
              return (
                <button
                  key={light}
                  onClick={() => toggleCfSemaforoFilter(light)}
                  title={SEMAFORO_LABEL[light]}
                  className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs ${
                    active ? 'border-slate-400 bg-slate-100' : 'border-slate-200 text-slate-300'
                  }`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full ${SEMAFORO_DOT[light]} ${active ? '' : 'opacity-30'}`} />
                  {SEMAFORO_LABEL[light]}
                </button>
              )
            })}
          </div>
        </div>
        <div className="flex-1" />
        <button
          onClick={() => downloadTextFile('propiedades.csv', propertiesToCsv(properties), 'text/csv')}
          className="rounded-md border border-slate-300 text-sm px-3 py-1.5 hover:bg-slate-100"
        >
          Exportar CSV
        </button>
        <button
          onClick={() => downloadTextFile('propiedades.json', propertiesToJson(properties), 'application/json')}
          className="rounded-md border border-slate-300 text-sm px-3 py-1.5 hover:bg-slate-100"
        >
          Exportar JSON
        </button>
        <button
          onClick={handleExportBackup}
          title="Propiedades + supuestos globales + overrides por propiedad, todo en un solo archivo"
          className="rounded-md border border-slate-300 text-sm px-3 py-1.5 hover:bg-slate-100"
        >
          Backup completo
        </button>
        <button
          onClick={() => backupFileInputRef.current?.click()}
          title="Restaura un backup completo (reemplaza los datos actuales)"
          className="rounded-md border border-slate-300 text-sm px-3 py-1.5 hover:bg-slate-100"
        >
          Restaurar backup
        </button>
        <input
          ref={backupFileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={handleRestoreFile}
        />
        <button onClick={onAddNew} className="rounded-md bg-slate-900 text-white text-sm font-medium px-3 py-1.5">
          + Agregar propiedad
        </button>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">
          {sorted.length} de {rows.length} propiedad(es)
        </p>
        <button
          disabled={selected.size < 1}
          onClick={() => onOpenCompare(Array.from(selected))}
          className="rounded-md bg-slate-800 text-white text-sm px-3 py-1.5 disabled:opacity-30"
        >
          Comparar seleccionadas ({selected.size}/4)
        </button>
      </div>

      <div className="overflow-x-auto bg-white border border-slate-200 rounded-lg">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-slate-500 border-b border-slate-200">
              <th className="py-2 pl-3 pr-2 w-8"></th>
              <th className="py-2 px-2 w-8" title="Marcar como interesante">★</th>
              <th className="py-2 px-2">Dirección / {headerBtn('zona', 'Zona')}</th>
              <th className="py-2 px-2">{headerBtn('precio', 'Precio')}</th>
              <th className="py-2 px-2">{headerBtn('hoa_mensual', 'HOA')}</th>
              <th className="py-2 px-2">{headerBtn('pricePerSqft', '$/sqft')}</th>
              <th className="py-2 px-2">{headerBtn('rentToPrice', 'Renta/Precio')}</th>
              <th className="py-2 px-2">Bed/Bath</th>
              <th className="py-2 px-2">Estrategia recomendada</th>
              <th className="py-2 px-2">{headerBtn('cashFlow', 'Cash flow/año')}</th>
              <th className="py-2 px-2">{headerBtn('cashOnCash', 'CoC')}</th>
              <th className="py-2 px-2">{headerBtn('dscr', 'DSCR (ganador)')}</th>
              <th className="py-2 px-2 text-slate-400" title="DSCR de Escenario A (STR), gane o no">
                DSCR A
              </th>
              <th className="py-2 px-2 text-slate-400" title="DSCR de Escenario B (LTR), gane o no">
                DSCR B
              </th>
              <th className="py-2 px-2">{headerBtn('gap', 'Brecha DSCR')}</th>
              <th className="py-2 px-2">Semáforo (DSCR)</th>
              <th className="py-2 px-2">CF mensual</th>
              <th className="py-2 px-2">Semáforo (CF)</th>
              <th className="py-2 px-2"></th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <tr key={row.property.id} className="border-b border-slate-100 hover:bg-slate-50">
                <td className="py-2 pl-3 pr-2">
                  <input type="checkbox" checked={selected.has(row.property.id)} onChange={() => toggleSelect(row.property.id)} />
                </td>
                <td className="py-2 px-2">
                  <input
                    type="checkbox"
                    checked={row.property.interesante === true}
                    onChange={() => toggleInteresante(row.property)}
                    title="Me interesa"
                  />
                </td>
                <td className="py-2 px-2 max-w-[220px]">
                  <button
                    className="text-left hover:underline"
                    onClick={() => onOpenDetail(row.property.id)}
                    onMouseEnter={(e) => {
                      const src = row.property.fotos?.[0]
                      if (src) setHoverPreview({ src, x: e.clientX, y: e.clientY })
                    }}
                    onMouseMove={(e) => {
                      setHoverPreview((prev) => (prev ? { ...prev, x: e.clientX, y: e.clientY } : prev))
                    }}
                    onMouseLeave={() => setHoverPreview(null)}
                  >
                    <span className="font-medium block truncate">{row.property.direccion ?? '(sin dirección)'}</span>
                    <span className="text-xs text-slate-400">{row.property.zona ?? '—'}</span>
                  </button>
                </td>
                <td className="py-2 px-2 whitespace-nowrap">{formatUsd(row.property.precio)}</td>
                <td className="py-2 px-2 whitespace-nowrap">{formatUsd(row.property.hoa_mensual)}</td>
                <td className="py-2 px-2 whitespace-nowrap">{row.pricePerSqft ? formatUsd(row.pricePerSqft, true) : '—'}</td>
                <td className="py-2 px-2 whitespace-nowrap">{row.rentToPriceRatio != null ? formatPct(row.rentToPriceRatio) : '—'}</td>
                <td className="py-2 px-2 whitespace-nowrap">
                  {formatNumber(row.property.beds)}/{formatNumber(row.property.baths)}
                </td>
                <td className="py-2 px-2">
                  {!row.analysis.resultA.viable ? (
                    <span className="text-xs font-medium text-red-600">LTR (STR inviable)</span>
                  ) : (
                    <span className="text-xs font-medium">
                      {row.analysis.recommendedStrategy === 'empate' ? 'Empate' : row.analysis.recommendedStrategy}
                    </span>
                  )}
                </td>
                <td className="py-2 px-2 whitespace-nowrap">{formatUsd(row.winnerCashFlow)}</td>
                <td className="py-2 px-2 whitespace-nowrap">{formatPct(row.winnerCoC)}</td>
                <td className="py-2 px-2 whitespace-nowrap">{row.winnerDscr >= 99 ? '∞' : row.winnerDscr.toFixed(2)}</td>
                <td className="py-2 px-2 whitespace-nowrap text-slate-400">
                  {Number.isFinite(row.analysis.dscrA) ? row.analysis.dscrA.toFixed(2) : '∞'}
                </td>
                <td className="py-2 px-2 whitespace-nowrap text-slate-400">
                  {Number.isFinite(row.analysis.dscrB) ? row.analysis.dscrB.toFixed(2) : '∞'}
                </td>
                <td className="py-2 px-2 whitespace-nowrap">
                  {row.gapMonthly <= 0 ? (
                    <span className="text-emerald-600 font-medium">✓ cumple</span>
                  ) : (
                    <span className="text-slate-600">+{formatUsd(row.gapMonthly)}/mes renta</span>
                  )}
                </td>
                <td className="py-2 px-2">
                  <span className={`inline-block w-3 h-3 rounded-full ${SEMAFORO_DOT[row.light]}`} title={row.light} />
                </td>
                <td className="py-2 px-2 whitespace-nowrap">{formatUsd(row.winnerCashFlowMonthly)}</td>
                <td className="py-2 px-2">
                  <span className={`inline-block w-3 h-3 rounded-full ${SEMAFORO_DOT[row.cfLight]}`} title={row.cfLight} />
                </td>
                <td className="py-2 px-2 text-right pr-3">
                  <button
                    onClick={() => {
                      if (confirm('¿Eliminar esta propiedad?')) deleteProperty(row.property.id)
                    }}
                    className="text-xs text-slate-400 hover:text-red-600"
                  >
                    Eliminar
                  </button>
                </td>
              </tr>
            ))}
            {sorted.length === 0 && (
              <tr>
                <td colSpan={18} className="py-8 text-center text-slate-400">
                  Ninguna propiedad cumple los filtros actuales.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {hoverPreview && (
        <img
          src={hoverPreview.src}
          alt=""
          className="fixed z-50 w-48 h-36 object-cover rounded-md border border-slate-300 shadow-xl pointer-events-none bg-white"
          style={{
            left: Math.min(hoverPreview.x + 16, window.innerWidth - 192 - 8),
            top: Math.min(hoverPreview.y + 16, window.innerHeight - 144 - 8),
          }}
        />
      )}
    </div>
  )
}
