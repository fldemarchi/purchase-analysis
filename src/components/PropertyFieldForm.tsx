import { FIELD_CONFIG, FIELD_GROUPS } from '../lib/fieldMeta'
import type { FieldValidationError } from '../lib/schema'
import type { PropertyDataField, PropertyFieldMeta } from '../lib/schema'
import PropertyFieldInput from './PropertyFieldInput'

interface Props {
  data: Record<PropertyDataField, unknown>
  meta: PropertyFieldMeta
  errors?: FieldValidationError[]
  onChange: (field: PropertyDataField, value: unknown) => void
}

export default function PropertyFieldForm({ data, meta, errors = [], onChange }: Props) {
  const errorByField = new Map(errors.map((e) => [e.field, e.message]))

  return (
    <div className="space-y-5">
      {FIELD_GROUPS.map((group) => {
        const fields = FIELD_CONFIG.filter((f) => f.group === group)
        return (
          <div key={group}>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">{group}</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {fields.map((cfg) => (
                <PropertyFieldInput
                  key={cfg.field}
                  config={cfg}
                  value={data[cfg.field]}
                  provenance={meta[cfg.field] ?? (data[cfg.field] === null ? 'missing' : 'source')}
                  error={errorByField.get(cfg.field)}
                  onChange={(value) => onChange(cfg.field, value)}
                />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
