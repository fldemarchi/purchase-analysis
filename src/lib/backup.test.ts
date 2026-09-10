import { describe, expect, it } from 'vitest'
import { defaultGlobalAssumptions } from './assumptions'
import { buildBackup, backupToJson, parseBackup } from './backup'
import { newPropertyId, type Property } from './schema'

function makeProperty(overrides: Partial<Property> = {}): Property {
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
    notas: null,
    fotos: null,
    interesante: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

describe('buildBackup / parseBackup round-trip', () => {
  it('preserva propiedades, supuestos editados, overrides y fieldMeta', () => {
    const property = makeProperty({ interesante: true })
    const assumptions = { ...defaultGlobalAssumptions(), financing: { ...defaultGlobalAssumptions().financing, downPaymentPct: 0.42 } }
    const overrides = { [property.id]: { financing: { interestRatePct: 0.06 } } }
    const fieldMeta = { [property.id]: { precio: 'user' as const } }

    const backup = buildBackup([property], assumptions, overrides, fieldMeta)
    const json = backupToJson(backup)
    const { backup: restored, skippedProperties } = parseBackup(json)

    expect(skippedProperties).toBe(0)
    expect(restored.properties).toHaveLength(1)
    expect(restored.properties[0].direccion).toBe(property.direccion)
    expect(restored.properties[0].interesante).toBe(true)
    expect(restored.globalAssumptions.financing.downPaymentPct).toBeCloseTo(0.42, 6)
    expect(restored.overrides[property.id]?.financing?.interestRatePct).toBeCloseTo(0.06, 6)
    expect(restored.fieldMeta[property.id]?.precio).toBe('user')
  })

  it('descarta filas de propiedad inválidas sin tirar todo el backup', () => {
    const good = makeProperty()
    const backup = buildBackup([good], defaultGlobalAssumptions(), {}, {})
    const raw = JSON.parse(backupToJson(backup))
    raw.properties.push({ id: 'x', direccion: 'sin los demás campos requeridos' })

    const { backup: restored, skippedProperties } = parseBackup(JSON.stringify(raw))
    expect(skippedProperties).toBe(1)
    expect(restored.properties).toHaveLength(1)
    expect(restored.properties[0].id).toBe(good.id)
  })

  it('completa supuestos faltantes con los defaults si el backup es de un esquema viejo', () => {
    const raw = { properties: [], globalAssumptions: { financing: { downPaymentPct: 0.5 } }, overrides: {}, fieldMeta: {} }
    const { backup } = parseBackup(JSON.stringify(raw))
    expect(backup.globalAssumptions.financing.downPaymentPct).toBeCloseTo(0.5, 6)
    // Campos no presentes en el backup viejo se completan con el default actual.
    expect(backup.globalAssumptions.financing.loanTermYears).toBe(defaultGlobalAssumptions().financing.loanTermYears)
  })

  it('rechaza JSON inválido con un mensaje claro', () => {
    expect(() => parseBackup('esto no es json')).toThrow(/JSON válido/)
  })

  it('rechaza un archivo que no es un objeto', () => {
    expect(() => parseBackup('[1,2,3]')).toThrow(/formato de backup/)
  })
})
