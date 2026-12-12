import { useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { History } from 'lucide-react'
import { Sidebar } from './Sidebar.jsx'
import { TopBar } from './TopBar.jsx'
import { useTelemetry } from '../../hooks/useTelemetry.jsx'
import { formatDateLong } from '../../services/format.js'

function HistoricalBanner() {
  const { isToday, selectedDate, todayKey, changeDate } = useTelemetry()
  if (isToday) return null
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-warn/30 bg-warn/10 px-4 py-2.5 text-sm md:px-6">
      <History className="size-4 text-warn" aria-hidden="true" />
      <span>
        Viewing historical telemetry for <strong className="font-semibold">{formatDateLong(selectedDate)}</strong>. Live updates are paused.
      </span>
      <button type="button" onClick={() => changeDate(todayKey)} className="ml-auto font-mono text-xs tracking-widest text-warn hover:text-paper">
        RETURN TO LIVE
      </button>
    </div>
  )
}

export function AppShell({ onReplayIntro }) {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()

  return (
    <div className="flex min-h-dvh bg-obsidian text-paper">
      <a
        href="#main"
        className="sr-only z-[60] rounded-xs bg-cobalt px-4 py-2 text-paper focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      <Sidebar
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        onToggleCollapse={() => setCollapsed((v) => !v)}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onOpenMobile={() => setMobileOpen(true)} onReplayIntro={onReplayIntro} />
        <div className="pointer-events-none sticky top-16 z-30 h-0.5" aria-hidden="true">
          <div key={location.pathname} className="route-progress h-full bg-electric" />
        </div>
        <HistoricalBanner />
        <main id="main" key={location.pathname} className="page-enter mx-auto w-full max-w-[1600px] flex-1 px-4 py-8 md:px-8 lg:px-10 lg:py-12">
          <Outlet context={{ onReplayIntro }} />
        </main>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-paper/10 px-4 py-4 font-mono text-[11px] tracking-widest text-steel md:px-8 lg:px-10">
          <span>THERMOGUARD · DECISION SUPPORT ONLY</span>
          <span>SIMULATED TELEMETRY · DC-01</span>
        </footer>
      </div>
    </div>
  )
}
