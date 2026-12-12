import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from './useReducedMotion.js'

export function useCountUp(target, duration = 1100) {
  const reduced = useReducedMotion()
  const [value, setValue] = useState(reduced ? target : 0)
  const fromRef = useRef(reduced ? target : 0)

  useEffect(() => {
    if (reduced) {
      fromRef.current = target
      setValue(target)
      return undefined
    }
    const from = fromRef.current
    const start = performance.now()
    let frame
    const step = (now) => {
      const progress = Math.min(1, (now - start) / duration)
      const eased = 1 - (1 - progress) ** 3
      const next = from + (target - from) * eased
      fromRef.current = next
      setValue(next)
      if (progress < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [target, duration, reduced])

  return value
}
