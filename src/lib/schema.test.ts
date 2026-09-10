import { describe, expect, it } from 'vitest'
import {
  emptyPropertyData,
  normalizeAddress,
  normalizeUrl,
  validatePropertyFieldByField,
} from './schema'

describe('emptyPropertyData', () => {
  it('todos los campos de datos arrancan en null', () => {
    const data = emptyPropertyData()
    expect(Object.values(data).every((v) => v === null)).toBe(true)
  })
})

describe('normalizeAddress', () => {
  it('ignora mayúsculas, acentos, puntuación y unit/apt', () => {
    const a = normalizeAddress('123 Ocean Dr, Apt 4B, Miami Beach')
    const b = normalizeAddress('123 ocean dr 4b miami beach')
    expect(a).toBe(b)
  })

  it('null/undefined/vacío devuelve null', () => {
    expect(normalizeAddress(null)).toBeNull()
    expect(normalizeAddress('   ')).toBeNull()
  })
})

describe('normalizeUrl', () => {
  it('ignora query/hash y trailing slash', () => {
    const a = normalizeUrl('https://www.zillow.com/homedetails/123/?ref=abc#section')
    const b = normalizeUrl('https://www.zillow.com/homedetails/123/')
    expect(a).toBe(b)
  })
})

describe('validatePropertyFieldByField', () => {
  it('acepta campos válidos y reporta solo los inválidos', () => {
    const { data, errors } = validatePropertyFieldByField({
      precio: 250_000,
      beds: 'dos' as unknown as number, // inválido a propósito
      direccion: '123 Ocean Dr',
    })
    expect(data.precio).toBe(250_000)
    expect(data.direccion).toBe('123 Ocean Dr')
    expect(data.beds).toBeNull()
    expect(errors).toHaveLength(1)
    expect(errors[0].field).toBe('beds')
  })

  it('string vacío se normaliza a null sin generar error', () => {
    const { data, errors } = validatePropertyFieldByField({ notas: '' })
    expect(data.notas).toBeNull()
    expect(errors).toHaveLength(0)
  })

  it('campos ausentes quedan en null', () => {
    const { data } = validatePropertyFieldByField({})
    expect(data.precio).toBeNull()
    expect(data.zona).toBeNull()
  })
})
