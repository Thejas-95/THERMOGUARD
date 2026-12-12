import { useEffect, useRef } from 'react'
import { RackDetail } from './RackDetail.jsx'

export function RackDrawer({ rack, onClose }) {
  const panelRef = useRef(null)
  const open = Boolean(rack)

  useEffect(() => {
    if (!open) return undefined
    const previous = document.activeElement
    panelRef.current?.querySelector('button')?.focus()
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      previous?.focus?.()
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50">
      <div className="fade-in absolute inset-0 bg-obsidian/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rack-drawer-title"
        className="drawer-in absolute inset-y-0 right-0 w-full overflow-y-auto border-l border-paper/10 bg-graphite p-6 shadow-2xl sm:max-w-lg md:p-8"
      >
        <RackDetail rack={rack} onClose={onClose} titleId="rack-drawer-title" />
      </div>
    </div>
  )
}
