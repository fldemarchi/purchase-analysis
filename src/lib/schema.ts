import { z } from 'zod'

/**
 * Esquema de propiedad. Versionado: si se agregan/quitan campos, subir SCHEMA_VERSION
 * y regenerar /schema/property.json con `npm run schema:export`.
 */
export const SCHEMA_VERSION = '1.2.0'

export const StrEstadoLegal = ['permitido', 'restringido', 'prohibido', 'desconocido'] as const
export const ReservasHoaEstado = ['saludable', 'insuficiente', 'desconocido'] as const

const nullableNumber = z.number().finite().nullable()
// Sin .transform(): los transforms no son representables en JSON Schema. La normalización
// de "" -> null se hace explícitamente antes de validar (ver validatePropertyFieldByField).
const nullableNonEmptyString = z.string().trim().min(1).nullable()
const nullableBoolean = z.boolean().nullable()

/**
 * Campo por campo, en el orden pedido. Todos nullable salvo `id` (generado por la app).
 * NUNCA se completan con valores inventados: lo que falta es `null`.
 */
export const PropertySchema = z.object({
  id: z.string(),
  url: nullableNonEmptyString,
  direccion: nullableNonEmptyString,
  zip: nullableNonEmptyString,
  zona: nullableNonEmptyString,
  precio: nullableNumber,
  beds: nullableNumber,
  baths: nullableNumber,
  sqft: nullableNumber,
  año: nullableNumber,
  tipo: nullableNonEmptyString,
  piso: nullableNumber,
  hoa_mensual: nullableNumber,
  impuestos_anuales: nullableNumber,
  zestimate: nullableNumber,
  rent_zestimate: nullableNumber,
  dias_publicado: nullableNumber,
  pileta: nullableBoolean,
  gym: nullableBoolean,
  cochera: nullableBoolean,
  min_dias_alquiler: nullableNumber,
  str_permitido: z.enum(StrEstadoLegal).nullable(),
  adr_estimado: nullableNumber,
  ocupacion_estimada: nullableNumber,
  renta_ltr_mercado: nullableNumber,
  seguro_estimado: nullableNumber,
  flood_zone: nullableNonEmptyString,
  assessment_pendiente: nullableNumber,
  reservas_hoa_estado: z.enum(ReservasHoaEstado).nullable(),
  notas: nullableNonEmptyString,
  /** URLs de fotos, o data URIs de archivos subidos y comprimidos localmente. */
  fotos: z.array(z.string()).nullable(),
  /** Marca personal de seguimiento ("me interesa"), no viene del listing. */
  interesante: nullableBoolean,
  // Metadata interna, no viene del listing: cuándo se creó/actualizó.
  createdAt: z.string(),
  updatedAt: z.string(),
})

export type Property = z.infer<typeof PropertySchema>

/** Los campos "de datos" del esquema (sin id/timestamps), en el orden canónico de columnas. */
export const PROPERTY_DATA_FIELDS = [
  'url',
  'direccion',
  'zip',
  'zona',
  'precio',
  'beds',
  'baths',
  'sqft',
  'año',
  'tipo',
  'piso',
  'hoa_mensual',
  'impuestos_anuales',
  'zestimate',
  'rent_zestimate',
  'dias_publicado',
  'pileta',
  'gym',
  'cochera',
  'min_dias_alquiler',
  'str_permitido',
  'adr_estimado',
  'ocupacion_estimada',
  'renta_ltr_mercado',
  'seguro_estimado',
  'flood_zone',
  'assessment_pendiente',
  'reservas_hoa_estado',
  'notas',
  'fotos',
  'interesante',
] as const satisfies readonly (keyof Property)[]

export type PropertyDataField = (typeof PROPERTY_DATA_FIELDS)[number]

export const NUMERIC_FIELDS: readonly PropertyDataField[] = [
  'precio',
  'beds',
  'baths',
  'sqft',
  'año',
  'piso',
  'hoa_mensual',
  'impuestos_anuales',
  'zestimate',
  'rent_zestimate',
  'dias_publicado',
  'min_dias_alquiler',
  'adr_estimado',
  'ocupacion_estimada',
  'renta_ltr_mercado',
  'seguro_estimado',
  'assessment_pendiente',
]

