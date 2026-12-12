export const COLORS = {
  cobalt: '#164BCE',
  electric: '#3478FF',
  paper: '#FFFFFF',
  steel: '#A8B0C0',
  warn: '#F5A524',
  crit: '#FF3B30',
  graphite: '#11141C',
}

export const AXIS = {
  tick: { fill: COLORS.steel, fontSize: 11, fontFamily: 'JetBrains Mono, monospace' },
  tickLine: false,
  axisLine: false,
}

export const GRID = { stroke: 'rgba(255,255,255,0.06)', vertical: false }

export const CURSOR = { stroke: 'rgba(255,255,255,0.18)', strokeWidth: 1 }

export const safeId = (id) => id.replace(/[^a-zA-Z0-9_-]/g, '')
