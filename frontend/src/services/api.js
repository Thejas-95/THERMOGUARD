export const API_BASE = (import.meta.env.VITE_API_BASE || 'http://localhost:8000/api/v1').replace(/\/$/, '')

async function request(method, path, { params, body, signal } = {}) {
  const url = new URL(`${API_BASE}${path}`)
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v))
    }
  }
  const res = await fetch(url, {
    method,
    signal,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  if (!res.ok) {
    const detail = data?.detail ? (typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)) : res.statusText
    throw new Error(detail)
  }
  return data
}

export const telemetryApi = {
  getState: (params, signal) => request('GET', '/telemetry/state', { params, signal }),
  tick: (body, signal) => request('POST', '/telemetry/tick', { body, signal }),
  updateSettings: (body) => request('POST', '/telemetry/settings', { body }),
  decideRecommendation: (id, decision) => request('POST', '/telemetry/recommendations/decide', { body: { id, decision } }),
  resetRecommendations: () => request('POST', '/telemetry/recommendations/reset'),
  markAlertsRead: (body) => request('POST', '/telemetry/alerts/read', { body }),
}

