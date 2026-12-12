export function ChartTooltip({ active, payload, label, unit = '', decimals = 1 }) {
  if (!active || !payload?.length) return null
  const rows = payload.filter((p) => p.value !== undefined && p.value !== null)
  if (!rows.length) return null
  const format = (v) => (Array.isArray(v) ? `${v[0].toFixed(decimals)}–${v[1].toFixed(decimals)}` : Number(v).toFixed(decimals))
  return (
    <div className="min-w-40 rounded-xs border border-paper/15 bg-obsidian/95 px-3 py-2.5 shadow-2xl backdrop-blur">
      <p className="font-mono text-[11px] uppercase tracking-widest text-steel">{label}</p>
      <ul className="mt-2 flex flex-col gap-1.5">
        {rows.map((p) => (
          <li key={p.name} className="flex items-center gap-2 text-sm">
            <span className="size-2 rounded-full" style={{ background: p.stroke && p.stroke !== 'none' ? p.stroke : p.color }} aria-hidden="true" />
            <span className="text-steel">{p.name}</span>
            <span className="ml-auto pl-4 font-mono tabular-nums text-paper">
              {format(p.value)}
              {unit}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
