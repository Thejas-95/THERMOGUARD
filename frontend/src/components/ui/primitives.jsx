const STATUS_STYLES = {
  NORMAL: 'border-paper/15 text-steel',
  WARNING: 'border-warn/40 bg-warn/10 text-warn',
  CRITICAL: 'border-crit/40 bg-crit/10 text-crit',
}

const STATUS_DOT = {
  NORMAL: 'bg-electric',
  WARNING: 'bg-warn',
  CRITICAL: 'bg-crit',
}

export function StatusBadge({ status, label }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-xs border px-2 py-0.5 font-mono text-[11px] uppercase tracking-widest ${STATUS_STYLES[status]}`}
    >
      <span className={`size-1.5 rounded-full ${STATUS_DOT[status]}`} aria-hidden="true" />
      {label ?? status}
    </span>
  )
}

export function StatusDot({ status, className = '' }) {
  return <span className={`inline-block size-2 shrink-0 rounded-full ${STATUS_DOT[status]} ${className}`} aria-hidden="true" />
}

export function Eyebrow({ children, className = '' }) {
  return (
    <p className={`flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.22em] text-steel ${className}`}>
      <span className="size-1.5 bg-electric" aria-hidden="true" />
      {children}
    </p>
  )
}

export function PageHeader({ eyebrow, title, description, actions }) {
  return (
    <header className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
      <div className="flex max-w-4xl flex-col gap-5">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1 className="text-balance text-[clamp(1.85rem,3.6vw,3.35rem)] font-extrabold uppercase leading-[0.95] tracking-[-0.03em]">
          {title}
        </h1>
        {description && <p className="max-w-2xl text-pretty leading-relaxed text-steel">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-3">{actions}</div>}
    </header>
  )
}

export function Panel({ title, action, className = '', bodyClassName = '', children, as: Tag = 'section' }) {
  return (
    <Tag className={`flex min-w-0 flex-col rounded-xs border border-paper/10 bg-graphite/60 ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-paper/10 px-5 py-3.5">
          {title && <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-steel">{title}</h2>}
          {action && <div className="flex items-center gap-3 text-sm text-steel">{action}</div>}
        </div>
      )}
      <div className={`flex-1 p-5 ${bodyClassName}`}>{children}</div>
    </Tag>
  )
}

export function SegmentedControl({ options, value, onChange, label }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-xs border border-paper/10 bg-obsidian p-0.5">
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`rounded-xs px-3 py-1.5 font-mono text-[11px] uppercase tracking-widest transition-colors ${
              active ? 'bg-cobalt text-paper' : 'text-steel hover:text-paper'
            }`}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

export function LegendItem({ color, label, dashed = false }) {
  return (
    <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-steel">
      <span
        className="inline-block h-0.5 w-4"
        style={dashed ? { backgroundImage: `linear-gradient(90deg, ${color} 50%, transparent 50%)`, backgroundSize: '6px 2px' } : { background: color }}
        aria-hidden="true"
      />
      {label}
    </span>
  )
}

export function BigNumber({ children, unit, className = '' }) {
  return (
    <p className={`flex items-baseline gap-1.5 font-semibold tracking-[-0.04em] ${className}`}>
      {children}
      {unit && <span className="text-base font-medium tracking-normal text-steel">{unit}</span>}
    </p>
  )
}
