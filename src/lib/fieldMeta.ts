import { ReservasHoaEstado, StrEstadoLegal, type PropertyDataField } from './schema'

export type FieldKind = 'text' | 'textarea' | 'number' | 'percent' | 'boolean' | 'enum' | 'url'

export interface FieldConfig {
  field: PropertyDataField
  label: string
  kind: FieldKind
  group: string
  enumOptions?: readonly string[]
  hint?: string
}

export const FIELD_GROUPS = ['Identificación', 'Tamaño y precio', 'Financiero', 'Amenities', 'STR', 'Notas'] as const

export const FIELD_CONFIG: FieldConfig[] = [
  { field: 'url', label: 'URL del listing', kind: 'url', group: 'Identificación' },
  { field: 'direccion', label: 'Dirección', kind: 'text', group: 'Identificación' },
  { field: 'zip', label: 'ZIP', kind: 'text', group: 'Identificación' },
  { field: 'zona', label: 'Zona', kind: 'text', group: 'Identificación', hint: 'Miami Beach, Aventura, etc.' },
  { field: 'tipo', label: 'Tipo', kind: 'text', group: 'Identificación', hint: 'Condo, Apartamento, Townhouse...' },
  { field: 'flood_zone', label: 'Flood zone (FEMA)', kind: 'text', group: 'Identificación' },

  { field: 'precio', label: 'Precio', kind: 'number', group: 'Tamaño y precio' },
  { field: 'beds', label: 'Dormitorios', kind: 'number', group: 'Tamaño y precio' },
  { field: 'baths', label: 'Baños', kind: 'number', group: 'Tamaño y precio' },
  { field: 'sqft', label: 'Sqft', kind: 'number', group: 'Tamaño y precio' },
  { field: 'año', label: 'Año construcción', kind: 'number', group: 'Tamaño y precio' },
  { field: 'piso', label: 'Piso', kind: 'number', group: 'Tamaño y precio' },
  { field: 'dias_publicado', label: 'Días publicado', kind: 'number', group: 'Tamaño y precio' },

  { field: 'hoa_mensual', label: 'HOA mensual', kind: 'number', group: 'Financiero' },
  { field: 'impuestos_anuales', label: 'Impuestos anuales (listing)', kind: 'number', group: 'Financiero' },
  { field: 'zestimate', label: 'Zestimate', kind: 'number', group: 'Financiero' },
  { field: 'rent_zestimate', label: 'Rent Zestimate', kind: 'number', group: 'Financiero' },
  { field: 'seguro_estimado', label: 'Seguro estimado (anual)', kind: 'number', group: 'Financiero' },
  { field: 'assessment_pendiente', label: 'Special assessment pendiente', kind: 'number', group: 'Financiero' },
  {
    field: 'reservas_hoa_estado',
    label: 'Estado de reservas HOA',
    kind: 'enum',
    group: 'Financiero',
    enumOptions: ReservasHoaEstado,
  },

  { field: 'pileta', label: 'Pileta', kind: 'boolean', group: 'Amenities' },
  { field: 'gym', label: 'Gimnasio', kind: 'boolean', group: 'Amenities' },
  { field: 'cochera', label: 'Cochera', kind: 'boolean', group: 'Amenities' },

  { field: 'min_dias_alquiler', label: 'Mínimo días de alquiler (reglamento)', kind: 'number', group: 'STR' },
  {
    field: 'str_permitido',
    label: 'Estado legal STR',
    kind: 'enum',
    group: 'STR',
    enumOptions: StrEstadoLegal,
    hint: 'No asumas que el STR es legal si no está confirmado.',
  },
  { field: 'adr_estimado', label: 'ADR estimado', kind: 'number', group: 'STR' },
  { field: 'ocupacion_estimada', label: 'Ocupación estimada (listing, referencia)', kind: 'percent', group: 'STR' },
  { field: 'renta_ltr_mercado', label: 'Renta LTR de mercado (mensual)', kind: 'number', group: 'STR' },

  { field: 'notas', label: 'Notas', kind: 'textarea', group: 'Notas' },
]

export function fieldConfigFor(field: PropertyDataField): FieldConfig {
  const cfg = FIELD_CONFIG.find((f) => f.field === field)
  if (!cfg) throw new Error(`Sin config para el campo ${field}`)
  return cfg
}
