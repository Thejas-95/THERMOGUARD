import { useMemo, useState } from 'react'
import { useTelemetry } from '../hooks/useTelemetry.jsx'
import { LegendItem, PageHeader, Panel, SegmentedControl, StatusBadge, StatusDot } from '../components/ui/primitives.jsx'
import { PredictionChart } from '../components/charts/Charts.jsx'
import { COLORS } from '../components/charts/chartTheme.js'
import { Reveal } from '../components/animations/Reveal.jsx'
import { buildPredictionSeries, classify, detectAnomalies, explainRisk, HORIZONS } from '../services/telemetry.js'
import { signed } from '../services/format.js'

const TONE = { NORMAL: 'text-paper', WARNING: 'text-warn', CRITICAL: 'text-crit' }

export default function Predictions() {
  const { racks, thresholds } = useTelemetry()
  const [horizon, setHorizon] = useState(60)
  const ranked = useMemo(() => [...racks].sort((a, b) => b[`pred${horizon}`] - a[`pred${horizon}`]), [racks, horizon])
  const [selectedId, setSelectedId] = useState(null)
  const selected = racks.find((r) => r.id === selectedId) ?? ranked[0]
  const series = useMemo(() => buildPredictionSeries(selected), [selected])
  const anomalies = useMemo(() => detectAnomalies(racks), [racks])
  const hotspots = racks.filter((r) => r.risk !== 'NORMAL').sort((a, b) => b.pred60 - a.pred60)

  const horizonCounts = HORIZONS.map((h) => {
    const classes = racks.map((r) => classify(r[`pred${h}`], thresholds))
    return {
      h,
      peak: Math.max(...racks.map((r) => r[`pred${h}`])),
      warning: classes.filter((c) => c === 'WARNING').length,
      critical: classes.filter((c) => c === 'CRITICAL').length,
    }
  })

  return (
    <div className="flex flex-col gap-12">
      <PageHeader
        eyebrow="AI predictions / thermal forecast"
        title="See the heat before it arrives."
        description="Short-horizon forecasts extrapolate each rack's recent thermal trajectory with a widening confidence band. Classifications use the same warning and critical thresholds as live monitoring."
      />

      <dl className="grid border-y border-paper/10 md:grid-cols-3 md:divide-x md:divide-paper/10">
        {horizonCounts.map((c) => (
          <div key={c.h} className="flex flex-col gap-2 border-b border-paper/10 py-6 last:border-0 md:border-0 md:px-6 md:first:pl-0">
            <dt className="font-mono text-[11px] uppercase tracking-[0.2em] text-steel">Next {c.h} minutes · peak</dt>
            <dd className={`text-6xl font-semibold tabular-nums tracking-[-0.05em] ${TONE[classify(c.peak, thresholds)]}`}>
              {c.peak.toFixed(1)}
              <span className="text-lg font-medium tracking-normal text-steel">°C</span>
            </dd>
            <dd className="text-sm text-steel">
              {c.critical} critical · {c.warning} warning · {racks.length - c.critical - c.warning} normal
            </dd>
          </div>
        ))}
      </dl>

      <Panel
        title={`Observed vs predicted · ${selected.id}`}
        action={
          <>
            <LegendItem color={COLORS.paper} label="Observed" />
            <LegendItem color={COLORS.electric} label="Predicted" dashed />
          </>
        }
      >
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-3">
                <p className="text-3xl font-bold tracking-tight">{selected.id}</p>
                <StatusBadge status={selected.risk} label={`${selected.risk} risk`} />
              </div>
              <p className="text-sm text-steel">
                {selected.temp.toFixed(1)}°C now → {selected.pred60.toFixed(1)}°C in 60 min ({signed(selected.riseRate)}°C/h)
              </p>
            </div>
            <label className="flex items-center gap-2">
              <span className="font-mono text-[11px] uppercase tracking-widest text-steel">Rack</span>
              <select
                value={selected.id}
                onChange={(e) => setSelectedId(e.target.value)}
                className="rounded-xs border border-paper/10 bg-graphite px-3 py-2 text-sm text-paper outline-none focus:border-electric"
              >
                {ranked.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id} · {r.pred60.toFixed(1)}°C
                  </option>
                ))}
              </select>
            </label>
          </div>
          <PredictionChart series={series} thresholds={thresholds} />
          <ul className="flex flex-col gap-2 border-t border-paper/10 pt-4">
            {explainRisk(selected, thresholds).map((line) => (
              <li key={line} className="flex gap-3 text-sm leading-relaxed text-steel">
                <span className="mt-2 size-1 shrink-0 bg-electric" aria-hidden="true" />
                {line}
              </li>
            ))}
          </ul>
        </div>
      </Panel>

      <Reveal className="grid gap-6 xl:grid-cols-2">
        <Panel title={`Potential hotspots · ${hotspots.length}`}>
          {hotspots.length ? (
            <ul className="-my-2 flex flex-col">
              {hotspots.map((r) => (
                <li key={r.id} className="border-b border-paper/5 last:border-0">
                  <button
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    aria-pressed={r.id === selected.id}
                    className="flex w-full flex-col gap-2 py-4 text-left transition-colors hover:bg-paper/[0.02]"
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-3">
                        <StatusDot status={r.risk} />
                        <span className="font-semibold">{r.id}</span>
                        <span className="font-mono text-xs text-steel">Row {r.row}</span>
                      </span>
                      <span className={`font-mono text-sm tabular-nums ${TONE[r.risk]}`}>{r.pred60.toFixed(1)}°C @60m</span>
                    </span>
                    <span className="text-sm leading-relaxed text-steel">{explainRisk(r, thresholds)[0]}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-steel">No racks are projected to leave the normal band in the next 60 minutes.</p>
          )}
        </Panel>

        <Panel title={`Anomaly detection · ${anomalies.length}`}>
          {anomalies.length ? (
            <ul className="-my-2 flex flex-col">
              {anomalies.map((a) => (
                <li key={a.id} className="flex items-start gap-4 border-b border-paper/5 py-4 last:border-0">
                  <StatusDot status={a.severity} className="mt-2" />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <p className="flex flex-wrap items-center gap-x-3 font-medium">
                      {a.type}
                      <button type="button" onClick={() => setSelectedId(a.rackId)} className="font-mono text-xs text-electric hover:text-paper">
                        {a.rackId}
                      </button>
                    </p>
                    <p className="text-sm leading-relaxed text-steel">{a.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-steel">No anomalies detected.</p>
          )}
        </Panel>
      </Reveal>

      <Reveal>
        <Panel
          title="Forecast matrix · all racks"
          action={
            <SegmentedControl
              label="Sort horizon"
              value={horizon}
              onChange={setHorizon}
              options={HORIZONS.map((h) => ({ value: h, label: `${h}m` }))}
            />
          }
          bodyClassName="overflow-x-auto p-0"
        >
          <table className="w-full min-w-[40rem] text-sm">
            <caption className="sr-only">Predicted temperature by rack, sorted by the selected horizon</caption>
            <thead>
              <tr className="border-b border-paper/10 text-left font-mono text-[10px] uppercase tracking-[0.2em] text-steel">
                <th scope="col" className="px-5 py-3 font-normal">Rack</th>
                <th scope="col" className="px-5 py-3 font-normal">Now</th>
                {HORIZONS.map((h) => (
                  <th key={h} scope="col" className={`px-5 py-3 font-normal ${h === horizon ? 'text-electric' : ''}`}>
                    +{h}m
                  </th>
                ))}
                <th scope="col" className="px-5 py-3 font-normal">Trend</th>
                <th scope="col" className="px-5 py-3 font-normal">Risk</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((r) => (
                <tr key={r.id} className="border-b border-paper/5 last:border-0 hover:bg-paper/[0.02]">
                  <th scope="row" className="px-5 py-3 text-left font-semibold">
                    <button type="button" onClick={() => setSelectedId(r.id)} className="hover:text-electric">
                      {r.id}
                    </button>
                  </th>
                  <td className={`px-5 py-3 font-mono tabular-nums ${TONE[r.status]}`}>{r.temp.toFixed(1)}</td>
                  {HORIZONS.map((h) => (
                    <td key={h} className={`px-5 py-3 font-mono tabular-nums ${TONE[classify(r[`pred${h}`], thresholds)]}`}>
                      {r[`pred${h}`].toFixed(1)}
                    </td>
                  ))}
                  <td className="px-5 py-3 font-mono tabular-nums text-steel">{signed(r.riseRate)}°C/h</td>
                  <td className="px-5 py-3">
                    <StatusBadge status={r.risk} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </Reveal>
    </div>
  )
}