export const BOOLEAN_FIELDS: readonly PropertyDataField[] = ['pileta', 'gym', 'cochera', 'interesante']

/** Campos que son array de strings (ej. URLs de fotos). En CSV se serializan pipe-separated. */
export const ARRAY_FIELDS: readonly PropertyDataField[] = ['fotos']

export const ENUM_FIELDS: Record<string, readonly string[]> = {
  str_permitido: StrEstadoLegal,
  reservas_hoa_estado: ReservasHoaEstado,
}

/**
 * Origen de cada valor de campo: de dónde vino, para el resaltado visual
 * (rojo = falta, amarillo = inferido, azul = default del sistema, verde = editado a mano).
 */
export type FieldProvenance = 'source' | 'inferred' | 'user' | 'missing'

export type PropertyFieldMeta = Partial<Record<PropertyDataField, FieldProvenance>>

/** Crea un registro de propiedad "vacío" con todos los campos de datos en null. */
export function emptyPropertyData(): Record<PropertyDataField, Property[PropertyDataField]> {
  const record = {} as Record<PropertyDataField, Property[PropertyDataField]>
  for (const field of PROPERTY_DATA_FIELDS) {
    ;(record as any)[field] = null
  }
  return record
}

export function newPropertyId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `p_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

/** Normaliza una dirección para deduplicar: minúsculas, sin acentos, sin puntuación, espacios colapsados. */
export function normalizeAddress(address: string | null | undefined): string | null {
  if (!address) return null
  const normalized = address
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[.,#°ºª]/g, ' ')
    .replace(/\bapt\b|\bapartment\b|\bunit\b|\bste\b|\bsuite\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return normalized.length === 0 ? null : normalized
}

export function normalizeUrl(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const u = new URL(url.trim())
    u.hash = ''
    u.search = ''
    let normalized = `${u.origin}${u.pathname}`.toLowerCase()
    if (normalized.endsWith('/')) normalized = normalized.slice(0, -1)
    return normalized
  } catch {
    return url.trim().toLowerCase()
  }
}

// ---------------------------------------------------------------------------
// Zod schema para el import "pegado" (objeto o array, sin id/timestamps obligatorios)
// ---------------------------------------------------------------------------

/** Esquema laxo para lo que el usuario pega como JSON: id/timestamps opcionales, todo lo demás igual. */
export const PropertyInputSchema = PropertySchema.partial({
  id: true,
  createdAt: true,
  updatedAt: true,
}).partial() // TODOS los campos opcionales al pegar: lo que falte se completa con null en el mapeo.

export type PropertyInput = z.infer<typeof PropertyInputSchema>

export const PropertyInputArraySchema = z.union([PropertyInputSchema, z.array(PropertyInputSchema)])

/** Resultado de validar un campo individual, para mostrar errores campo por campo. */
export interface FieldValidationError {
  field: string
  message: string
  rawValue: unknown
}

/**
 * Valida un objeto "crudo" campo por campo contra el schema individual de cada field,
 * en vez de fallar el objeto entero por un campo malo. Devuelve el objeto saneado
 * (con nulls donde no valida) + la lista de errores para mostrar en el formulario.
 */
export function validatePropertyFieldByField(raw: Record<string, unknown>): {
  data: Record<PropertyDataField, unknown>
  errors: FieldValidationError[]
} {
  const shape = PropertySchema.shape
  const data = emptyPropertyData() as Record<PropertyDataField, unknown>
  const errors: FieldValidationError[] = []

  for (const field of PROPERTY_DATA_FIELDS) {
    if (!(field in raw) || raw[field] === undefined) continue
    let value = raw[field]
    if (typeof value === 'string' && value.trim().length === 0) value = null
    if (Array.isArray(value) && value.length === 0) value = null
    const fieldSchema = shape[field]
    const result = fieldSchema.safeParse(value)
    if (result.success) {
      data[field] = result.data
    } else {
      errors.push({
        field,
        message: result.error.issues[0]?.message ?? 'Valor inválido',
        rawValue: raw[field],
      })
      data[field] = null
    }
  }
  return { data, errors }
}
