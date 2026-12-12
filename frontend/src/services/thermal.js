import { clamp } from './format.js'

const COOL = [22, 75, 206]
const NEUTRAL = [42, 48, 64]
const AMBER = [245, 165, 36]
const RED = [255, 59, 48]
const RAMP_LOW = [24, 30, 44]
const RAMP_HIGH = [52, 120, 255]

const mix = (a, b, t) => a.map((channel, i) => Math.round(channel + (b[i] - channel) * t))

const luminance = ([r, g, b]) => {
  const [lr, lg, lb] = [r, g, b].map((c) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
}

const toStyle = (rgb) => ({
  fill: `rgb(${rgb.join(' ')})`,
  glow: `rgb(${rgb.join(' ')} / 0.5)`,
  text: luminance(rgb) > 0.32 ? '#050609' : '#ffffff',
})

export const thermalStops = ({ warning, critical }) => [
  { at: warning - 6, rgb: COOL, label: 'Cool' },
  { at: warning - 2.5, rgb: NEUTRAL, label: 'Normal' },
  { at: warning, rgb: AMBER, label: 'Elevated' },
  { at: critical, rgb: RED, label: 'Critical' },
]

export function thermalColor(temp, thresholds) {
  const stops = thermalStops(thresholds)
  if (temp <= stops[0].at) return toStyle(stops[0].rgb)
  for (let i = 1; i < stops.length; i += 1) {
    if (temp <= stops[i].at) {
      const t = (temp - stops[i - 1].at) / (stops[i].at - stops[i - 1].at)
      return toStyle(mix(stops[i - 1].rgb, stops[i].rgb, t))
    }
  }
  return toStyle(RED)
}

export function thermalGradient(thresholds, min, max) {
  const stops = thermalStops(thresholds)
  const parts = stops.map((s) => `rgb(${s.rgb.join(' ')}) ${clamp(((s.at - min) / (max - min)) * 100, 0, 100)}%`)
  return `linear-gradient(90deg, ${parts.join(', ')})`
}

export function rampColor(value, [min, max]) {
  const t = max === min ? 0.5 : clamp((value - min) / (max - min), 0, 1)
  return toStyle(mix(RAMP_LOW, RAMP_HIGH, t))
}

export const rampGradient = `linear-gradient(90deg, rgb(${RAMP_LOW.join(' ')}), rgb(${RAMP_HIGH.join(' ')}))`
