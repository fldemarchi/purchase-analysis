import type { FieldConfig } from '../lib/fieldMeta'
import type { FieldProvenance } from '../lib/schema'

interface Props {
  config: FieldConfig
  value: unknown
  provenance: FieldProvenance
  error?: string
  onChange: (value: unknown) => void
}

const PROVENANCE_CLASSES: Record<FieldProvenance, string> = {
  missing: 'border-red-300 bg-red-50 focus:border-red-500',
  inferred: 'border-amber-300 bg-amber-50 focus:border-amber-500',
  user: 'border-emerald-300 bg-emerald-50 focus:border-emerald-500',
  source: 'border-slate-300 bg-white focus:border-slate-500',
}

const PROVENANCE_LABEL: Record<FieldProvenance, string> = {
  missing: 'Falta',
  inferred: 'Inferido',
  user: 'Editado',
  source: 'Fuente',
}

const PROVENANCE_DOT: Record<FieldProvenance, string> = {
  missing: 'bg-red-500',
  inferred: 'bg-amber-500',
  user: 'bg-emerald-500',
  source: 'bg-slate-300',
}

export default function PropertyFieldInput({ config, value, provenance, error, onChange }: Props) {
  const inputClasses = `w-full rounded-md border px-2.5 py-1.5 text-sm outline-none transition-colors ${PROVENANCE_CLASSES[provenance]}`

  const handleTextChange = (raw: string) => onChange(raw.length === 0 ? null : raw)
  const handleNumberChange = (raw: string) => onChange(raw.length === 0 ? null : Number(raw))
  const handlePercentChange = (raw: string) => onChange(raw.length === 0 ? null : Number(raw) / 100)

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <label className="text-xs font-medium text-slate-600">{config.label}</label>
        <span className="flex items-center gap-1 text-[10px] text-slate-400">
          <span className={`w-1.5 h-1.5 rounded-full ${PROVENANCE_DOT[provenance]}`} />
          {PROVENANCE_LABEL[provenance]}
        </span>
      </div>

      {(config.kind === 'text' || config.kind === 'url') && (
        <input
          type="text"
          className={inputClasses}
          value={(value as string) ?? ''}
          onChange={(e) => handleTextChange(e.target.value)}
        />
      )}

      {config.kind === 'textarea' && (
        <textarea
          className={inputClasses}
          rows={2}
          value={(value as string) ?? ''}
          onChange={(e) => handleTextChange(e.target.value)}
        />
      )}

      {config.kind === 'number' && (
        <input
          type="number"
          className={inputClasses}
          value={value === null || value === undefined ? '' : (value as number)}
          onChange={(e) => handleNumberChange(e.target.value)}
        />
      )}

      {config.kind === 'percent' && (
        <div className="relative">
          <input
            type="number"
            className={inputClasses}
            value={value === null || value === undefined ? '' : Math.round((value as number) * 1000) / 10}
            onChange={(e) => handlePercentChange(e.target.value)}
          />
          <span className="absolute right-2.5 top-1.5 text-xs text-slate-400">%</span>
        </div>
      )}

      {config.kind === 'boolean' && (
        <select
          className={inputClasses}
          value={value === null || value === undefined ? '' : String(value)}
          onChange={(e) => onChange(e.target.value === '' ? null : e.target.value === 'true')}
        >
          <option value="">Desconocido</option>
          <option value="true">Sí</option>
          <option value="false">No</option>
        </select>
      )}

      {config.kind === 'enum' && (
        <select
          className={inputClasses}
          value={(value as string) ?? ''}
          onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
        >
          <option value="">Desconocido</option>
          {config.enumOptions?.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      )}

      {config.hint && <p className="mt-0.5 text-[11px] text-slate-400">{config.hint}</p>}
      {error && <p className="mt-0.5 text-[11px] text-red-600">{error}</p>}
    </div>
  )
}
