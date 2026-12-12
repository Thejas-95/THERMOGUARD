import { useState } from 'react'
import { useTelemetry } from '../hooks/useTelemetry.jsx'
import { LegendItem, PageHeader, Panel, SegmentedControl } from '../components/ui/primitives.jsx'
import { AreaTrendChart, EnergyBreakdownChart, PueTrendChart } from '../components/charts/Charts.jsx'
import { COLORS } from '../components/charts/chartTheme.js'
import { CountUp } from '../components/animations/CountUp.jsx'
import { Reveal } from '../components/animations/Reveal.jsx'

const RANGES = [
  { value: 'hourly', label: '24 hours', unit: 'kWh', decimals: 1 },
  { value: 'daily', label: '30 days', unit: 'MWh', decimals: 2 },
]

const sum = (rows, key) => rows.reduce((s, r) => s + r[key], 0)

export default function EnergyAnalytics() {
  const { energy } = useTelemetry()
  const [range, setRange] = useState('hourly')
  const meta = RANGES.find((r) => r.value === range)
  const rows = energy[range]

  const it = sum(rows, 'it')
  const cooling = sum(rows, 'cooling')
  const baseline = sum(rows, 'baseline')
  const aux = sum(rows, 'aux')
  const total = it + cooling + aux
  const pue = total / it
  const saved = baseline - cooling
  const savedPct = (saved / baseline) * 100
  const unitSuffix = ` ${meta.unit}`

  return (
    <div className="flex flex-col gap-12">
      <PageHeader
        eyebrow="Energy analytics / DC-01"
        title="Measured. Then minimised."
        description="Facility energy split by IT load, cooling and auxiliary systems, with optimized cooling compared against the facility's pre-THERMOGUARD baseline."
        actions={<SegmentedControl label="Time range" options={RANGES} value={range} onChange={setRange} />}
      />

      <div className="grid gap-10 border-y border-paper/10 py-10 lg:grid-cols-[1.2fr_1fr] lg:gap-16">
        <div className="flex flex-col gap-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-steel">Estimated cooling energy saved</p>
          <p className="flex items-baseline gap-3 text-[clamp(2.75rem,5.5vw,5rem)] font-semibold leading-none tracking-[-0.05em] text-electric">
            <CountUp value={saved} decimals={meta.decimals} />
            <span className="text-xl font-medium tracking-normal text-steel">{meta.unit}</span>
          </p>
          <p className="max-w-md text-pretty leading-relaxed text-steel">
            <span className="text-paper">{savedPct.toFixed(1)}% less</span> cooling energy than baseline over the last {meta.label}, while maintaining thermal safety thresholds.
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-8 self-end">
          {[
            ['IT energy', it, meta.unit, meta.decimals],
            ['Cooling energy', cooling, meta.unit, meta.decimals],
            ['Total facility', total, meta.unit, meta.decimals],
            ['Average PUE', pue, '', 3],
          ].map(([label, value, unit, decimals]) => (
            <div key={label} className="flex flex-col gap-1 border-t border-paper/15 pt-3">
              <dt className="font-mono text-[10px] uppercase tracking-[0.2em] text-steel">{label}</dt>
              <dd className="flex items-baseline gap-1 text-3xl font-semibold tracking-tight">
                <CountUp value={value} decimals={decimals} />
                {unit && <span className="text-sm font-medium text-steel">{unit}</span>}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <Panel
        title={`Baseline vs optimized cooling · ${meta.unit}`}
        action={
          <>
            <LegendItem color={COLORS.electric} label="Optimized" />
            <LegendItem color={COLORS.steel} label="Baseline" dashed />
          </>
        }
      >
        <AreaTrendChart
          data={rows}
          dataKey="cooling"
          name="Optimized"
          compareKey="baseline"
          compareName="Baseline"
          unit={unitSuffix}
          decimals={meta.decimals}
          height={300}
        />
      </Panel>

      <Reveal className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Panel
          title={`Facility energy breakdown · ${meta.unit}`}
          action={
            <>
              <LegendItem color={COLORS.cobalt} label="IT" />
              <LegendItem color={COLORS.electric} label="Cooling" />
              <LegendItem color={COLORS.steel} label="Aux" />
            </>
          }
        >
          <EnergyBreakdownChart data={rows} unit={unitSuffix} decimals={meta.decimals} />
        </Panel>
        <Panel title="Power usage effectiveness">
          <PueTrendChart data={rows} height={260} />
        </Panel>
      </Reveal>

      <Reveal>
        <Panel title="Energy share">
          <div className="flex flex-col gap-4">
            <div className="flex h-3 overflow-hidden rounded-full" aria-hidden="true">
              <span className="bg-cobalt" style={{ width: `${(it / total) * 100}%` }} />
              <span className="bg-electric" style={{ width: `${(cooling / total) * 100}%` }} />
              <span className="bg-steel" style={{ width: `${(aux / total) * 100}%` }} />
            </div>
            <dl className="grid gap-4 sm:grid-cols-3">
              {[
                ['IT load', it, 'bg-cobalt'],
                ['Cooling', cooling, 'bg-electric'],
                ['Auxiliary', aux, 'bg-steel'],
              ].map(([label, v, cls]) => (
                <div key={label} className="flex items-center gap-3">
                  <span className={`size-2.5 ${cls}`} aria-hidden="true" />
                  <dt className="text-sm text-steel">{label}</dt>
                  <dd className="ml-auto font-mono text-sm tabular-nums">{((v / total) * 100).toFixed(1)}%</dd>
                </div>
              ))}
            </dl>
          </div>
        </Panel>
      </Reveal>
    </div>
  )
}
