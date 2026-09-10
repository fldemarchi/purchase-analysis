import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { defaultGlobalAssumptions, type GlobalAssumptions, type PropertyOverrides } from '../lib/assumptions'
import type { AppBackup } from '../lib/backup'
import * as storage from '../lib/storage'
import { newPropertyId, type Property, type PropertyFieldMeta } from '../lib/schema'

export interface AppState {
  properties: Property[]
  upsertProperty: (property: Property) => void
  deleteProperty: (id: string) => void
  globalAssumptions: GlobalAssumptions
  setGlobalAssumptions: (a: GlobalAssumptions) => void
  resetGlobalAssumptions: () => void
  overrides: Record<string, PropertyOverrides>
  getOverride: (id: string) => PropertyOverrides | undefined
  setOverride: (id: string, override: PropertyOverrides) => void
  fieldMeta: Record<string, PropertyFieldMeta>
  getFieldMeta: (id: string) => PropertyFieldMeta | undefined
  setFieldMeta: (id: string, meta: PropertyFieldMeta) => void
  anthropicKey: string
  setAnthropicKey: (key: string) => void
  restoreBackup: (backup: AppBackup) => void
}

const AppStateContext = createContext<AppState | null>(null)

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [properties, setProperties] = useState<Property[]>(() => storage.loadProperties())
  const [globalAssumptions, setGlobalAssumptionsState] = useState<GlobalAssumptions>(() =>
    storage.loadGlobalAssumptions(),
  )
  const [overrides, setOverrides] = useState<Record<string, PropertyOverrides>>(() => storage.loadAllOverrides())
  const [fieldMeta, setFieldMetaState] = useState<Record<string, PropertyFieldMeta>>(() =>
    storage.loadAllFieldMeta(),
  )
  const [anthropicKey, setAnthropicKeyState] = useState<string>(() => storage.loadAnthropicKey())

  const upsertProperty = (property: Property) => {
    setProperties((prev) => {
      const idx = prev.findIndex((p) => p.id === property.id)
      const next = idx >= 0 ? [...prev.slice(0, idx), property, ...prev.slice(idx + 1)] : [...prev, property]
      storage.saveProperties(next)
      return next
    })
  }

  const deleteProperty = (id: string) => {
    setProperties((prev) => {
      const next = prev.filter((p) => p.id !== id)
      storage.saveProperties(next)
      return next
    })
    setOverrides((prev) => {
      const next = { ...prev }
      delete next[id]
      storage.saveAllOverrides(next)
      return next
    })
  }

  const setGlobalAssumptions = (a: GlobalAssumptions) => {
    setGlobalAssumptionsState(a)
    storage.saveGlobalAssumptions(a)
  }

  const resetGlobalAssumptions = () => {
    const defaults = defaultGlobalAssumptions()
    setGlobalAssumptionsState(defaults)
    storage.saveGlobalAssumptions(defaults)
  }

  const getOverride = (id: string) => overrides[id]

  const setOverride = (id: string, override: PropertyOverrides) => {
    setOverrides((prev) => {
      const next = { ...prev, [id]: override }
      storage.saveAllOverrides(next)
      return next
    })
  }

  const getFieldMeta = (id: string) => fieldMeta[id]

  const setFieldMeta = (id: string, meta: PropertyFieldMeta) => {
    setFieldMetaState((prev) => {
      const next = { ...prev, [id]: meta }
      storage.saveAllFieldMeta(next)
      return next
    })
  }

  const setAnthropicKey = (key: string) => {
    setAnthropicKeyState(key)
    storage.saveAnthropicKey(key)
  }

  const restoreBackup = (backup: AppBackup) => {
    setProperties(backup.properties)
    storage.saveProperties(backup.properties)
    setGlobalAssumptionsState(backup.globalAssumptions)
    storage.saveGlobalAssumptions(backup.globalAssumptions)
    setOverrides(backup.overrides)
    storage.saveAllOverrides(backup.overrides)
    setFieldMetaState(backup.fieldMeta)
    storage.saveAllFieldMeta(backup.fieldMeta)
  }

  const value = useMemo<AppState>(
    () => ({
      properties,
      upsertProperty,
      deleteProperty,
      globalAssumptions,
      setGlobalAssumptions,
      resetGlobalAssumptions,
      overrides,
      getOverride,
      setOverride,
      fieldMeta,
      getFieldMeta,
      setFieldMeta,
      anthropicKey,
      setAnthropicKey,
      restoreBackup,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [properties, globalAssumptions, overrides, fieldMeta, anthropicKey],
  )

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>
}

export function useAppState(): AppState {
  const ctx = useContext(AppStateContext)
  if (!ctx) throw new Error('useAppState debe usarse dentro de <AppStateProvider>')
  return ctx
}

export { newPropertyId }
