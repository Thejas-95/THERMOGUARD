export const pad = (n) => String(n).padStart(2, '0')

export const round = (value, decimals = 1) => {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

export const toDateKey = (date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

export const parseDateKey = (key) => new Date(`${key}T12:00:00`)

export const formatDateLong = (key) =>
  parseDateKey(key).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })

export const formatClock = (date) =>
  date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

export const formatTime = (ms) =>
  new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

export const relativeTime = (ms, now = Date.now()) => {
  const minutes = Math.max(0, Math.round((now - ms) / 60000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  return `${hours}h ${minutes % 60}m ago`
}

export const signed = (value, decimals = 1) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(decimals)}`

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
