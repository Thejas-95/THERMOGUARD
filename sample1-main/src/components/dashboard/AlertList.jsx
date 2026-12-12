import { Link } from 'react-router-dom'
import { CircleCheck, OctagonAlert, TriangleAlert } from 'lucide-react'
import { useTelemetry } from '../../hooks/useTelemetry.jsx'
import { formatTime, relativeTime } from '../../services/format.js'

const ICONS = {
  CRITICAL: { icon: OctagonAlert, cls: 'text-crit' },
  WARNING: { icon: TriangleAlert, cls: 'text-warn' },
  NORMAL: { icon: CircleCheck, cls: 'text-electric' },
}

export function AlertList({ alerts, limit }) {
  const { isToday } = useTelemetry()
  const items = limit ? alerts.slice(0, limit) : alerts
  if (!items.length) return <p className="text-sm text-steel">No active alerts.</p>
  return (
    <ul className="-my-2 flex flex-col">
      {items.map((alert) => {
        const { icon: Icon, cls } = ICONS[alert.severity]
        return (
          <li key={alert.id} className="border-b border-paper/5 last:border-0">
            <Link
              to={alert.rackId ? `/heatmap?rack=${alert.rackId}` : '/cooling'}
              className="group flex items-start gap-4 py-3 transition-colors hover:text-paper"
            >
              <Icon className={`mt-0.5 size-4 shrink-0 ${cls}`} aria-hidden="true" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-medium group-hover:underline group-hover:underline-offset-4">{alert.title}</span>
                <span className="text-xs text-steel">{alert.detail}</span>
              </span>
              <span className="shrink-0 font-mono text-[11px] text-steel">{isToday ? relativeTime(alert.time) : formatTime(alert.time)}</span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
