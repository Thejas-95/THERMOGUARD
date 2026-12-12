import { ZONES } from '../../services/telemetry.js'
import { rampColor, thermalColor } from '../../services/thermal.js'

const LAYOUT = [
  { type: 'units', zone: ZONES[0] },
  { type: 'row', row: 'A' },
  { type: 'aisle', label: 'Cold aisle' },
  { type: 'row', row: 'B' },
  { type: 'aisle', label: 'Hot aisle · zone boundary', hot: true },
  { type: 'row', row: 'C' },
  { type: 'aisle', label: 'Cold aisle' },
  { type: 'row', row: 'D' },
  { type: 'units', zone: ZONES[1] },
]

const LAYER_FORMAT = {
  temperature: (r) => [r.temp.toFixed(1), '°C'],
  power: (r) => [r.power.toFixed(1), 'kW'],
  airflow: (r) => [r.airflow.toFixed(2), 'm³/s'],
}

function HeatTile({ rack, layer, thresholds, ranges, selected, onSelect }) {
  const color = layer === 'temperature' ? thermalColor(rack.temp, thresholds) : rampColor(rack[layer], ranges[layer])
  const [value, unit] = LAYER_FORMAT[layer](rack)
  return (
    <button
      type="button"
      onClick={() => onSelect(rack.id)}
      aria-pressed={selected}
      aria-label={`${rack.id}: ${rack.temp.toFixed(1)}°C, ${rack.power.toFixed(1)} kW, ${rack.airflow.toFixed(2)} m³/s, ${rack.status.toLowerCase()}`}
      className={`group relative flex h-20 min-w-0 flex-col justify-between overflow-hidden rounded-xs p-2 text-left transition-[transform,background-color,box-shadow] duration-500 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper sm:h-24 sm:p-3 xl:h-28 ${
        selected ? 'ring-2 ring-paper ring-offset-2 ring-offset-obsidian' : ''
      } ${rack.status === 'CRITICAL' && !selected ? 'heat-critical' : ''}`}
      style={{ backgroundColor: color.fill, color: color.text, boxShadow: selected ? undefined : `0 10px 32px -10px ${color.glow}` }}
    >
      <span className="flex items-center justify-between font-mono text-[10px] tracking-widest sm:text-[11px]">
        {rack.id}
        {rack.status !== 'NORMAL' && <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />}
      </span>
      <span className="truncate text-base font-bold tabular-nums tracking-tight sm:text-2xl xl:text-3xl">
        {value}
        <span className="ml-0.5 text-[10px] font-medium opacity-70 sm:text-xs">{unit}</span>
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-linear-to-t from-obsidian/30 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100"
      />
    </button>
  )
}

export function HeatmapFloor({ racks, layer, thresholds, ranges, selectedId, onSelect }) {
  const byRow = racks.reduce((acc, r) => {
    ;(acc[r.row] ??= []).push(r)
    return acc
  }, {})

  return (
    <div className="relative overflow-hidden rounded-xs border border-paper/10 bg-obsidian p-3 sm:p-6">
      <div className="tech-grid pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />
      <div className="floor-sweep pointer-events-none absolute inset-0 z-10" aria-hidden="true">
        <div className="h-px w-full bg-electric/80 shadow-[0_0_24px_4px_rgb(52_120_255_/_0.35)]" />
      </div>

      <div className="relative flex flex-col gap-2.5 sm:gap-3">
        {LAYOUT.map((item, i) => {
          if (item.type === 'units') {
            return (
              <div key={`u-${item.zone.id}`} className="flex flex-col gap-2 pl-7 sm:pl-16">
                {i > 0 || <ZoneLabel zone={item.zone.id} />}
                <div className="flex gap-2 sm:gap-3">
                  {item.zone.units.map((u) => (
                    <div
                      key={u.id}
                      className="flex flex-1 items-center justify-between gap-2 rounded-xs border border-cobalt/50 bg-cobalt/15 px-3 py-1.5 font-mono text-[10px] tracking-widest text-steel sm:text-[11px]"
                    >
                      <span className="text-paper">{u.id}</span>
                      <span className="hidden sm:inline">SUPPLY {u.supply.toFixed(1)}°C</span>
                    </div>
                  ))}
                </div>
                {i > 0 && <ZoneLabel zone={item.zone.id} />}
              </div>
            )
          }
          if (item.type === 'aisle') {
            return (
              <div key={`a-${i}`} className="flex items-center gap-3 py-1 pl-7 sm:pl-16">
                <span className={`flex-1 border-t border-dashed ${item.hot ? 'border-warn/40' : 'border-electric/30'}`} aria-hidden="true" />
                <span className={`font-mono text-[10px] uppercase tracking-[0.25em] ${item.hot ? 'text-warn/80' : 'text-steel'}`}>{item.label}</span>
                <span className={`flex-1 border-t border-dashed ${item.hot ? 'border-warn/40' : 'border-electric/30'}`} aria-hidden="true" />
              </div>
            )
          }
          return (
            <div key={item.row} className="flex items-center gap-2 sm:gap-4">
              <span className="w-5 shrink-0 font-mono text-[11px] tracking-widest text-steel sm:w-12">
                <span className="hidden sm:inline">ROW </span>
                {item.row}
              </span>
              <div className="grid flex-1 grid-cols-5 gap-1.5 sm:gap-3">
                {byRow[item.row].map((rack) => (
                  <HeatTile
                    key={rack.id}
                    rack={rack}
                    layer={layer}
                    thresholds={thresholds}
                    ranges={ranges}
                    selected={rack.id === selectedId}
                    onSelect={onSelect}
                  />
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ZoneLabel({ zone }) {
  return <p className="font-mono text-[10px] uppercase tracking-[0.25em] text-steel/70">Zone {zone}</p>
}
