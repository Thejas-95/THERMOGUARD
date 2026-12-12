import { useCountUp } from '../../hooks/useCountUp.js'

export function CountUp({ value, decimals = 0, className = '' }) {
  const animated = useCountUp(value)
  return <span className={`tabular-nums ${className}`}>{animated.toFixed(decimals)}</span>
}
