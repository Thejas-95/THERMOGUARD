import { useId } from 'react'
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ChartTooltip } from './ChartTooltip.jsx'
import { AXIS, COLORS, CURSOR, GRID, safeId } from './chartTheme.js'

const MARGIN = { top: 10, right: 8, left: -14, bottom: 0 }

function Gradient({ id, color, opacity = 0.35 }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor={color} stopOpacity={opacity} />
      <stop offset="100%" stopColor={color} stopOpacity={0} />
    </linearGradient>
  )
}

const thresholdLabel = (value, color) => ({
  value,
  fill: color,
  fontSize: 10,
  fontFamily: 'JetBrains Mono, monospace',
  position: 'insideTopRight',
})

const tempDomain = (values, thresholds, includeCritical = false) => {
  const top = Math.max(...values, includeCritical ? thresholds.critical : thresholds.warning)
  return [Math.floor(Math.min(...values) - 1), Math.ceil(top + 1)]
}

export function TemperatureTrendChart({ data, thresholds, height = 280 }) {
  const gid = safeId(useId())
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={MARGIN}>
        <defs>
          <Gradient id={gid} color={COLORS.electric} />
        </defs>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="label" {...AXIS} interval={3} />
        <YAxis {...AXIS} domain={tempDomain(data.flatMap((d) => [d.avg, d.max]), thresholds, true)} width={48} />
        <Tooltip content={<ChartTooltip unit="°C" />} cursor={CURSOR} />
        <ReferenceLine y={thresholds.warning} stroke={COLORS.warn} strokeDasharray="4 4" strokeOpacity={0.7} label={thresholdLabel('WARNING', COLORS.warn)} />
        <ReferenceLine y={thresholds.critical} stroke={COLORS.crit} strokeDasharray="4 4" strokeOpacity={0.7} label={thresholdLabel('CRITICAL', COLORS.crit)} />
        <Area type="monotone" dataKey="avg" name="Average" stroke={COLORS.electric} strokeWidth={2} fill={`url(#${gid})`} animationDuration={700} />
        <Line type="monotone" dataKey="max" name="Peak rack" stroke={COLORS.paper} strokeWidth={1.5} strokeDasharray="3 4" dot={false} animationDuration={700} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

export function AreaTrendChart({ data, dataKey, name, unit, color = COLORS.electric, compareKey, compareName, height = 220, decimals = 1 }) {
  const gid = safeId(useId())
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={MARGIN}>
        <defs>
          <Gradient id={gid} color={color} />
        </defs>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="label" {...AXIS} interval={Math.max(0, Math.floor(data.length / 6) - 1)} />
        <YAxis {...AXIS} domain={['auto', 'auto']} width={48} />
        <Tooltip content={<ChartTooltip unit={unit} decimals={decimals} />} cursor={CURSOR} />
        {compareKey && (
          <Line type="monotone" dataKey={compareKey} name={compareName} stroke={COLORS.steel} strokeWidth={1.5} strokeDasharray="4 4" dot={false} animationDuration={700} />
        )}
        <Area type="monotone" dataKey={dataKey} name={name} stroke={color} strokeWidth={2} fill={`url(#${gid})`} animationDuration={700} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

export function RackHistoryChart({ history, thresholds, status, height = 200 }) {
  const gid = safeId(useId())
  const color = status === 'CRITICAL' ? COLORS.crit : status === 'WARNING' ? COLORS.warn : COLORS.electric
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={history} margin={MARGIN}>
        <defs>
          <Gradient id={gid} color={color} />
        </defs>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="label" {...AXIS} interval={5} />
        <YAxis {...AXIS} domain={tempDomain(history.map((h) => h.temp), thresholds)} width={44} />
        <Tooltip content={<ChartTooltip unit="°C" />} cursor={CURSOR} />
        <ReferenceLine y={thresholds.warning} stroke={COLORS.warn} strokeDasharray="4 4" strokeOpacity={0.6} />
        <ReferenceLine y={thresholds.critical} stroke={COLORS.crit} strokeDasharray="4 4" strokeOpacity={0.6} />
        <Area type="monotone" dataKey="temp" name="Temperature" stroke={color} strokeWidth={2} fill={`url(#${gid})`} animationDuration={600} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

export function PredictionChart({ series, thresholds, height = 300 }) {
  const values = series.flatMap((p) => [p.actual, ...(p.band ?? [])]).filter((v) => typeof v === 'number')
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={series} margin={MARGIN}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="label" {...AXIS} interval={3} />
        <YAxis {...AXIS} domain={tempDomain(values, thresholds, true)} width={48} />
        <Tooltip content={<ChartTooltip unit="°C" />} cursor={CURSOR} />
        <ReferenceLine x="Now" stroke={COLORS.paper} strokeOpacity={0.35} label={thresholdLabel('NOW', COLORS.paper)} />
        <ReferenceLine y={thresholds.warning} stroke={COLORS.warn} strokeDasharray="4 4" strokeOpacity={0.7} label={thresholdLabel('WARNING', COLORS.warn)} />
        <ReferenceLine y={thresholds.critical} stroke={COLORS.crit} strokeDasharray="4 4" strokeOpacity={0.7} label={thresholdLabel('CRITICAL', COLORS.crit)} />
        <Area type="monotone" dataKey="band" name="Confidence" stroke="none" fill={COLORS.electric} fillOpacity={0.16} animationDuration={600} />
        <Line type="monotone" dataKey="actual" name="Observed" stroke={COLORS.paper} strokeWidth={2} dot={false} connectNulls={false} animationDuration={600} />
        <Line type="monotone" dataKey="predicted" name="Predicted" stroke={COLORS.electric} strokeWidth={2} strokeDasharray="6 4" dot={false} connectNulls={false} animationDuration={600} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

export function EnergyBreakdownChart({ data, unit, height = 260, decimals = 1 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={MARGIN} barCategoryGap="22%">
        <CartesianGrid {...GRID} />
        <XAxis dataKey="label" {...AXIS} interval={Math.max(0, Math.floor(data.length / 6) - 1)} />
        <YAxis {...AXIS} width={48} />
        <Tooltip content={<ChartTooltip unit={unit} decimals={decimals} />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
        <Bar dataKey="it" name="IT load" stackId="e" fill={COLORS.cobalt} animationDuration={700} />
        <Bar dataKey="cooling" name="Cooling" stackId="e" fill={COLORS.electric} animationDuration={700} />
        <Bar dataKey="aux" name="Auxiliary" stackId="e" fill={COLORS.steel} radius={[2, 2, 0, 0]} animationDuration={700} />
      </BarChart>
    </ResponsiveContainer>
  )
}

export function PueTrendChart({ data, height = 220 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={MARGIN}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="label" {...AXIS} interval={Math.max(0, Math.floor(data.length / 6) - 1)} />
        <YAxis {...AXIS} domain={['dataMin - 0.02', 'dataMax + 0.02']} tickFormatter={(v) => v.toFixed(2)} width={48} />
        <Tooltip content={<ChartTooltip decimals={3} />} cursor={CURSOR} />
        <Line type="monotone" dataKey="pue" name="PUE" stroke={COLORS.paper} strokeWidth={2} dot={false} animationDuration={700} />
      </LineChart>
    </ResponsiveContainer>
  )
}
