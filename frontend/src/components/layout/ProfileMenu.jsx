import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogOut, Play, Settings } from 'lucide-react'
import { useDismiss } from '../../hooks/useDismiss.js'
import { useAuth } from '../../hooks/useAuth.jsx'

export function ProfileMenu({ onReplayIntro }) {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const navigate = useNavigate()
  const close = useCallback(() => setOpen(false), [])
  useDismiss(ref, close, open)

  const name = user?.name || 'Maya Okafor'
  const initials = user?.initials || 'MO'
  const role = user?.role || 'Facility Engineer'
  const facility = user?.facility || 'DC-01'

  const items = [
    { label: 'Settings', icon: Settings, onClick: () => navigate('/settings') },
    { label: 'Replay intro', icon: Play, onClick: onReplayIntro },
    {
      label: 'Sign out',
      icon: LogOut,
      onClick: () => {
        logout()
        navigate('/login', { replace: true })
      },
    },
  ]

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Account menu for ${name}`}
        className="flex items-center gap-3 rounded-xs p-1 transition-colors hover:bg-paper/5"
      >
        <span className="flex size-8 items-center justify-center rounded-xs bg-cobalt font-mono text-xs font-semibold text-paper">
          {initials}
        </span>
        <span className="hidden flex-col text-left leading-tight 2xl:flex">
          <span className="text-sm font-medium">{name}</span>
          <span className="text-xs text-steel">{role}</span>
        </span>
      </button>
      {open && (
        <div className="fade-in absolute right-0 top-full mt-2 w-56 overflow-hidden rounded-xs border border-paper/15 bg-graphite shadow-2xl">
          <div className="border-b border-paper/10 px-4 py-3">
            <p className="text-sm font-medium">{name}</p>
            <p className="text-xs text-steel">
              {role} · {facility}
            </p>
          </div>
          <ul className="p-1">
            {items.map(({ label, icon: Icon, onClick }) => (
              <li key={label}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false)
                    onClick()
                  }}
                  className="flex w-full items-center gap-3 rounded-xs px-3 py-2 text-sm text-steel transition-colors hover:bg-paper/5 hover:text-paper"
                >
                  <Icon className="size-4" aria-hidden="true" />
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
