import { useState } from 'react'
import { AppStateProvider } from './state/AppState'
import ImportScreen from './components/ImportScreen'
import PropertyList from './components/PropertyList'
import PropertyDetail from './components/PropertyDetail'
import Comparator from './components/Comparator'
import Sensitivity from './components/Sensitivity'
import AssumptionsPanel from './components/AssumptionsPanel'
import SavingsPlan from './components/SavingsPlan'

type View = 'import' | 'list' | 'detail' | 'compare' | 'sensitivity' | 'assumptions' | 'savings'

const TABS: { id: View; label: string }[] = [
  { id: 'list', label: 'Listado' },
  { id: 'import', label: 'Agregar propiedad' },
  { id: 'detail', label: 'Detalle' },
  { id: 'compare', label: 'Comparador' },
  { id: 'sensitivity', label: 'Sensibilidad' },
  { id: 'savings', label: 'Plan de ahorro' },
  { id: 'assumptions', label: 'Supuestos' },
]

function AppShell() {
  const [view, setView] = useState<View>('list')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [compareIds, setCompareIds] = useState<string[]>([])

  const goToDetail = (id: string) => {
    setSelectedId(id)
    setView('detail')
  }

  const goToCompare = (ids: string[]) => {
    setCompareIds(ids)
    setView('compare')
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white sticky top-0 z-20">
        <div className="mx-auto max-w-[1600px] px-4 py-3 flex items-center gap-6">
          <h1 className="text-lg font-semibold text-slate-800 whitespace-nowrap">
            🏝️ Analizador de compra — Miami
          </h1>
          <nav className="flex flex-wrap gap-1">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setView(tab.id)}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  view === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] px-4 py-6">
        {view === 'import' && <ImportScreen onDone={() => setView('list')} />}
        {view === 'list' && (
          <PropertyList onOpenDetail={goToDetail} onOpenCompare={goToCompare} onAddNew={() => setView('import')} />
        )}
        {view === 'detail' && (
          <PropertyDetail
            propertyId={selectedId}
            onBack={() => setView('list')}
            onSelectProperty={setSelectedId}
          />
        )}
        {view === 'compare' && <Comparator initialIds={compareIds} onBack={() => setView('list')} />}
        {view === 'sensitivity' && <Sensitivity />}
        {view === 'savings' && <SavingsPlan />}
        {view === 'assumptions' && <AssumptionsPanel />}
      </main>
    </div>
  )
}

export default function App() {
  return (
    <AppStateProvider>
      <AppShell />
    </AppStateProvider>
  )
}
