import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell } from 'lucide-react'
import { useTelemetry } from '../../hooks/useTelemetry.jsx'
import { useDismiss } from '../../hooks/useDismiss.js'
import { StatusDot } from '../ui/primitives.jsx'
import { formatTime, relativeTime } from '../../services/format.js'

export function NotificationMenu() {
  const { alerts, readAlertIds, markAlertRead, markAllAlertsRead, isToday } = useTelemetry()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const navigate = useNavigate()
  const close = useCallback(() => setOpen(false), [])
  useDismiss(ref, close, open)

  const unread = alerts.filter((a) => !readAlertIds.has(a.id)).length

  const openAlert = (alert) => {
    markAlertRead(alert.id)
    setOpen(false)
    navigate(alert.rackId ? `/heatmap?rack=${alert.rackId}` : '/cooling')
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Notifications, ${unread} unread`}
        className="relative rounded-xs p-2 text-steel transition-colors hover:bg-paper/5 hover:text-paper"
      >
        <Bell className="size-5" aria-hidden="true" />
        {unread > 0 && (
          <span className="absolute right-1 top-1 flex size-4 items-center justify-center rounded-full bg-crit font-mono text-[9px] font-semibold text-paper">
            {unread}
          </span>
        )}
      </button>

      {open && (
        <div className="fade-in absolute right-0 top-full mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xs border border-paper/15 bg-graphite shadow-2xl">
          <div className="flex items-center justify-between border-b border-paper/10 px-4 py-3">
            <p className="font-mono text-[11px] tracking-[0.2em] text-steel">NOTIFICATIONS</p>
            <button
              type="button"
              onClick={markAllAlertsRead}
              disabled={unread === 0}
              className="text-xs text-electric hover:text-paper disabled:text-steel/50"
            >
              Mark all read
            </button>
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {alerts.map((alert) => {
              const isUnread = !readAlertIds.has(alert.id)
              return (
                <li key={alert.id} className="border-b border-paper/5 last:border-0">
                  <button
                    type="button"
                    onClick={() => openAlert(alert)}
                    className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-paper/5"
                  >
                    <StatusDot status={alert.severity} className="mt-1.5" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className={`text-sm ${isUnread ? 'font-semibold text-paper' : 'text-steel'}`}>{alert.title}</span>
                      <span className="text-xs text-steel">{alert.detail}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-steel">
                      {isToday ? relativeTime(alert.time) : formatTime(alert.time)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
