import { useMemo, useState } from 'react'
import { Info, RotateCcw } from 'lucide-react'
import { useTelemetry } from '../hooks/useTelemetry.jsx'
import { PageHeader, Panel, SegmentedControl, StatusBadge } from '../components/ui/primitives.jsx'
import { RecommendationCard } from '../components/dashboard/RecommendationCard.jsx'
import { CountUp } from '../components/animations/CountUp.jsx'
import { Reveal } from '../components/animations/Reveal.jsx'
import { coolingObservation } from '../services/telemetry.js'
import { round, signed } from '../services/format.js'

const FILTERS = [
  { value: 'pending', label: 'Open' },
  { value: 'acknowledged', label: 'Acknowledged' },
  { value: 'dismissed', label: 'Dismissed' },
  { value: 'all', label: 'All' },
]

const OBS_TONE = { crit: 'text-crit', warn: 'text-warn', electric: 'text-electric', steel: 'text-steel' }

export default function CoolingOptimization() {
  const { racks, metrics, recommendations, zoneSafety, thresholds, decideRecommendation, resetRecommendations } = useTelemetry()
  const [filter, setFilter] = useState('pending')

  const actionable = recommendations.filter((r) => r.kind !== 'hold' && r.decision !== 'dismissed')
  const deltaKw = round(actionable.reduce((s, r) => s + r.impactKw, 0), 1)
  const recommendedKw = round(metrics.coolingKw + deltaKw, 1)

  const visible = useMemo(() => {
    const list = filter === 'all' ? recommendations : recommendations.filter((r) => r.decision === filter || (filter === 'pending' && r.kind === 'hold'))
    const order = { increase: 0, reduce: 1, hold: 2 }
    return [...list].sort((a, b) => order[a.kind] - order[b.kind])
  }, [recommendations, filter])

  const counts = recommendations.reduce((acc, r) => ({ ...acc, [r.decision]: (acc[r.decision] ?? 0) + 1 }), {})

  return (
    <div className="flex flex-col gap-12">
      <PageHeader
        eyebrow="Cooling optimization / decision support"
        title="Less energy. Never less margin."
        description="Recommendations are generated from live thermal margins. Cooling reductions are only proposed for zones where every rack is normal and the 60-minute forecast stays clear of the warning threshold."
      />

      <div role="note" className="flex items-start gap-3 rounded-xs border border-electric/30 bg-cobalt/10 p-4 text-sm leading-relaxed">
        <Info className="mt-0.5 size-4 shrink-0 text-electric" aria-hidden="true" />
        <p>
          THERMOGUARD does not control cooling hardware. Acknowledging a recommendation records an operator decision only; changes must be made by
          authorised staff through the building management system.
        </p>
      </div>

      <dl className="grid border-y border-paper/10 md:grid-cols-3 md:divide-x md:divide-paper/10">
        {[
          { label: 'Current cooling', value: metrics.coolingKw, unit: 'kW', cls: '' },
          { label: 'Recommended cooling', value: recommendedKw, unit: 'kW', cls: 'text-electric' },
          { label: 'Estimated difference', raw: `${signed(deltaKw)}`, unit: 'kW', cls: deltaKw <= 0 ? 'text-electric' : 'text-warn' },
        ].map((m) => (
          <div key={m.label} className="flex flex-col gap-2 border-b border-paper/10 py-6 last:border-0 md:border-0 md:px-6 md:first:pl-0">
            <dt className="font-mono text-[11px] uppercase tracking-[0.2em] text-steel">{m.label}</dt>
            <dd className={`flex items-baseline gap-2 text-[clamp(2.25rem,4.2vw,3.75rem)] font-semibold leading-none tracking-[-0.045em] ${m.cls}`}>
              {m.raw ? <span className="tabular-nums">{m.raw}</span> : <CountUp value={m.value} decimals={1} />}
              <span className="text-lg font-medium tracking-normal text-steel">{m.unit}</span>
            </dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="zone-safety" className="flex flex-col gap-4">
        <h2 id="zone-safety" className="font-mono text-[11px] uppercase tracking-[0.2em] text-steel">
          Thermal safety conditions
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          {zoneSafety.map((z) => (
            <div key={z.id} className={`flex flex-col gap-4 rounded-xs border p-5 ${z.reductionAllowed ? 'border-electric/30' : 'border-warn/30'}`}>
              <div className="flex items-center justify-between gap-3">
                <p className="text-2xl font-bold tracking-tight">Zone {z.id}</p>
                <StatusBadge status={z.critical ? 'CRITICAL' : z.reductionAllowed ? 'NORMAL' : 'WARNING'} label={z.reductionAllowed ? 'Reduction permitted' : 'Reduction blocked'} />
              </div>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[
                  ['Rows', z.rows.join(', ')],
                  ['Peak now', `${z.maxTemp.toFixed(1)}°C`],
                  ['Peak @60m', `${z.maxPred60.toFixed(1)}°C`],
                  ['Margin', `${signed(z.margin)}°C`],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="font-mono text-[10px] uppercase tracking-[0.2em] text-steel">{k}</dt>
                    <dd className="font-mono text-sm tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-sm text-steel">
                {z.critical} critical · {z.warning} warning · {z.atRisk} projected at risk · margin to {thresholds.warning}°C warning threshold
              </p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="recs" className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 id="recs" className="text-3xl font-extrabold uppercase tracking-tight">
            Recommendations
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <SegmentedControl
              label="Filter recommendations"
              value={filter}
              onChange={setFilter}
              options={FILTERS.map((f) => ({ ...f, label: f.value === 'all' ? `All ${recommendations.length}` : `${f.label} ${counts[f.value] ?? 0}` }))}
            />
            <button
              type="button"
              onClick={resetRecommendations}
              disabled={!counts.acknowledged && !counts.dismissed}
              className="inline-flex items-center gap-2 rounded-xs border border-paper/10 px-3 py-1.5 text-sm text-steel transition-colors hover:text-paper disabled:opacity-40"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Reset
            </button>
          </div>
        </div>
        {visible.length ? (
          <div className="grid gap-4 xl:grid-cols-2">
            {visible.map((rec) => (
              <RecommendationCard key={rec.id} rec={rec} onDecide={decideRecommendation} />
            ))}
          </div>
        ) : (
          <p className="rounded-xs border border-dashed border-paper/15 p-8 text-sm text-steel">No recommendations in this view.</p>
        )}
      </section>

      <Reveal>
        <Panel title="Rack-level cooling observations" bodyClassName="overflow-x-auto p-0">
          <table className="w-full min-w-[40rem] text-sm">
            <caption className="sr-only">Cooling observation for each rack</caption>
            <thead>
              <tr className="border-b border-paper/10 text-left font-mono text-[10px] uppercase tracking-[0.2em] text-steel">
                {['Rack', 'Zone', 'Temp', 'Airflow', 'vs expected', 'Observation'].map((h) => (
                  <th key={h} scope="col" className="px-5 py-3 font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...racks]
                .sort((a, b) => b.temp - a.temp)
                .map((r) => {
                  const obs = coolingObservation(r, thresholds)
                  const dev = Math.round(r.airflowDeviation * 100)
                  return (
                    <tr key={r.id} className="border-b border-paper/5 last:border-0">
                      <th scope="row" className="px-5 py-3 text-left font-semibold">
                        {r.id}
                      </th>
                      <td className="px-5 py-3 text-steel">{r.zone}</td>
                      <td className="px-5 py-3 font-mono tabular-nums">{r.temp.toFixed(1)}°C</td>
                      <td className="px-5 py-3 font-mono tabular-nums">{r.airflow.toFixed(2)} m³/s</td>
                      <td className={`px-5 py-3 font-mono tabular-nums ${dev <= -12 ? 'text-warn' : 'text-steel'}`}>
                        {dev > 0 ? '+' : ''}
                        {dev}%
                      </td>
                      <td className={`px-5 py-3 ${OBS_TONE[obs.tone]}`}>{obs.label}</td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </Panel>
      </Reveal>
    </div>
  )
}
