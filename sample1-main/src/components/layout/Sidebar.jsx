import { NavLink } from 'react-router-dom'
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { NAV_ITEMS } from './navigation.js'
import { Logo } from './Logo.jsx'
import { useTelemetry } from '../../hooks/useTelemetry.jsx'

export function Sidebar({ collapsed, mobileOpen, onCloseMobile, onToggleCollapse }) {
  const { metrics, recommendations } = useTelemetry()
  const pendingRecs = recommendations.filter((r) => r.decision === 'pending' && r.kind !== 'hold').length
  const badges = { '/heatmap': metrics.alertCount, '/cooling': pendingRecs }
  const hideWhenCollapsed = collapsed ? 'lg:sr-only' : ''

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onCloseMobile}
        className={`fixed inset-0 z-40 bg-obsidian/70 backdrop-blur-sm transition-opacity duration-300 lg:hidden ${
          mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      />
      <aside
        aria-label="Primary"
        className={`fixed inset-y-0 left-0 z-50 flex w-72 shrink-0 flex-col border-r border-paper/10 bg-obsidian transition-[transform,width] duration-300 ease-out lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'lg:w-20' : 'lg:w-64'}`}
      >
        <div className={`flex h-16 shrink-0 items-center justify-between border-b border-paper/10 px-5 ${collapsed ? 'lg:justify-center lg:px-0' : ''}`}>
          <Logo compact={collapsed} />
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="rounded-xs p-1.5 text-steel hover:bg-paper/5 hover:text-paper lg:hidden"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-6">
          <p className={`px-3 pb-3 font-mono text-[11px] tracking-[0.22em] text-steel/70 ${hideWhenCollapsed}`}>CONTROL ROOM</p>
          <ul className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon
              const badge = badges[item.to]
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={onCloseMobile}
                    title={collapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      `group relative flex items-center gap-3 rounded-xs px-3 py-2.5 text-sm font-medium transition-colors ${
                        isActive ? 'bg-cobalt/15 text-paper' : 'text-steel hover:bg-paper/5 hover:text-paper'
                      } ${collapsed ? 'lg:justify-center' : ''}`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span
                          aria-hidden="true"
                          className={`absolute inset-y-2 left-0 w-0.5 bg-electric transition-opacity ${isActive ? 'opacity-100' : 'opacity-0'}`}
                        />
                        <Icon className={`size-4 shrink-0 ${isActive ? 'text-electric' : ''}`} aria-hidden="true" />
                        <span className={hideWhenCollapsed}>{item.label}</span>
                        {badge > 0 && (
                          <span
                            className={`ml-auto rounded-xs bg-paper/10 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-paper ${
                              collapsed ? 'lg:absolute lg:right-2 lg:top-1 lg:ml-0 lg:px-1' : ''
                            }`}
                          >
                            <span className="sr-only">, </span>
                            {badge}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="flex flex-col gap-3 border-t border-paper/10 p-3">
          <div className={`rounded-xs border border-paper/10 p-3 ${hideWhenCollapsed}`}>
            <p className="font-mono text-[10px] tracking-[0.22em] text-steel">FACILITY PUE</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{metrics.pue.toFixed(2)}</p>
            <p className="mt-1 text-xs text-steel">{metrics.efficiency}% cooling saved vs baseline</p>
          </div>
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden items-center gap-3 rounded-xs px-3 py-2 text-sm text-steel transition-colors hover:bg-paper/5 hover:text-paper lg:flex"
          >
            {collapsed ? (
              <PanelLeftOpen className="mx-auto size-4" aria-hidden="true" />
            ) : (
              <>
                <PanelLeftClose className="size-4" aria-hidden="true" />
                Collapse
              </>
            )}
          </button>
        </div>
      </aside>
    </>
  )
}
