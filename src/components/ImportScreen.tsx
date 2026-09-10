import { useRef, useState } from 'react'
import { useAppState } from '../state/AppState'
import { detectInputFormat, type InputFormat } from '../lib/detectFormat'
import {
  applyColumnMapping,
  parseCsvText,
  suggestColumnMapping,
  type ColumnMapping,
  type CsvParseResult,
} from '../lib/parseCsv'
import { parseListingText } from '../lib/parseText'
import { findDuplicate } from '../lib/dedupe'
import {
  emptyPropertyData,
  newPropertyId,
  PROPERTY_DATA_FIELDS,
  validatePropertyFieldByField,
  type FieldValidationError,
  type Property,
  type PropertyDataField,
  type PropertyFieldMeta,
  type PropertyInput,
} from '../lib/schema'
import PropertyFieldForm from './PropertyFieldForm'
import { fieldConfigFor } from '../lib/fieldMeta'

type Stage = 'input' | 'csv-mapping' | 'review'

interface Draft {
  key: string
  data: Record<PropertyDataField, unknown>
  meta: PropertyFieldMeta
  errors: FieldValidationError[]
  duplicateId: string | null
  action: 'create' | 'update'
}

function buildDraftFromFieldByField(
  raw: Record<string, unknown>,
  provenanceForPresent: 'source' | 'inferred',
): { data: Record<PropertyDataField, unknown>; meta: PropertyFieldMeta; errors: FieldValidationError[] } {
  const { data, errors } = validatePropertyFieldByField(raw)
  const meta: PropertyFieldMeta = {}
  for (const field of PROPERTY_DATA_FIELDS) {
    meta[field] = data[field] === null ? 'missing' : provenanceForPresent
  }
  return { data, errors, meta }
}

