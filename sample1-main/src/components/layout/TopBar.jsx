import { Menu } from 'lucide-react'
import { useTelemetry } from '../../hooks/useTelemetry.jsx'
import { useNow } from '../../hooks/useNow.js'
import { formatClock } from '../../services/format.js'
import { NotificationMenu } from './NotificationMenu.jsx'
import { ProfileMenu } from './ProfileMenu.jsx'

function FacilityStatus({ metrics }) {
  const state =
    metrics.criticalCount > 0
      ? { label: 'DEGRADED', cls: 'border-crit/40 text-crit', dot: 'bg-crit' }
      : metrics.warningCount > 0
        ? { label: 'ATTENTION', cls: 'border-warn/40 text-warn', dot: 'bg-warn' }
        : { label: 'OPERATIONAL', cls: 'border-electric/40 text-electric', dot: 'bg-electric' }
  return (
    <span className={`hidden items-center gap-2 rounded-xs border px-2 py-1 font-mono text-[10px] tracking-[0.2em] sm:inline-flex ${state.cls}`}>
      <span className={`size-1.5 rounded-full ${state.dot}`} aria-hidden="true" />
      {state.label}
    </span>
  )
}

function LiveToggle() {
  const { isLive, isToday, liveEnabled, setLiveEnabled } = useTelemetry()
  const label = !isToday ? 'HISTORICAL' : isLive ? 'LIVE' : 'PAUSED'
  return (
    <button
      type="button"
      onClick={() => setLiveEnabled(!liveEnabled)}
      disabled={!isToday}
      aria-pressed={isLive}
      aria-label={isToday ? (isLive ? 'Live monitoring on. Pause updates' : 'Live monitoring paused. Resume updates') : 'Viewing historical data'}
      className="inline-flex items-center gap-2 rounded-xs border border-paper/10 px-2.5 py-1.5 font-mono text-[11px] tracking-[0.2em] text-paper transition-colors hover:border-paper/25 disabled:cursor-not-allowed disabled:text-steel"
    >
      <span
        aria-hidden="true"
        className={`size-2 rounded-full ${isLive ? 'live-dot bg-electric' : isToday ? 'bg-steel' : 'bg-warn'}`}
      />
      {label}
    </button>
  )
}

function DateControl() {
  const { selectedDate, todayKey, changeDate } = useTelemetry()
  return (
    <label className="hidden items-center gap-2 rounded-xs border border-paper/10 px-2.5 py-1 md:inline-flex">
      <span className="sr-only">Telemetry date</span>
      <input
        type="date"
        value={selectedDate}
        max={todayKey}
        onChange={(e) => changeDate(e.target.value)}
        className="bg-transparent font-mono text-xs text-paper outline-none"
      />
    </label>
  )
}

export function TopBar({ onOpenMobile, onReplayIntro }) {
  const { metrics } = useTelemetry()
  const now = useNow(1000)

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-paper/10 bg-obsidian/85 px-4 backdrop-blur-md md:px-6">
      <button
        type="button"
        onClick={onOpenMobile}
        aria-label="Open navigation"
        className="-ml-1 rounded-xs p-2 text-steel hover:bg-paper/5 hover:text-paper lg:hidden"
      >
        <Menu className="size-5" aria-hidden="true" />
      </button>

      <div className="flex min-w-0 items-center gap-3">
        <span className="hidden font-mono text-[11px] tracking-[0.22em] text-steel sm:inline">FACILITY</span>
        <span className="font-semibold">DC-01</span>
        <FacilityStatus metrics={metrics} />
      </div>

      <div className="ml-auto flex items-center gap-2">
        <LiveToggle />
        <DateControl />
        <time className="hidden px-2 font-mono text-sm tabular-nums text-steel xl:block" dateTime={new Date(now).toISOString()}>
          {formatClock(new Date(now))}
        </time>
        <NotificationMenu />
        <ProfileMenu onReplayIntro={onReplayIntro} />
      </div>
    </header>
  )
}
