// Thin client for the THERMOGUARD API. Every value shown in the UI comes from these calls.

export const API_BASE = (import.meta.env.VITE_API_BASE || "http://localhost:8000/api/v1").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function request(method, path, { params, body } = {}) {
  const url = new URL(API_BASE + path);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);
    }
  }
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new ApiError(`Cannot reach the API at ${API_BASE}`, 0, null);
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const detail = data && data.detail ? (typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail)) : res.statusText;
    throw new ApiError(detail, res.status, data);
  }
  return data;
}

export const api = {
  health: () => request("GET", "/health"),
  meta: () => request("GET", "/meta"),
  overview: (range) => request("GET", "/overview", { params: { range } }),
  racks: (params) => request("GET", "/racks", { params }),
  rack: (id, range) => request("GET", `/racks/${encodeURIComponent(id)}`, { params: { range } }),
  heatmap: (timestamp) => request("GET", "/heatmap", { params: { timestamp } }),
  predictions: () => request("GET", "/predictions"),
  prediction: (id) => request("GET", `/predictions/${encodeURIComponent(id)}`),
  recommendations: (params) => request("GET", "/recommendations", { params }),
  acknowledge: (id) => request("POST", `/recommendations/${encodeURIComponent(id)}/acknowledge`),
  dismiss: (id) => request("POST", `/recommendations/${encodeURIComponent(id)}/dismiss`),
  optimizationSummary: () => request("GET", "/optimization/summary"),
  energy: (range) => request("GET", "/energy", { params: { range } }),
  alerts: (params) => request("GET", "/alerts", { params }),
  unreadCount: () => request("GET", "/alerts/unread-count"),
  markRead: (ids) => request("POST", "/alerts/read", { body: ids ? { ids } : {} }),
  assistantStatus: () => request("GET", "/assistant/status"),
  ask: (question, rack_id) => request("POST", "/assistant/ask", { body: { question, rack_id: rack_id || null } }),
};

/** Subscribe to SSE; `onIngest` fires only when the backend ingests new real data. */
export function subscribe(onIngest, onState) {
  if (!("EventSource" in window)) return () => {};
  let es;
  let closed = false;
  const open = () => {
    es = new EventSource(API_BASE + "/stream");
    es.onopen = () => onState?.("connected");
    es.onerror = () => onState?.("reconnecting");
    es.addEventListener("data_ingested", (ev) => onIngest(JSON.parse(ev.data)));
  };
  open();
  return () => {
    closed = true;
    es?.close();
  };
}
