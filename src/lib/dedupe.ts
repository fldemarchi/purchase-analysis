import { normalizeAddress, normalizeUrl, type Property } from './schema'

export interface DuplicateMatch {
  property: Property
  matchedBy: 'url' | 'direccion'
}

/** Busca si ya existe una propiedad con la misma url normalizada o dirección normalizada. */
export function findDuplicate(candidate: Pick<Property, 'url' | 'direccion'>, existing: Property[]): DuplicateMatch | null {
  const url = normalizeUrl(candidate.url)
  if (url) {
    const match = existing.find((p) => normalizeUrl(p.url) === url)
    if (match) return { property: match, matchedBy: 'url' }
  }
  const direccion = normalizeAddress(candidate.direccion)
  if (direccion) {
    const match = existing.find((p) => normalizeAddress(p.direccion) === direccion)
    if (match) return { property: match, matchedBy: 'direccion' }
  }
  return null
}
