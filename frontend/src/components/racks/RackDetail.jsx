import { X } from 'lucide-react'
import { useTelemetry } from '../../hooks/useTelemetry.jsx'
import { RackHistoryChart } from '../charts/Charts.jsx'
import { CountUp } from '../animations/CountUp.jsx'
import { StatusBadge } from '../ui/primitives.jsx'
import { ThermalScale } from './ThermalScale.jsx'
import { classify, explainRisk } from '../../services/telemetry.js'
import { signed } from '../../services/format.js'

function Indicator({ label, value, tone = 'text-paper' }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-paper/5 py-2.5 last:border-0">
      <dt className="text-sm text-steel">{label}</dt>
      <dd className={`font-mono text-sm tabular-nums ${tone}`}>{value}</dd>
    </div>
  )
}

export function RackDetail({ rack, onClose, titleId }) {
  const { thresholds } = useTelemetry()
  if (!rack) return null
  const airflowPct = Math.round(rack.airflowDeviation * 100)
  const riskTone = { NORMAL: 'text-paper', WARNING: 'text-warn', CRITICAL: 'text-crit' }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-steel">
            Row {rack.row} · Position {rack.position} · Zone {rack.zone}
          </p>
          <h2 id={titleId} className="text-5xl font-extrabold tracking-[-0.04em]">
            {rack.id}
          </h2>
          <StatusBadge status={rack.status} />
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rack details"
            className="rounded-xs p-2 text-steel transition-colors hover:bg-paper/5 hover:text-paper"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        )}
      </div>

      <dl className="grid grid-cols-3 border-y border-paper/10">
        {[
          { label: 'Temperature', value: rack.temp, decimals: 1, unit: '°C' },
          { label: 'Power', value: rack.power, decimals: 1, unit: 'kW' },
          { label: 'Airflow', value: rack.airflow, decimals: 2, unit: 'm³/s' },
        ].map((m, i) => (
          <div key={m.label} className={`flex flex-col gap-1 py-4 ${i > 0 ? 'border-l border-paper/10 pl-4' : ''}`}>
            <dt className="font-mono text-[10px] uppercase tracking-[0.2em] text-steel">{m.label}</dt>
            <dd className="flex items-baseline gap-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              <CountUp value={m.value} decimals={m.decimals} />
              <span className="text-xs font-medium text-steel">{m.unit}</span>
            </dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby={`${titleId}-thermal`} className="flex flex-col gap-3">
        <h3 id={`${titleId}-thermal`} className="font-mono text-[11px] uppercase tracking-[0.2em] text-steel">
          Thermal condition
        </h3>
        <ThermalScale temp={rack.temp} thresholds={thresholds} />
        <dl className="mt-1">
          <Indicator label={`Delta vs Row ${rack.row} average`} value={`${signed(rack.rowDelta)}°C`} tone={rack.rowDelta >= 3 ? 'text-warn' : 'text-paper'} />
          <Indicator
            label="Airflow vs expected"
            value={`${airflowPct > 0 ? '+' : ''}${airflowPct}%`}
            tone={airflowPct <= -12 ? 'text-warn' : 'text-paper'}
          />
          <Indicator label="Rate of change" value={`${signed(rack.riseRate)}°C/h`} tone={rack.riseRate >= 1.2 ? 'text-warn' : 'text-paper'} />
          <Indicator label="60-minute projection" value={`${rack.pred60.toFixed(1)}°C`} tone={riskTone[classify(rack.pred60, thresholds)]} />
        </dl>
      </section>

      <section aria-labelledby={`${titleId}-history`} className="flex flex-col gap-3">
        <h3 id={`${titleId}-history`} className="font-mono text-[11px] uppercase tracking-[0.2em] text-steel">
          Temperature · last 24 hours
        </h3>
        <RackHistoryChart history={rack.history} thresholds={thresholds} status={rack.status} />
      </section>

      <section aria-labelledby={`${titleId}-assess`} className="flex flex-col gap-3">
        <h3 id={`${titleId}-assess`} className="font-mono text-[11px] uppercase tracking-[0.2em] text-steel">
          Assessment
        </h3>
        <ul className="flex flex-col gap-2">
          {explainRisk(rack, thresholds).map((line) => (
            <li key={line} className="flex gap-3 text-sm leading-relaxed text-steel">
              <span className="mt-2 size-1 shrink-0 bg-electric" aria-hidden="true" />
              {line}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
