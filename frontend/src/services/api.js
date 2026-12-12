export const API_BASE = (import.meta.env.VITE_API_BASE || 'http://localhost:8000/api/v1').replace(/\/$/, '')

async function request(method, path, { params, body, signal, timeoutMs } = {}) {
  const url = new URL(`${API_BASE}${path}`)
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v))
    }
  }
  const controller = new AbortController()
  const timer = timeoutMs ? window.setTimeout(() => controller.abort(), timeoutMs) : null
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', () => controller.abort(), { once: true })
  }
  try {
    const res = await fetch(url, {
      method,
      signal: controller.signal,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    const data = text ? JSON.parse(text) : null
    if (!res.ok) {
      const detail = data?.detail ? (typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)) : res.statusText
      const err = new Error(detail)
      err.status = res.status
      throw err
    }
    return data
  } finally {
    if (timer) window.clearTimeout(timer)
  }
}

export const telemetryApi = {
  getState: (params, signal, timeoutMs = 8000) => request('GET', '/telemetry/state', { params, signal, timeoutMs }),
  tick: (body, timeoutMs = 1500) => request('POST', '/telemetry/tick', { body, timeoutMs }),
  updateSettings: (body, timeoutMs = 5000) => request('POST', '/telemetry/settings', { body, timeoutMs }),
  decideRecommendation: (id, decision) => request('POST', '/telemetry/recommendations/decide', { body: { id, decision }, timeoutMs: 5000 }),
  resetRecommendations: () => request('POST', '/telemetry/recommendations/reset', { timeoutMs: 5000 }),
  markAlertsRead: (body) => request('POST', '/telemetry/alerts/read', { body, timeoutMs: 5000 }),
  login: (email, password, timeoutMs = 3000) => request('POST', '/auth/login', { body: { email, password }, timeoutMs }),
}