export default function ImportScreen({ onDone }: { onDone: () => void }) {
  const { properties, upsertProperty, anthropicKey, setAnthropicKey } = useAppState()

  const [stage, setStage] = useState<Stage>('input')
  const [rawInput, setRawInput] = useState('')
  const [detected, setDetected] = useState<InputFormat | null>(null)
  const [busy, setBusy] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [savedCount, setSavedCount] = useState(0)

  const [csvData, setCsvData] = useState<CsvParseResult | null>(null)
  const [csvMapping, setCsvMapping] = useState<ColumnMapping>({})

  const [drafts, setDrafts] = useState<Draft[]>([])
  const [keyInput, setKeyInput] = useState(anthropicKey)
  const fileInputRef = useRef<HTMLInputElement>(null)

  function resetToInput() {
    setStage('input')
    setRawInput('')
    setDetected(null)
    setErrorMessage(null)
    setCsvData(null)
    setCsvMapping({})
  }

  function draftsFromRawList(rawList: Record<string, unknown>[], provenance: 'source' | 'inferred') {
    const newDrafts: Draft[] = rawList.map((raw, i) => {
      const { data, errors, meta } = buildDraftFromFieldByField(raw, provenance)
      const dup = findDuplicate({ url: data.url as string | null, direccion: data.direccion as string | null }, properties)
      return {
        key: `${Date.now()}_${i}`,
        data,
        meta,
        errors,
        duplicateId: dup?.property.id ?? null,
        action: dup ? 'update' : 'create',
      }
    })
    setDrafts((prev) => [...prev, ...newDrafts])
    setStage('review')
  }

  async function handleParseClick() {
    setErrorMessage(null)
    const format = detectInputFormat(rawInput)
    setDetected(format)

    if (format === 'csv') {
      const parsed = parseCsvText(rawInput)
      if (parsed.rows.length === 0) {
        setErrorMessage('No se pudieron detectar filas en el CSV pegado.')
        return
      }
      setCsvData(parsed)
      setCsvMapping(suggestColumnMapping(parsed.headers))
      setStage('csv-mapping')
      return
    }

    if (format === 'json') {
      try {
        const parsed = JSON.parse(rawInput.trim()) as PropertyInput | PropertyInput[]
        const list = Array.isArray(parsed) ? parsed : [parsed]
        draftsFromRawList(list as Record<string, unknown>[], 'source')
      } catch {
        setErrorMessage('El JSON pegado no es válido.')
      }
      return
    }

    // texto libre -> Anthropic API
    if (!anthropicKey) {
      setErrorMessage('Necesitás cargar tu Anthropic API key para parsear texto libre (abajo).')
      return
    }
    setBusy(true)
    try {
      const result = await parseListingText(rawInput, anthropicKey)
      draftsFromRawList([result.data as Record<string, unknown>], 'inferred')
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Error parseando el texto con la API de Anthropic.')
    } finally {
      setBusy(false)
    }
  }

  function handleFileUpload(file: File) {
    const reader = new FileReader()
    reader.onload = () => {
      const text = String(reader.result ?? '')
      const parsed = parseCsvText(text)
      if (parsed.rows.length === 0) {
        setErrorMessage('El archivo CSV no tiene filas.')
        return
      }
      setCsvData(parsed)
      setCsvMapping(suggestColumnMapping(parsed.headers))
      setDetected('csv')
      setStage('csv-mapping')
    }
    reader.readAsText(file)
  }

  function handleCsvContinue() {
    if (!csvData) return
    const mappedRows = applyColumnMapping(csvData.rows, csvMapping)
    draftsFromRawList(mappedRows as unknown as Record<string, unknown>[], 'source')
  }

  function updateDraftField(key: string, field: PropertyDataField, value: unknown) {
    setDrafts((prev) =>
      prev.map((d) =>
        d.key === key
          ? {
              ...d,
              data: { ...d.data, [field]: value },
              meta: { ...d.meta, [field]: 'user' },
              errors: d.errors.filter((e) => e.field !== field),
            }
          : d,
      ),
    )
  }

  function removeDraft(key: string) {
    setDrafts((prev) => prev.filter((d) => d.key !== key))
  }

  function setDraftAction(key: string, action: 'create' | 'update') {
    setDrafts((prev) => prev.map((d) => (d.key === key ? { ...d, action } : d)))
  }

  function saveAllDrafts() {
    const now = new Date().toISOString()
    for (const draft of drafts) {
      const base = emptyPropertyData()
      const merged = { ...base, ...draft.data }
      const existing =
        draft.action === 'update' && draft.duplicateId
          ? properties.find((p) => p.id === draft.duplicateId)
          : undefined
      const dataFields = merged as unknown as Omit<Property, 'id' | 'createdAt' | 'updatedAt'>
      const property: Property = {
        ...dataFields,
        id: existing?.id ?? newPropertyId(),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }
      upsertProperty(property)
    }
    setSavedCount(drafts.length)
    setDrafts([])
    resetToInput()
    onDone()
  }

  function addAnother() {
    resetToInput()
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h2 className="text-xl font-semibold">Agregar propiedad</h2>
        <p className="text-sm text-slate-500 mt-1">
          Pegá un CSV, un JSON (objeto o array) o texto copiado de un listing (Zillow, Redfin, Realtor.com). La app
          detecta el formato automáticamente. También podés arrastrar un archivo .csv.
        </p>
      </div>

      {savedCount > 0 && stage === 'input' && drafts.length === 0 && (
        <div className="rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-3 py-2">
          Se guardaron {savedCount} propiedad(es).
        </div>
      )}

      {stage === 'input' && (
        <div className="space-y-4">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              const file = e.dataTransfer.files?.[0]
              if (file) handleFileUpload(file)
            }}
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-300 rounded-lg px-4 py-6 text-center text-sm text-slate-500 hover:border-slate-400 cursor-pointer bg-white"
          >
            Arrastrá un archivo .csv acá, o hacé click para elegirlo.
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) handleFileUpload(file)
              }}
            />
          </div>

          <div className="text-center text-xs text-slate-400">— o pegá el contenido abajo —</div>

          <textarea
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder="Pegá acá el CSV, el JSON, o el texto copiado del listing..."
            rows={10}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:border-slate-500 outline-none"
          />

          {detected && (
            <p className="text-xs text-slate-500">
              Formato detectado: <span className="font-semibold">{detected}</span>
            </p>
          )}

          {errorMessage && (
            <div className="rounded-md bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2">
              {errorMessage}
            </div>
          )}

          <div className="rounded-md bg-slate-100 border border-slate-200 px-3 py-2">
            <label className="text-xs font-medium text-slate-600">
              Anthropic API key (solo necesaria para pegar texto libre de un listing)
            </label>
            <div className="flex gap-2 mt-1">
              <input
                type="password"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="sk-ant-..."
                className="flex-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-sm outline-none focus:border-slate-500"
              />
              <button
                onClick={() => setAnthropicKey(keyInput)}
                className="rounded-md bg-slate-800 text-white text-sm px-3 py-1.5 hover:bg-slate-700"
              >
                Guardar
              </button>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              Se guarda solo en tu navegador (localStorage), nunca se envía a otro lado más que a la API de
              Anthropic para parsear el texto.
            </p>
          </div>

          <button
            onClick={handleParseClick}
            disabled={busy || rawInput.trim().length === 0}
            className="rounded-md bg-slate-900 text-white text-sm font-medium px-4 py-2 hover:bg-slate-700 disabled:opacity-40"
          >
            {busy ? 'Parseando con Claude...' : 'Detectar y parsear'}
          </button>
        </div>
      )}

      {stage === 'csv-mapping' && csvData && (
        <div className="space-y-4 bg-white border border-slate-200 rounded-lg p-4">
          <h3 className="font-medium">Mapeo de columnas</h3>
          <p className="text-sm text-slate-500">
            Revisá que cada columna del CSV esté mapeada al campo correcto. Las que no matcheen quedan en
            "(ignorar)".
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200">
                  <th className="py-1.5 pr-4">Columna CSV</th>
                  <th className="py-1.5 pr-4">Ejemplo</th>
                  <th className="py-1.5">Mapea a</th>
                </tr>
              </thead>
              <tbody>
                {csvData.headers.map((header) => (
                  <tr key={header} className="border-b border-slate-100">
                    <td className="py-1.5 pr-4 font-mono text-xs">{header}</td>
                    <td className="py-1.5 pr-4 text-slate-400 text-xs">{csvData.rows[0]?.[header] ?? ''}</td>
                    <td className="py-1.5">
                      <select
                        value={csvMapping[header] ?? ''}
                        onChange={(e) =>
                          setCsvMapping((prev) => ({
                            ...prev,
                            [header]: e.target.value === '' ? null : (e.target.value as PropertyDataField),
                          }))
                        }
                        className="rounded-md border border-slate-300 px-2 py-1 text-sm outline-none focus:border-slate-500"
                      >
                        <option value="">(ignorar)</option>
                        {PROPERTY_DATA_FIELDS.map((f) => (
                          <option key={f} value={f}>
                            {fieldConfigFor(f).label}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-400">{csvData.rows.length} fila(s) detectadas.</p>
          <div className="flex gap-2">
            <button
              onClick={handleCsvContinue}
              className="rounded-md bg-slate-900 text-white text-sm font-medium px-4 py-2 hover:bg-slate-700"
            >
              Continuar
            </button>
            <button onClick={resetToInput} className="rounded-md border border-slate-300 text-sm px-4 py-2">
              Cancelar
            </button>
          </div>
        </div>
      )}

      {stage === 'review' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-medium">
              Revisá antes de guardar ({drafts.length} propiedad{drafts.length === 1 ? '' : 'es'})
            </h3>
            <button onClick={addAnother} className="text-sm text-slate-600 underline">
              + Agregar otra
            </button>
          </div>

          {drafts.length === 0 && <p className="text-sm text-slate-400">No hay propiedades pendientes.</p>}

          {drafts.map((draft) => {
            const dup = draft.duplicateId ? properties.find((p) => p.id === draft.duplicateId) : undefined
            return (
              <div key={draft.key} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-medium">
                      {(draft.data.direccion as string) || (draft.data.url as string) || 'Propiedad sin dirección'}
                    </p>
                    {draft.errors.length > 0 && (
                      <p className="text-xs text-red-600">{draft.errors.length} campo(s) con error, revisados abajo.</p>
                    )}
                  </div>
                  <button onClick={() => removeDraft(draft.key)} className="text-xs text-red-500 hover:underline">
                    Quitar
                  </button>
                </div>

                {dup && (
                  <div className="rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-sm px-3 py-2 flex items-center justify-between">
                    <span>Ya existe una propiedad similar: "{dup.direccion ?? dup.url}".</span>
                    <div className="flex gap-3 text-xs">
                      <label className="flex items-center gap-1">
                        <input
                          type="radio"
                          checked={draft.action === 'update'}
                          onChange={() => setDraftAction(draft.key, 'update')}
                        />
                        Actualizar
                      </label>
                      <label className="flex items-center gap-1">
                        <input
                          type="radio"
                          checked={draft.action === 'create'}
                          onChange={() => setDraftAction(draft.key, 'create')}
                        />
                        Crear nueva
                      </label>
                    </div>
                  </div>
                )}

                <PropertyFieldForm
                  data={draft.data}
                  meta={draft.meta}
                  errors={draft.errors}
                  onChange={(field, value) => updateDraftField(draft.key, field, value)}
                />
              </div>
            )
          })}

          {drafts.length > 0 && (
            <div className="flex gap-2 sticky bottom-4">
              <button
                onClick={saveAllDrafts}
                className="rounded-md bg-emerald-600 text-white text-sm font-medium px-4 py-2 hover:bg-emerald-700 shadow-lg"
              >
                Guardar {drafts.length} propiedad{drafts.length === 1 ? '' : 'es'}
              </button>
              <button onClick={resetToInput} className="rounded-md border border-slate-300 bg-white text-sm px-4 py-2">
                Cancelar todo
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
