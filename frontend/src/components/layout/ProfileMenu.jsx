import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Play, Settings } from 'lucide-react'
import { useDismiss } from '../../hooks/useDismiss.js'

export function ProfileMenu({ onReplayIntro }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const navigate = useNavigate()
  const close = useCallback(() => setOpen(false), [])
  useDismiss(ref, close, open)

  const items = [
    { label: 'Settings', icon: Settings, onClick: () => navigate('/settings') },
    { label: 'Replay intro', icon: Play, onClick: onReplayIntro },
  ]

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label="Account menu for Maya Okafor"
        className="flex items-center gap-3 rounded-xs p-1 transition-colors hover:bg-paper/5"
      >
        <span className="flex size-8 items-center justify-center rounded-xs bg-cobalt font-mono text-xs font-semibold text-paper">MO</span>
        <span className="hidden flex-col text-left leading-tight 2xl:flex">
          <span className="text-sm font-medium">Maya Okafor</span>
          <span className="text-xs text-steel">Facility Engineer</span>
        </span>
      </button>
      {open && (
        <div className="fade-in absolute right-0 top-full mt-2 w-56 overflow-hidden rounded-xs border border-paper/15 bg-graphite shadow-2xl">
          <div className="border-b border-paper/10 px-4 py-3">
            <p className="text-sm font-medium">Maya Okafor</p>
            <p className="text-xs text-steel">Facility Engineer · DC-01</p>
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
