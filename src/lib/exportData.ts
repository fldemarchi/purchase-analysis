import Papa from 'papaparse'
import { PROPERTY_DATA_FIELDS, type Property } from './schema'

const EXPORT_COLUMNS = ['id', ...PROPERTY_DATA_FIELDS, 'createdAt', 'updatedAt'] as const

export function propertiesToCsv(properties: Property[]): string {
  const rows = properties.map((p) => {
    const row: Record<string, string> = {}
    for (const col of EXPORT_COLUMNS) {
      const value = (p as unknown as Record<string, unknown>)[col]
      row[col] = value === null || value === undefined ? '' : Array.isArray(value) ? value.join('|') : String(value)
    }
    return row
  })
  return Papa.unparse({ fields: [...EXPORT_COLUMNS], data: rows })
}

export function propertiesToJson(properties: Property[]): string {
  return JSON.stringify(properties, null, 2)
}

export function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
