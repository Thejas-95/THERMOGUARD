import { rampGradient, thermalGradient, thermalStops } from '../../services/thermal.js'

export function HeatmapLegend({ layer, thresholds, ranges }) {
  if (layer === 'temperature') {
    const stops = thermalStops(thresholds)
    const min = stops[0].at
    const max = stops[stops.length - 1].at
    return (
      <div className="flex w-full max-w-md flex-col gap-2">
        <div className="h-2 rounded-full" style={{ background: thermalGradient(thresholds, min, max) }} aria-hidden="true" />
        <div className="flex justify-between font-mono text-[10px] uppercase tracking-widest text-steel">
          {stops.map((s) => (
            <span key={s.label} className="flex flex-col items-center first:items-start last:items-end">
              <span className="text-paper">{s.at.toFixed(1)}°</span>
              {s.label}
            </span>
          ))}
        </div>
      </div>
    )
  }
  const [min, max] = ranges[layer]
  const unit = layer === 'power' ? 'kW' : 'm³/s'
  const decimals = layer === 'power' ? 1 : 2
  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      <div className="h-2 rounded-full" style={{ background: rampGradient }} aria-hidden="true" />
      <div className="flex justify-between font-mono text-[10px] uppercase tracking-widest text-steel">
        <span>
          <span className="text-paper">{min.toFixed(decimals)}</span> {unit} · Low
        </span>
        <span>
          High · <span className="text-paper">{max.toFixed(decimals)}</span> {unit}
        </span>
      </div>
    </div>
  )
}
