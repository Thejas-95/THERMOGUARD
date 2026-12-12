import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { useTelemetry } from '../hooks/useTelemetry.jsx'
import { PageHeader, SegmentedControl } from '../components/ui/primitives.jsx'
import { RackCard } from '../components/racks/RackCard.jsx'
import { RackDrawer } from '../components/racks/RackDrawer.jsx'

const STATUS_OPTIONS = [
  { value: 'ALL', label: 'All' },
  { value: 'NORMAL', label: 'Normal' },
  { value: 'WARNING', label: 'Warning' },
  { value: 'CRITICAL', label: 'Critical' },
]

const SORTS = {
  'temp-desc': { label: 'Temperature · high to low', fn: (a, b) => b.temp - a.temp },
  'temp-asc': { label: 'Temperature · low to high', fn: (a, b) => a.temp - b.temp },
  'power-desc': { label: 'Power · high to low', fn: (a, b) => b.power - a.power },
  'airflow-asc': { label: 'Airflow · low to high', fn: (a, b) => a.airflow - b.airflow },
  id: { label: 'Rack ID', fn: (a, b) => a.id.localeCompare(b.id) },
}

export default function RackIntelligence() {
  const { racks, thresholds } = useTelemetry()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('ALL')
  const [sort, setSort] = useState('temp-desc')
  const [selectedId, setSelectedId] = useState(null)

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return racks
      .filter((r) => status === 'ALL' || r.status === status)
      .filter((r) => !q || `${r.id} row ${r.row} zone ${r.zone}`.toLowerCase().includes(q))
      .sort(SORTS[sort].fn)
  }, [racks, query, status, sort])

  const selected = racks.find((r) => r.id === selectedId) ?? null
  const counts = racks.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] ?? 0) + 1 }), {})

  return (
    <div className="flex flex-col gap-10">
      <PageHeader
        eyebrow="Rack intelligence / 20 units"
        title="Every rack. Every degree."
        description="Live temperature, power and airflow for all monitored server racks. Select a rack to inspect its thermal condition and 24-hour history."
      />

      <div className="flex flex-col gap-4 border-y border-paper/10 py-4 lg:flex-row lg:items-center">
        <label className="flex flex-1 items-center gap-3 rounded-xs border border-paper/10 bg-graphite/60 px-3 py-2 focus-within:border-electric">
          <Search className="size-4 text-steel" aria-hidden="true" />
          <span className="sr-only">Search racks</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by rack, row or zone"
            className="w-full bg-transparent text-sm text-paper outline-none placeholder:text-steel/70"
          />
        </label>
        <SegmentedControl
          label="Filter by status"
          value={status}
          onChange={setStatus}
          options={STATUS_OPTIONS.map((o) => ({ ...o, label: o.value === 'ALL' ? `All ${racks.length}` : `${o.label} ${counts[o.value] ?? 0}` }))}
        />
        <label className="flex items-center gap-2">
          <span className="font-mono text-[11px] uppercase tracking-widest text-steel">Sort</span>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="rounded-xs border border-paper/10 bg-graphite px-3 py-2 text-sm text-paper outline-none focus:border-electric"
          >
            {Object.entries(SORTS).map(([key, s]) => (
              <option key={key} value={key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p className="-mt-4 font-mono text-[11px] uppercase tracking-widest text-steel" aria-live="polite">
        Showing {visible.length} of {racks.length} racks
      </p>

      {visible.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {visible.map((rack) => (
            <RackCard key={rack.id} rack={rack} thresholds={thresholds} onSelect={setSelectedId} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-start gap-3 rounded-xs border border-dashed border-paper/15 p-10">
          <p className="text-lg font-semibold">No racks match these filters.</p>
          <button
            type="button"
            onClick={() => {
              setQuery('')
              setStatus('ALL')
            }}
            className="text-sm text-electric hover:text-paper"
          >
            Clear filters
          </button>
        </div>
      )}

      <RackDrawer rack={selected} onClose={() => setSelectedId(null)} />
    </div>
  )
}
