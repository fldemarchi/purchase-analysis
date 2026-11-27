import { defaultGlobalAssumptions, mergeAssumptions, type GlobalAssumptions, type PropertyOverrides } from './assumptions'
import type { Property, PropertyFieldMeta } from './schema'
import type { SavingsPlanInputs } from './savings'

const KEYS = {
  properties: 'miami-analyzer:properties:v1',
  assumptions: 'miami-analyzer:assumptions:v1',
  overrides: 'miami-analyzer:overrides:v1',
  fieldMeta: 'miami-analyzer:fieldMeta:v1',
  anthropicKey: 'miami-analyzer:anthropicKey:v1',
  savingsPlan: 'miami-analyzer:savingsPlan:v1',
} as const

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // localStorage lleno o no disponible: silenciosamente no persiste, la app sigue andando en memoria.
  }
}

export function loadProperties(): Property[] {
  return readJson<Property[]>(KEYS.properties, [])
}

export function saveProperties(properties: Property[]): void {
  writeJson(KEYS.properties, properties)
}

export function loadGlobalAssumptions(): GlobalAssumptions {
  const stored = readJson<Partial<GlobalAssumptions> | null>(KEYS.assumptions, null)
  if (!stored) return defaultGlobalAssumptions()
  // Merge profundo (no superficial) con los defaults: si se agregó un campo nuevo dentro de
  // un grupo (ej. operating.sirsReserveHealthyMultiplier) después de que el usuario ya tenía
  // supuestos guardados, un merge superficial pisaría todo el grupo y lo dejaría undefined.
  return mergeAssumptions<GlobalAssumptions>(defaultGlobalAssumptions(), stored)
}

export function saveGlobalAssumptions(assumptions: GlobalAssumptions): void {
  writeJson(KEYS.assumptions, assumptions)
}

export function loadAllOverrides(): Record<string, PropertyOverrides> {
  return readJson<Record<string, PropertyOverrides>>(KEYS.overrides, {})
}

export function saveAllOverrides(overrides: Record<string, PropertyOverrides>): void {
  writeJson(KEYS.overrides, overrides)
}

export function loadAllFieldMeta(): Record<string, PropertyFieldMeta> {
  return readJson<Record<string, PropertyFieldMeta>>(KEYS.fieldMeta, {})
}

export function saveAllFieldMeta(meta: Record<string, PropertyFieldMeta>): void {
  writeJson(KEYS.fieldMeta, meta)
}

export function loadAnthropicKey(): string {
  try {
    return localStorage.getItem(KEYS.anthropicKey) ?? ''
  } catch {
    return ''
  }
}

export function saveAnthropicKey(key: string): void {
  try {
    if (key) localStorage.setItem(KEYS.anthropicKey, key)
    else localStorage.removeItem(KEYS.anthropicKey)
  } catch {
    // ignore
  }
}

/** Parámetros del plan de ahorro (solo números: los movimientos del banco nunca se guardan). */
export function loadSavingsPlan(): Partial<SavingsPlanInputs> | null {
  return readJson<Partial<SavingsPlanInputs> | null>(KEYS.savingsPlan, null)
}

export function saveSavingsPlan(inputs: SavingsPlanInputs): void {
  writeJson(KEYS.savingsPlan, inputs)
}
