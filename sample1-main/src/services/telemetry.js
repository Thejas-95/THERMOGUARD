import { pad, parseDateKey, round } from './format.js'

export const DEFAULT_THRESHOLDS = { warning: 27, critical: 32 }
export const COOLING_RATIO = 0.38
export const BASELINE_COOLING_RATIO = 0.44
export const AUX_RATIO = 0.06
export const HORIZONS = [15, 30, 60]

export const ZONES = [
  { id: 'North', rows: ['A', 'B'], units: [{ id: 'CRAH-N1', supply: 18.0 }, { id: 'CRAH-N2', supply: 18.2 }] },
  { id: 'South', rows: ['C', 'D'], units: [{ id: 'CRAH-S1', supply: 17.4 }, { id: 'CRAH-S2', supply: 17.6 }] },
]

const ROW_ZONE = { A: 'North', B: 'North', C: 'South', D: 'South' }

// row, base temperature (°C), power (kW), airflow (m³/s), drift (°C per 10 minutes)
const RACK_PROFILES = [
  ['A', 21.4, 6.2, 0.78, 0.02],
  ['A', 22.1, 6.8, 0.82, -0.03],
  ['A', 23.0, 7.4, 0.88, 0.04],
  ['A', 22.6, 7.1, 0.85, 0.01],
  ['A', 21.8, 6.5, 0.8, -0.02],
  ['B', 23.4, 8.1, 0.95, 0.03],
  ['B', 24.1, 8.6, 0.98, 0.05],
  ['B', 24.6, 9.0, 1.02, 0.06],
  ['B', 24.9, 9.6, 1.05, 0.12],
  ['B', 23.6, 8.2, 0.96, 0.02],
  ['C', 25.4, 9.4, 1.08, 0.04],
  ['C', 27.6, 11.2, 1.12, 0.22],
  ['C', 28.4, 11.8, 1.1, 0.3],
  ['C', 33.1, 13.6, 0.94, 0.35],
  ['C', 26.8, 10.1, 1.14, 0.12],
  ['D', 22.9, 7.3, 0.9, 0.01],
  ['D', 23.5, 7.6, 0.92, -0.02],
  ['D', 24.8, 8.4, 0.98, 0.05],
  ['D', 29.2, 12.2, 1.06, 0.28],
  ['D', 23.1, 7.5, 0.91, 0.0],
]

