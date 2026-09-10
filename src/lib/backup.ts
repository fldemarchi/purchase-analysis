import { defaultGlobalAssumptions, mergeAssumptions, type GlobalAssumptions, type PropertyOverrides } from './assumptions'
import { PropertySchema, SCHEMA_VERSION, type Property, type PropertyFieldMeta } from './schema'

/**
 * Backup completo de la app: propiedades + supuestos globales + overrides por propiedad +
 * metadata de campos. El CSV/JSON de "Exportar" solo cubre propiedades (son las que hacen
 * sentido en una tabla); esto es para no perder nada si se borra el localStorage.
 */
export interface AppBackup {
  kind: 'miami-analyzer-backup'
  schemaVersion: string
  exportedAt: string
  properties: Property[]
  globalAssumptions: GlobalAssumptions
  overrides: Record<string, PropertyOverrides>
  fieldMeta: Record<string, PropertyFieldMeta>
}

export function buildBackup(
  properties: Property[],
  globalAssumptions: GlobalAssumptions,
  overrides: Record<string, PropertyOverrides>,
  fieldMeta: Record<string, PropertyFieldMeta>,
): AppBackup {
  return {
    kind: 'miami-analyzer-backup',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    properties,
    globalAssumptions,
    overrides,
    fieldMeta,
  }
}

export function backupToJson(backup: AppBackup): string {
  return JSON.stringify(backup, null, 2)
}

export interface RestoreResult {
  backup: AppBackup
  /** Filas de `properties` que no pasaron la validación del schema y se descartaron. */
  skippedProperties: number
}

/**
 * Parsea y valida un archivo de backup. Las propiedades se validan estrictamente contra
 * PropertySchema (una inválida no corrompe el resto, se cuenta y se descarta). Supuestos/
 * overrides/fieldMeta se aceptan de forma defensiva — si el backup es de una versión vieja
 * del esquema, faltan campos nuevos, se completan con los defaults actuales.
 */
export function parseBackup(jsonText: string): RestoreResult {
  let raw: unknown
  try {
    raw = JSON.parse(jsonText)
  } catch {
    throw new Error('El archivo no es JSON válido.')
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('El archivo no tiene el formato de backup esperado.')
  }
  const obj = raw as Record<string, unknown>

  const rawProperties = Array.isArray(obj.properties) ? obj.properties : []
  const validProperties: Property[] = []
  let skippedProperties = 0
  for (const item of rawProperties) {
    const result = PropertySchema.safeParse(item)
    if (result.success) validProperties.push(result.data)
    else skippedProperties++
  }

  // Merge profundo (no superficial): si el backup es de una versión vieja del esquema y le
  // faltan campos nuevos DENTRO de un grupo (ej. financing.loanTermYears), se completan con
  // el default sin pisar el resto del grupo.
  const globalAssumptions: GlobalAssumptions = mergeAssumptions<GlobalAssumptions>(
    defaultGlobalAssumptions(),
    isPlainObject(obj.globalAssumptions) ? (obj.globalAssumptions as Partial<GlobalAssumptions>) : {},
  )

  const overrides = isPlainObject(obj.overrides) ? (obj.overrides as Record<string, PropertyOverrides>) : {}
  const fieldMeta = isPlainObject(obj.fieldMeta) ? (obj.fieldMeta as Record<string, PropertyFieldMeta>) : {}

  return {
    backup: {
      kind: 'miami-analyzer-backup',
      schemaVersion: typeof obj.schemaVersion === 'string' ? obj.schemaVersion : 'desconocida',
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : '',
      properties: validProperties,
      globalAssumptions,
      overrides,
      fieldMeta,
    },
    skippedProperties,
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
