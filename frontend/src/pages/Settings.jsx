import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Play, RotateCcw } from 'lucide-react'
import { useTelemetry } from '../hooks/useTelemetry.jsx'
import { PageHeader, Panel, SegmentedControl } from '../components/ui/primitives.jsx'
import { ThermalScale } from '../components/racks/ThermalScale.jsx'
import { DEFAULT_THRESHOLDS } from '../services/telemetry.js'

const REFRESH = [
  { value: 2000, label: '2s' },
  { value: 5000, label: '5s' },
  { value: 10000, label: '10s' },
]

function ThresholdInput({ id, label, value, min, max, onCommit, hint }) {
  const [draft, setDraft] = useState(String(value))
  const [prev, setPrev] = useState(value)
  if (prev !== value) {
    setPrev(value)
    setDraft(String(value))
  }
  const commit = () => {
    const n = Number.parseFloat(draft)
    if (Number.isFinite(n)) onCommit(n)
    else setDraft(String(value))
  }
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-mono text-[11px] uppercase tracking-[0.2em] text-steel">
        {label}
      </label>
      <div className="flex items-center gap-2 rounded-xs border border-paper/10 bg-obsidian px-3 py-2 focus-within:border-electric">
        <input
          id={id}
          type="number"
          step="0.5"
          min={min}
          max={max}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit()
          }}
          aria-describedby={`${id}-hint`}
          className="w-full bg-transparent text-2xl font-semibold tabular-nums text-paper outline-none"
        />
        <span className="text-steel">°C</span>
      </div>
      <p id={`${id}-hint`} className="text-xs text-steel">
        {hint}
      </p>
    </div>
  )
}

export default function Settings() {
  const { thresholds, setThresholds, liveEnabled, setLiveEnabled, refreshMs, setRefreshMs, isToday, metrics, backendConnected } = useTelemetry()
  const { onReplayIntro } = useOutletContext()

  return (
    <div className="flex flex-col gap-12">
      <PageHeader
        eyebrow="Settings / DC-01"
        title="Thresholds and telemetry."
        description="Thermal thresholds drive every classification, forecast and cooling recommendation across THERMOGUARD. Changes apply immediately to this session."
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel
          title="Thermal thresholds"
          action={
            <button
              type="button"
              onClick={() => setThresholds(DEFAULT_THRESHOLDS)}
              className="inline-flex items-center gap-1.5 text-steel transition-colors hover:text-paper"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Restore defaults
            </button>
          }
        >
          <div className="flex flex-col gap-8">
            <div className="grid gap-6 sm:grid-cols-2">
              <ThresholdInput
                id="warning-threshold"
                label="Warning threshold"
                value={thresholds.warning}
                min={22}
                max={30}
                onCommit={(v) => setThresholds({ warning: v })}
                hint="22–30°C. ASHRAE recommended inlet upper limit is 27°C."
              />
              <ThresholdInput
                id="critical-threshold"
                label="Critical threshold"
                value={thresholds.critical}
                min={24}
                max={38}
                onCommit={(v) => setThresholds({ critical: v })}
                hint="Must be at least 2°C above warning."
              />
            </div>
            <div className="flex flex-col gap-3">
              <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-steel">Preview · hottest rack {metrics.hottest.id}</p>
              <ThermalScale temp={metrics.hottest.temp} thresholds={thresholds} />
              <p className="text-sm text-steel">
                Current classification: {metrics.normalCount} normal · {metrics.warningCount} warning · {metrics.criticalCount} critical
              </p>
            </div>
          </div>
        </Panel>

        <Panel title="Telemetry">
          <div className="flex flex-col divide-y divide-paper/10">
            <div className="flex items-center justify-between gap-6 pb-5">
              <div>
                <p className="font-medium">Live monitoring</p>
                <p className="text-sm text-steel">{isToday ? 'Stream live sensor updates.' : 'Unavailable while viewing a past date.'}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={liveEnabled}
                aria-label="Live monitoring"
                onClick={() => setLiveEnabled(!liveEnabled)}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${liveEnabled ? 'bg-cobalt' : 'bg-paper/15'}`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute top-1 size-4 rounded-full bg-paper transition-[left] duration-200 ${liveEnabled ? 'left-6' : 'left-1'}`}
                />
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 py-5">
              <div>
                <p className="font-medium">Refresh interval</p>
                <p className="text-sm text-steel">How often sensor readings update.</p>
              </div>
              <SegmentedControl label="Refresh interval" options={REFRESH} value={refreshMs} onChange={setRefreshMs} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 pt-5">
              <div>
                <p className="font-medium">Introduction</p>
                <p className="text-sm text-steel">Replay the THERMOGUARD opening sequence.</p>
              </div>
              <button
                type="button"
                onClick={onReplayIntro}
                className="inline-flex items-center gap-2 rounded-xs bg-cobalt px-4 py-2 text-sm font-semibold text-paper transition-colors hover:bg-electric"
              >
                <Play className="size-4" aria-hidden="true" />
                Replay intro
              </button>
            </div>
          </div>
        </Panel>
      </div>

      <Panel title="About this deployment">
        <dl className="grid gap-6 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['Facility', 'DC-01 · Hall 1'],
            ['Racks monitored', '20 across 4 rows'],
            ['Cooling units', 'CRAH-N1, N2, S1, S2'],
            ['Data source', backendConnected ? 'Live telemetry API' : 'Telemetry engine'],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="font-mono text-[10px] uppercase tracking-[0.2em] text-steel">{k}</dt>
              <dd className="mt-1">{v}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  )
}