export function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hashString(value) {
  let h = 2166136261
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export const classify = (temp, { warning, critical }) =>
  temp >= critical ? 'CRITICAL' : temp >= warning ? 'WARNING' : 'NORMAL'

export const sanitizeThresholds = ({ warning, critical }) => {
  const w = Math.min(30, Math.max(22, Number(warning)))
  const c = Math.min(38, Math.max(w + 2, Number(critical)))
  return { warning: round(w, 1), critical: round(c, 1) }
}

const diurnalPhase = (hour) => Math.sin(((hour - 9) / 24) * Math.PI * 2)

function buildHistory(current, drift, rand, endHour) {
  return Array.from({ length: 24 }, (_, i) => {
    const hoursAgo = 23 - i
    const hour = (endHour - hoursAgo + 24) % 24
    const diurnal = 0.7 * (diurnalPhase(hour) - diurnalPhase(endHour))
    const rise = drift * 6 * Math.min(hoursAgo, 6) * 0.35
    const noise = hoursAgo === 0 ? 0 : (rand() - 0.5) * 0.5
    return { label: `${pad(hour)}:00`, temp: round(current + diurnal - rise + noise, 1) }
  })
}

export function createInitialRacks(dateKey, endHour) {
  const rand = mulberry32(hashString(dateKey))
  const dayOffset = (rand() - 0.5) * 0.6
  return RACK_PROFILES.map(([row, base, power, airflow, drift], i) => {
    const rackBase = round(base + dayOffset + (rand() - 0.5) * 0.3, 1)
    return {
      id: `R-${pad(i + 1)}`,
      row,
      zone: ROW_ZONE[row],
      position: (i % 5) + 1,
      base: rackBase,
      temp: rackBase,
      basePower: power,
      power,
      baseAirflow: airflow,
      airflow,
      drift,
      history: buildHistory(rackBase, drift, rand, endHour),
    }
  })
}

export function tickRacks(racks, rand) {
  return racks.map((rack) => {
    const temp = round(rack.temp + (rack.base - rack.temp) * 0.18 + (rand() - 0.5) * 0.32, 1)
    const history = rack.history.slice()
    history[history.length - 1] = { ...history[history.length - 1], temp }
    return {
      ...rack,
      temp,
      power: round(rack.basePower * (1 + (rand() - 0.5) * 0.03), 1),
      airflow: round(rack.baseAirflow * (1 + (rand() - 0.5) * 0.02), 2),
      history,
    }
  })
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export const predictAt = (rack, minutes) => round(rack.temp + rack.drift * (minutes / 10), 1)

export function deriveRacks(racks, thresholds) {
  const expectedRatio = median(racks.map((r) => r.airflow / r.power))
  const rowStats = {}
  racks.forEach((r) => {
    rowStats[r.row] ??= { temp: 0, power: 0, count: 0 }
    rowStats[r.row].temp += r.temp
    rowStats[r.row].power += r.power
    rowStats[r.row].count += 1
  })

  return racks.map((r) => {
    const stats = rowStats[r.row]
    const rowTemp = stats.temp / stats.count
    const rowPower = stats.power / stats.count
    const expectedAirflow = r.power * expectedRatio
    const pred15 = predictAt(r, 15)
    const pred30 = predictAt(r, 30)
    const pred60 = predictAt(r, 60)
    return {
      ...r,
      status: classify(r.temp, thresholds),
      pred15,
      pred30,
      pred60,
      risk: classify(pred60, thresholds),
      riseRate: round(r.drift * 6, 2),
      expectedAirflow: round(expectedAirflow, 2),
      airflowDeviation: (r.airflow - expectedAirflow) / expectedAirflow,
      rowDelta: round(r.temp - rowTemp, 1),
      powerDelta: (r.power - rowPower) / rowPower,
    }
  })
}

export function minutesToCross(rack, threshold) {
  if (rack.temp >= threshold || rack.drift <= 0) return null
  return Math.round(((threshold - rack.temp) / rack.drift) * 10)
}

export function explainRisk(rack, thresholds) {
  const reasons = []
  const toCritical = minutesToCross(rack, thresholds.critical)
  const toWarning = minutesToCross(rack, thresholds.warning)

  if (rack.temp >= thresholds.critical) {
    reasons.push(`Current temperature of ${rack.temp.toFixed(1)}°C is above the ${thresholds.critical}°C critical threshold.`)
  } else if (toCritical !== null && toCritical <= 60) {
    reasons.push(`Projected to cross the ${thresholds.critical}°C critical threshold in about ${toCritical} minutes.`)
  } else if (rack.temp >= thresholds.warning) {
    reasons.push(`Operating at ${rack.temp.toFixed(1)}°C, inside the warning band (${thresholds.warning}–${thresholds.critical}°C).`)
  } else if (toWarning !== null && toWarning <= 60) {
    reasons.push(`Currently normal, but projected to reach the ${thresholds.warning}°C warning threshold in about ${toWarning} minutes.`)
  }
  if (rack.riseRate >= 0.6) {
    reasons.push(`Temperature is rising at ${rack.riseRate.toFixed(1)}°C per hour.`)
  }
  if (rack.airflowDeviation <= -0.12) {
    reasons.push(
      `Airflow of ${rack.airflow.toFixed(2)} m³/s is ${Math.round(Math.abs(rack.airflowDeviation) * 100)}% below the expected ${rack.expectedAirflow.toFixed(2)} m³/s for its ${rack.power.toFixed(1)} kW load.`,
    )
  }
  if (rack.powerDelta >= 0.15) {
    reasons.push(`Power draw is ${Math.round(rack.powerDelta * 100)}% above the Row ${rack.row} average.`)
  }
  if (!reasons.length) reasons.push('Temperature, airflow and power are within expected ranges.')
  return reasons
}

export function detectAnomalies(racks) {
  const anomalies = []
  racks.forEach((r) => {
    if (r.airflowDeviation <= -0.12) {
      anomalies.push({
        id: `${r.id}-airflow`,
        rackId: r.id,
        type: 'Airflow deficit',
        severity: r.airflowDeviation <= -0.3 || r.status === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
        detail: `${Math.round(Math.abs(r.airflowDeviation) * 100)}% below expected airflow for a ${r.power.toFixed(1)} kW load. Possible tile obstruction or containment leak.`,
      })
    }
    if (r.riseRate >= 1.2) {
      anomalies.push({
        id: `${r.id}-rise`,
        rackId: r.id,
        type: 'Rapid temperature rise',
        severity: r.riseRate >= 2 ? 'CRITICAL' : 'WARNING',
        detail: `Rising ${r.riseRate.toFixed(1)}°C/h against a facility norm below 0.3°C/h.`,
      })
    }
    if (r.rowDelta >= 3) {
      anomalies.push({
        id: `${r.id}-outlier`,
        rackId: r.id,
        type: 'Thermal outlier',
        severity: r.rowDelta >= 5 ? 'CRITICAL' : 'WARNING',
        detail: `${r.rowDelta.toFixed(1)}°C hotter than the Row ${r.row} average.`,
      })
    }
  })
  const weight = { CRITICAL: 0, WARNING: 1 }
  return anomalies.sort((a, b) => weight[a.severity] - weight[b.severity])
}

export function buildPredictionSeries(rack) {
  const points = []
  for (let m = -60; m <= 60; m += 5) {
    const label = m === 0 ? 'Now' : m < 0 ? `${m}m` : `+${m}m`
    const trend = rack.temp + rack.drift * (m / 10)
    if (m < 0) {
      const wobble = Math.sin((m + rack.position * 7) * 0.7) * 0.18
      points.push({ label, actual: round(trend + wobble, 1) })
    } else if (m === 0) {
      points.push({ label, actual: rack.temp, predicted: rack.temp, band: [rack.temp, rack.temp] })
    } else {
      const confidence = 0.15 + m * 0.012
      points.push({ label, predicted: round(trend, 1), band: [round(trend - confidence, 1), round(trend + confidence, 1)] })
    }
  }
  return points
}

export function buildZoneSafety(racks, thresholds) {
  return ZONES.map((zone) => {
    const zoneRacks = racks.filter((r) => r.zone === zone.id)
    const maxTemp = Math.max(...zoneRacks.map((r) => r.temp))
    const maxPred60 = Math.max(...zoneRacks.map((r) => r.pred60))
    const warning = zoneRacks.filter((r) => r.status === 'WARNING').length
    const critical = zoneRacks.filter((r) => r.status === 'CRITICAL').length
    const atRisk = zoneRacks.filter((r) => r.status === 'NORMAL' && r.risk !== 'NORMAL').length
    const margin = round(thresholds.warning - maxPred60, 1)
    const reductionAllowed = warning === 0 && critical === 0 && atRisk === 0 && margin >= 0.8
    return {
      ...zone,
      racks: zoneRacks,
      maxTemp: round(maxTemp, 1),
      maxPred60: round(maxPred60, 1),
      warning,
      critical,
      atRisk,
      margin,
      reductionAllowed,
      coolingKw: round(zoneRacks.reduce((s, r) => s + r.power, 0) * COOLING_RATIO, 1),
    }
  })
}

export function buildRecommendations(racks, thresholds) {
  const recs = []
  const zones = buildZoneSafety(racks, thresholds)

  racks
    .filter((r) => r.status === 'CRITICAL')
    .forEach((r) => {
      recs.push({
        id: `airflow-${r.id}`,
        kind: 'increase',
        action: `Increase targeted airflow to ${r.id} and inspect containment`,
        target: `${r.id} · Row ${r.row} · Zone ${r.zone}`,
        reason: `${r.temp.toFixed(1)}°C exceeds the ${thresholds.critical}°C critical threshold. Airflow is ${Math.round(Math.abs(Math.min(0, r.airflowDeviation)) * 100)}% below expected for its ${r.power.toFixed(1)} kW load.`,
        impactKw: round(r.power * 0.15, 1),
        safety: {
          level: 'priority',
          label: 'Safety priority',
          text: `Additional cooling is required. ${r.id} is ${(r.temp - thresholds.critical).toFixed(1)}°C above the critical threshold.`,
        },
      })
    })

  const rising = racks.filter((r) => r.status !== 'CRITICAL' && (r.status === 'WARNING' || r.risk !== 'NORMAL'))
  if (rising.length) {
    const ids = rising.map((r) => r.id)
    recs.push({
      id: `rebalance-${ids.join('-')}`,
      kind: 'increase',
      action: `Rebalance perforated floor tiles toward ${ids.join(', ')}`,
      target: `Rows ${[...new Set(rising.map((r) => r.row))].join(', ')}`,
      reason: `${rising.length} rack${rising.length > 1 ? 's are' : ' is'} in or projected to enter the warning band within 60 minutes. Highest projection: ${Math.max(...rising.map((r) => r.pred60)).toFixed(1)}°C.`,
      impactKw: round(rising.length * 0.4, 1),
      safety: {
        level: 'required',
        label: 'Required for safety',
        text: 'Redirecting cold-aisle supply keeps projected temperatures below the critical threshold.',
      },
    })
  }

  zones.forEach((zone) => {
    if (zone.reductionAllowed) {
      recs.push({
        id: `setpoint-${zone.id}`,
        kind: 'reduce',
        action: `Raise CRAH supply air setpoint in Zone ${zone.id} by 1°C`,
        target: `Zone ${zone.id} · ${zone.units.map((u) => u.id).join(', ')}`,
        reason: `All ${zone.racks.length} racks are NORMAL. The highest 60-minute projection is ${zone.maxPred60.toFixed(1)}°C, ${zone.margin.toFixed(1)}°C below the warning threshold.`,
        impactKw: -round(zone.coolingKw * 0.06, 1),
        safety: {
          level: 'safe',
          label: 'Within safe margin',
          text: `A ${zone.margin.toFixed(1)}°C margin to the warning threshold is maintained. Re-evaluate if any rack exceeds ${(thresholds.warning - 1).toFixed(1)}°C.`,
        },
      })
      zone.rows.forEach((row, idx) => {
        const rowRacks = zone.racks.filter((r) => r.row === row)
        const rowMax = Math.max(...rowRacks.map((r) => r.pred60))
        if (rowMax <= thresholds.warning - 3) {
          const unit = zone.units[idx]
          recs.push({
            id: `fan-${unit.id}`,
            kind: 'reduce',
            action: `Reduce fan speed on ${unit.id} by 10%`,
            target: `Row ${row} · ${unit.id}`,
            reason: `Row ${row} is over-cooled. Every rack is at least ${(thresholds.warning - rowMax).toFixed(1)}°C below the warning threshold at the 60-minute horizon.`,
            impactKw: -round(rowRacks.reduce((s, r) => s + r.power, 0) * COOLING_RATIO * 0.09, 1),
            safety: {
              level: 'safe',
              label: 'Within safe margin',
              text: 'Fan reduction stays within design airflow for current IT load.',
            },
          })
        }
      })
    } else {
      const parts = []
      if (zone.critical) parts.push(`${zone.critical} critical`)
      if (zone.warning) parts.push(`${zone.warning} warning`)
      if (zone.atRisk) parts.push(`${zone.atRisk} projected at risk`)
      recs.push({
        id: `hold-${zone.id}`,
        kind: 'hold',
        action: `Hold current cooling in Zone ${zone.id}`,
        target: `Zone ${zone.id} · ${zone.units.map((u) => u.id).join(', ')}`,
        reason: `${parts.length ? parts.join(', ') : 'Insufficient thermal margin'} — cooling reduction is blocked while unsafe or rising conditions are present.`,
        impactKw: 0,
        safety: {
          level: 'hold',
          label: 'Reduction blocked',
          text: 'Equipment safety takes precedence over energy savings.',
        },
      })
    }
  })

  return recs
}

export function coolingObservation(rack, thresholds) {
  if (rack.temp >= thresholds.critical) return { label: 'Under-cooled — immediate attention', tone: 'crit' }
  if (rack.status === 'WARNING' || rack.risk !== 'NORMAL') return { label: 'Insufficient thermal margin', tone: 'warn' }
  if (rack.temp <= thresholds.warning - 5) return { label: 'Over-cooled — excess capacity', tone: 'electric' }
  return { label: 'Balanced', tone: 'steel' }
}

export function computeMetrics(racks) {
  const itKw = racks.reduce((s, r) => s + r.power, 0)
  const coolingKw = itKw * COOLING_RATIO
  const auxKw = itKw * AUX_RATIO
  const baselineCoolingKw = itKw * BASELINE_COOLING_RATIO
  const hottest = racks.reduce((a, b) => (b.temp > a.temp ? b : a))
  const coolest = racks.reduce((a, b) => (b.temp < a.temp ? b : a))
  const warningCount = racks.filter((r) => r.status === 'WARNING').length
  const criticalCount = racks.filter((r) => r.status === 'CRITICAL').length
  return {
    totalRacks: racks.length,
    activeRacks: racks.filter((r) => r.power > 0.5).length,
    avgTemp: round(racks.reduce((s, r) => s + r.temp, 0) / racks.length, 1),
    hottest,
    coolest,
    itKw: round(itKw, 1),
    coolingKw: round(coolingKw, 1),
    auxKw: round(auxKw, 1),
    baselineCoolingKw: round(baselineCoolingKw, 1),
    pue: round((itKw + coolingKw + auxKw) / itKw, 2),
    efficiency: round(((baselineCoolingKw - coolingKw) / baselineCoolingKw) * 100, 1),
    warningCount,
    criticalCount,
    normalCount: racks.length - warningCount - criticalCount,
    alertCount: warningCount + criticalCount,
    totalAirflow: round(racks.reduce((s, r) => s + r.airflow, 0), 2),
  }
}

export function buildFacilityHistory(racks) {
  return racks[0].history.map((point, i) => {
    const temps = racks.map((r) => r.history[i].temp)
    return {
      label: point.label,
      avg: round(temps.reduce((s, t) => s + t, 0) / temps.length, 1),
      max: round(Math.max(...temps), 1),
    }
  })
}

export function buildEnergy(dateKey, itKw, endHour) {
  const rand = mulberry32(hashString(`energy-${dateKey}`))
  const hourly = Array.from({ length: 24 }, (_, i) => {
    const hour = (endHour - (23 - i) + 24) % 24
    const load = 0.93 + 0.05 * Math.sin(((hour - 8) / 24) * Math.PI * 2) + (rand() - 0.5) * 0.02
    const it = itKw * load
    const ambient = 1 + 0.1 * Math.sin(((hour - 9) / 24) * Math.PI * 2)
    const baseline = it * BASELINE_COOLING_RATIO * ambient
    const cooling = it * COOLING_RATIO * ambient * (1 + (rand() - 0.5) * 0.02)
    const aux = it * AUX_RATIO
    return {
      label: `${pad(hour)}:00`,
      it: round(it, 1),
      cooling: round(cooling, 1),
      baseline: round(baseline, 1),
      aux: round(aux, 1),
      pue: round((it + cooling + aux) / it, 3),
    }
  })

  const end = parseDateKey(dateKey)
  const daily = Array.from({ length: 30 }, (_, i) => {
    const date = new Date(end)
    date.setDate(end.getDate() - (29 - i))
    const load = 0.95 + rand() * 0.06
    const it = (itKw * 24 * load) / 1000
    const ambient = 1 + 0.08 * Math.sin(i / 4.5)
    const baseline = it * BASELINE_COOLING_RATIO * ambient
    const cooling = it * COOLING_RATIO * ambient * (0.98 + rand() * 0.04)
    const aux = it * AUX_RATIO
    return {
      label: date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
      it: round(it, 2),
      cooling: round(cooling, 2),
      baseline: round(baseline, 2),
      aux: round(aux, 2),
      pue: round((it + cooling + aux) / it, 3),
    }
  })

  return { hourly, daily }
}

export function buildAlerts(racks, referenceTime) {
  const live = racks
    .filter((r) => r.status !== 'NORMAL')
    .sort((a, b) => b.temp - a.temp)
    .map((r, i) => ({
      id: `${r.id}-${r.status}`,
      severity: r.status,
      rackId: r.id,
      title: r.status === 'CRITICAL' ? `${r.id} above critical threshold` : `${r.id} temperature elevated`,
      detail: `${r.temp.toFixed(1)}°C · ${r.power.toFixed(1)} kW · Row ${r.row}`,
      time: referenceTime - (i * 6 + 2) * 60000,
    }))

  const log = [
    {
      id: 'crah-s1-filter',
      severity: 'WARNING',
      title: 'CRAH-S1 filter pressure elevated',
      detail: 'Differential pressure 182 Pa · limit 200 Pa',
      time: referenceTime - 38 * 60000,
    },
    {
      id: 'row-c-airflow',
      severity: 'WARNING',
      rackId: 'R-14',
      title: 'Airflow deficit detected on Row C',
      detail: 'Perforated tile output 18% below design',
      time: referenceTime - 52 * 60000,
    },
    {
      id: 'r07-normal',
      severity: 'NORMAL',
      rackId: 'R-07',
      title: 'R-07 returned to normal range',
      detail: 'Stabilised after workload migration',
      time: referenceTime - 71 * 60000,
    },
  ]

  return [...live, ...log].sort((a, b) => b.time - a.time)
}
