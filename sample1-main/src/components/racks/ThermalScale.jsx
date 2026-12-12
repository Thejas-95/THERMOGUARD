import { thermalGradient } from '../../services/thermal.js'
import { clamp } from '../../services/format.js'

export function ThermalScale({ temp, thresholds, showLabels = true }) {
  const min = thresholds.warning - 9
  const max = thresholds.critical + 4
  const pos = (v) => clamp(((v - min) / (max - min)) * 100, 0, 100)

  return (
    <div className="flex flex-col gap-2">
      <div
        className="relative h-1.5 rounded-full"
        style={{ background: thermalGradient(thresholds, min, max) }}
        role="meter"
        aria-label="Temperature relative to thresholds"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={temp}
      >
        {[thresholds.warning, thresholds.critical].map((t) => (
          <span key={t} className="absolute -top-1 h-3.5 w-px bg-paper/60" style={{ left: `${pos(t)}%` }} aria-hidden="true" />
        ))}
        <span
          aria-hidden="true"
          className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-obsidian bg-paper transition-[left] duration-700 ease-out"
          style={{ left: `${pos(temp)}%` }}
        />
      </div>
      {showLabels && (
        <div className="relative h-4 font-mono text-[10px] text-steel">
          <span className="absolute left-0">{min}°</span>
          <span className="absolute -translate-x-1/2 text-warn" style={{ left: `${pos(thresholds.warning)}%` }}>
            W {thresholds.warning}°
          </span>
          <span className="absolute -translate-x-1/2 text-crit" style={{ left: `${pos(thresholds.critical)}%` }}>
            C {thresholds.critical}°
          </span>
          <span className="absolute right-0">{max}°</span>
        </div>
      )}
    </div>
  )
}
