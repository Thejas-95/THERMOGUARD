import { useEffect } from 'react'

export function useDismiss(ref, onDismiss, active) {
  useEffect(() => {
    if (!active) return undefined
    const handlePointer = (event) => {
      if (ref.current && !ref.current.contains(event.target)) onDismiss()
    }
    const handleKey = (event) => {
      if (event.key === 'Escape') onDismiss()
    }
    document.addEventListener('pointerdown', handlePointer)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('pointerdown', handlePointer)
      document.removeEventListener('keydown', handleKey)
    }
  }, [ref, onDismiss, active])
}
