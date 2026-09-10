import Papa from 'papaparse'

export type InputFormat = 'csv' | 'json' | 'text'

/**
 * Heurística de detección: primero JSON (objeto o array), después CSV (parseable con
 * PapaParse en >=2 columnas consistentes), y si no matchea ninguno, texto libre de listing.
 */
export function detectInputFormat(raw: string): InputFormat {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return 'text'

  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      JSON.parse(trimmed)
      return 'json'
    } catch {
      // sigue a CSV/texto
    }
  }

  const firstLines = trimmed.split(/\r?\n/).slice(0, 5).join('\n')
  const parsed = Papa.parse(firstLines, { header: false, skipEmptyLines: true })
  const rows = parsed.data as string[][]
  if (rows.length >= 2) {
    const colCount = rows[0].length
    const consistent = rows.every((r) => r.length === colCount)
    const looksTabular = colCount >= 2 && consistent
    if (looksTabular) return 'csv'
  }

  return 'text'
}
