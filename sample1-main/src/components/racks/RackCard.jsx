import { StatusBadge } from '../ui/primitives.jsx'
import { ThermalScale } from './ThermalScale.jsx'

const STROKE = { NORMAL: 'stroke-electric', WARNING: 'stroke-warn', CRITICAL: 'stroke-crit' }

function Sparkline({ values, status }) {
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - min) / span) * 24}`).join(' ')
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-10 w-full" aria-hidden="true">
      <polyline points={points} fill="none" strokeWidth="1.5" vectorEffect="non-scaling-stroke" className={STROKE[status]} />
    </svg>
  )
}

export function RackCard({ rack, thresholds, onSelect }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(rack.id)}
      aria-label={`${rack.id}, ${rack.temp.toFixed(1)} degrees, ${rack.status.toLowerCase()}. Open details`}
      className={`group flex flex-col gap-5 rounded-xs border bg-graphite/60 p-5 text-left transition-[border-color,transform,background-color] duration-300 hover:-translate-y-0.5 hover:bg-graphite focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric ${
        rack.status === 'CRITICAL' ? 'border-crit/40' : rack.status === 'WARNING' ? 'border-warn/30' : 'border-paper/10 hover:border-paper/25'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xl font-bold tracking-tight">{rack.id}</p>
          <p className="font-mono text-[11px] uppercase tracking-widest text-steel">
            Row {rack.row} · {rack.zone}
          </p>
        </div>
        <StatusBadge status={rack.status} />
      </div>

      <div className="flex items-end justify-between gap-4">
        <p className="flex items-baseline gap-1 text-5xl font-semibold tabular-nums tracking-[-0.05em]">
          {rack.temp.toFixed(1)}
          <span className="text-base font-medium tracking-normal text-steel">°C</span>
        </p>
        <div className="w-24">
          <Sparkline values={rack.history.map((h) => h.temp)} status={rack.status} />
        </div>
      </div>

      <ThermalScale temp={rack.temp} thresholds={thresholds} showLabels={false} />

      <dl className="grid grid-cols-2 gap-4 border-t border-paper/10 pt-4">
        <div>
          <dt className="font-mono text-[10px] uppercase tracking-[0.2em] text-steel">Power</dt>
          <dd className="font-mono text-sm tabular-nums">{rack.power.toFixed(1)} kW</dd>
        </div>
        <div>
          <dt className="font-mono text-[10px] uppercase tracking-[0.2em] text-steel">Airflow</dt>
          <dd className="font-mono text-sm tabular-nums">{rack.airflow.toFixed(2)} m³/s</dd>
        </div>
      </dl>
    </button>
  )
}
