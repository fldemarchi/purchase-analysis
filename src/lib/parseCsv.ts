import Papa from 'papaparse'
import { ARRAY_FIELDS, BOOLEAN_FIELDS, NUMERIC_FIELDS, PROPERTY_DATA_FIELDS, type PropertyDataField } from './schema'

/** Alias conocidos por campo (Zillow / Redfin / Realtor.com / genéricos, inglés y español). */
const FIELD_ALIASES: Record<PropertyDataField, string[]> = {
  url: ['url', 'link', 'listing url', 'zillow url', 'enlace'],
  direccion: ['address', 'direccion', 'street address', 'property address', 'full address'],
  zip: ['zip', 'zipcode', 'zip code', 'postal code', 'codigo postal'],
  zona: ['neighborhood', 'zona', 'area', 'submarket', 'city'],
  precio: ['price', 'list price', 'precio', 'asking price', 'listing price'],
  beds: ['beds', 'bedrooms', 'bed', 'dormitorios', 'habitaciones', 'br'],
  baths: ['baths', 'bathrooms', 'bath', 'banos', 'ba'],
  sqft: ['sqft', 'sq ft', 'square feet', 'living area', 'superficie', 'area sqft'],
  año: ['year built', 'yr built', 'ano', 'built', 'construction year'],
  tipo: ['type', 'property type', 'tipo', 'home type'],
  piso: ['floor', 'piso', 'level', 'unit floor'],
  hoa_mensual: ['hoa', 'hoa fee', 'hoa/month', 'monthly hoa', 'expensas', 'hoa dues'],
  impuestos_anuales: ['tax', 'annual tax', 'property tax', 'taxes', 'impuestos', 'yearly tax'],
  zestimate: ['zestimate'],
  rent_zestimate: ['rent zestimate', 'rent estimate', 'rentzestimate'],
  dias_publicado: ['days on market', 'dom', 'dias publicado', 'time on market'],
  pileta: ['pool', 'pileta', 'piscina'],
  gym: ['gym', 'fitness', 'gimnasio', 'fitness center'],
  cochera: ['garage', 'parking', 'cochera', 'parking spaces'],
  min_dias_alquiler: ['min rental days', 'minimum lease', 'min days rental', 'min lease term'],
  str_permitido: ['str allowed', 'short term rental', 'airbnb allowed', 'str status'],
  adr_estimado: ['adr', 'average daily rate', 'adr estimado'],
  ocupacion_estimada: ['occupancy', 'ocupacion', 'occupancy rate'],
  renta_ltr_mercado: ['rent', 'market rent', 'monthly rent', 'ltr rent', 'rent price'],
  seguro_estimado: ['insurance', 'seguro', 'insurance estimate'],
  flood_zone: ['flood zone', 'zona inundacion', 'fema flood zone'],
  assessment_pendiente: ['assessment', 'special assessment', 'pending assessment'],
  reservas_hoa_estado: ['reserve status', 'hoa reserves', 'reservas hoa', 'reserve fund status'],
  notas: ['notes', 'notas', 'comments', 'remarks'],
  fotos: ['photos', 'fotos', 'images', 'imagenes', 'image urls', 'photo urls'],
  interesante: ['interesante', 'interested', 'favorite', 'favorito', 'shortlist', 'me interesa'],
}

function normalizeHeader(header: string): string {
  return header
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_\-.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export interface CsvParseResult {
  headers: string[]
  rows: Record<string, string>[]
}

export function parseCsvText(text: string): CsvParseResult {
  const result = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  })
  return { headers: result.meta.fields ?? [], rows: result.data }
}

/** Mapeo header original -> campo del esquema (o null si no matchea nada). */
export type ColumnMapping = Record<string, PropertyDataField | null>

export function suggestColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {}
  const normalizedAliasIndex: { field: PropertyDataField; alias: string }[] = []
  for (const field of PROPERTY_DATA_FIELDS) {
    for (const alias of FIELD_ALIASES[field]) {
      normalizedAliasIndex.push({ field, alias: normalizeHeader(alias) })
    }
    normalizedAliasIndex.push({ field, alias: normalizeHeader(field) })
  }

  for (const header of headers) {
    const normalized = normalizeHeader(header)
    const exact = normalizedAliasIndex.find((a) => a.alias === normalized)
    if (exact) {
      mapping[header] = exact.field
      continue
    }
    const partial = normalizedAliasIndex.find(
      (a) => normalized.includes(a.alias) || a.alias.includes(normalized),
    )
    mapping[header] = partial ? partial.field : null
  }
  return mapping
}

function coerceNumber(raw: string): number | null {
  const cleaned = raw.replace(/[$,%\s]/g, '').replace(/,/g, '')
  if (cleaned.length === 0) return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

const TRUTHY = new Set(['true', 'yes', 'y', 'si', 'sí', '1', 'x'])
const FALSY = new Set(['false', 'no', 'n', '0'])

function coerceBoolean(raw: string): boolean | null {
  const cleaned = raw.trim().toLowerCase()
  if (cleaned.length === 0) return null
  if (TRUTHY.has(cleaned)) return true
  if (FALSY.has(cleaned)) return false
  return null
}

/** Convierte las filas crudas de CSV (strings) a objetos con los tipos del esquema, según el mapeo. */
export function applyColumnMapping(
  rows: Record<string, string>[],
  mapping: ColumnMapping,
): Record<PropertyDataField, unknown>[] {
  return rows.map((row) => {
    const out: Partial<Record<PropertyDataField, unknown>> = {}
    for (const [header, field] of Object.entries(mapping)) {
      if (!field) continue
      const raw = row[header]
      if (raw === undefined || raw.trim() === '') {
        out[field] = null
        continue
      }
      if (NUMERIC_FIELDS.includes(field)) {
        out[field] = coerceNumber(raw)
      } else if (BOOLEAN_FIELDS.includes(field)) {
        out[field] = coerceBoolean(raw)
      } else if (ARRAY_FIELDS.includes(field)) {
        out[field] = raw
          .split('|')
          .map((v) => v.trim())
          .filter((v) => v.length > 0)
      } else {
        out[field] = raw.trim()
      }
    }
    return out as Record<PropertyDataField, unknown>
  })
}
