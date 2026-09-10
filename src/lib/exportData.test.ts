import { describe, expect, it } from 'vitest'
import { propertiesToCsv, propertiesToJson } from './exportData'
import { applyColumnMapping, parseCsvText, suggestColumnMapping } from './parseCsv'
import { PropertySchema, newPropertyId, type Property } from './schema'

function makeProperty(): Property {
  const now = new Date().toISOString()
  return {
    id: newPropertyId(),
    url: 'https://example.com/listing/1',
    direccion: '123 Ocean Dr, Miami Beach, FL',
    zip: '33139',
    zona: 'Miami Beach',
    precio: 300_000,
    beds: 2,
    baths: 2,
    sqft: 900,
    año: 1995,
    tipo: 'Condo',
    piso: 5,
    hoa_mensual: 800,
    impuestos_anuales: 6000,
    zestimate: 305_000,
    rent_zestimate: 2800,
    dias_publicado: 30,
    pileta: true,
    gym: true,
    cochera: false,
    min_dias_alquiler: 1,
    str_permitido: 'permitido',
    adr_estimado: 220,
    ocupacion_estimada: 0.65,
    renta_ltr_mercado: 2900,
    seguro_estimado: 3500,
    flood_zone: 'AE',
    assessment_pendiente: 0,
    reservas_hoa_estado: 'saludable',
    notas: 'Con "comillas", comas, y salto\nde línea',
    fotos: ['https://example.com/foto1.jpg', 'https://example.com/foto2.jpg'],
    interesante: true,
    createdAt: now,
    updatedAt: now,
  }
}

describe('propertiesToJson round-trip', () => {
  it('exporta y vuelve a validar con el schema', () => {
    const property = makeProperty()
    const json = propertiesToJson([property])
    const parsed = JSON.parse(json)
    expect(Array.isArray(parsed)).toBe(true)
    const result = PropertySchema.safeParse(parsed[0])
    expect(result.success).toBe(true)
    expect(parsed[0].direccion).toBe(property.direccion)
    expect(parsed[0].precio).toBe(property.precio)
  })
})

describe('propertiesToCsv round-trip', () => {
  it('exporta a CSV y se puede re-parsear preservando los valores', () => {
    const property = makeProperty()
    const csv = propertiesToCsv([property])
    const { rows } = parseCsvText(csv)
    expect(rows).toHaveLength(1)
    expect(rows[0].direccion).toBe(property.direccion)
    expect(rows[0].precio).toBe(String(property.precio))
    expect(rows[0].notas).toBe(property.notas)
    expect(rows[0].id).toBe(property.id)
  })

  it('nulls se exportan como campos vacíos, no como "null"', () => {
    const property = { ...makeProperty(), notas: null, zestimate: null }
    const csv = propertiesToCsv([property])
    const { rows } = parseCsvText(csv)
    expect(rows[0].notas).toBe('')
    expect(rows[0].zestimate).toBe('')
  })

  it('fotos (array) hace round-trip completo vía pipe-separated', () => {
    const property = makeProperty()
    const csv = propertiesToCsv([property])
    const { headers, rows } = parseCsvText(csv)
    expect(rows[0].fotos).toBe(property.fotos!.join('|'))

    const mapping = suggestColumnMapping(headers)
    expect(mapping.fotos).toBe('fotos')
    const mapped = applyColumnMapping(rows, mapping)
    expect(mapped[0].fotos).toEqual(property.fotos)
  })

  it('sin fotos, el campo CSV queda vacío y se re-parsea como null', () => {
    const property = { ...makeProperty(), fotos: null }
    const csv = propertiesToCsv([property])
    const { headers, rows } = parseCsvText(csv)
    expect(rows[0].fotos).toBe('')
    const mapping = suggestColumnMapping(headers)
    const mapped = applyColumnMapping(rows, mapping)
    expect(mapped[0].fotos).toBeNull()
  })
})
