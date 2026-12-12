export function LogoMark({ className = 'size-7' }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect x="6" y="6" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" />
      <rect x="2" y="15" width="28" height="2" className="fill-electric" />
    </svg>
  )
}

export function Logo({ compact = false }) {
  return (
    <span className="flex items-center gap-3 text-paper">
      <LogoMark className="size-7 shrink-0" />
      <span className={`text-[15px] font-extrabold tracking-[-0.02em] ${compact ? 'lg:sr-only' : ''}`}>
        THERMO<span className="text-electric">GUARD</span>
      </span>
    </span>
  )
}
