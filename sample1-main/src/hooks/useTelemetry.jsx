import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import {
  DEFAULT_THRESHOLDS,
  buildAlerts,
  buildEnergy,
  buildFacilityHistory,
  buildRecommendations,
  buildZoneSafety,
  computeMetrics,
  createInitialRacks,
  deriveRacks,
  mulberry32,
  sanitizeThresholds,
  tickRacks,
} from '../services/telemetry.js'
import { parseDateKey, toDateKey } from '../services/format.js'

const TelemetryContext = createContext(null)

export function TelemetryProvider({ children }) {
  const [sessionStart] = useState(() => Date.now())
  const todayKey = useMemo(() => toDateKey(new Date(sessionStart)), [sessionStart])
  const sessionHour = new Date(sessionStart).getHours()

  const [selectedDate, setSelectedDate] = useState(todayKey)
  const [thresholds, setThresholdsState] = useState(DEFAULT_THRESHOLDS)
  const [liveEnabled, setLiveEnabled] = useState(true)
  const [refreshMs, setRefreshMs] = useState(4000)
  const [rawRacks, setRawRacks] = useState(() => createInitialRacks(todayKey, sessionHour))
  const [lastUpdated, setLastUpdated] = useState(sessionStart)
  const [recommendationStatus, setRecommendationStatus] = useState({})
  const [readAlertIds, setReadAlertIds] = useState(() => new Set())

  const isToday = selectedDate === todayKey
  const isLive = liveEnabled && isToday
  const endHour = isToday ? sessionHour : 23

  const changeDate = useCallback(
    (dateKey) => {
      if (!dateKey || dateKey > todayKey) return
      setSelectedDate(dateKey)
      setRawRacks(createInitialRacks(dateKey, dateKey === todayKey ? sessionHour : 23))
      setLastUpdated(Date.now())
    },
    [todayKey, sessionHour],
  )

  const setThresholds = useCallback((next) => {
    setThresholdsState((prev) => sanitizeThresholds({ ...prev, ...next }))
  }, [])

  useEffect(() => {
    if (!isLive) return undefined
    const rand = mulberry32(Date.now() >>> 0)
    const id = window.setInterval(() => {
      setRawRacks((prev) => tickRacks(prev, rand))
      setLastUpdated(Date.now())
    }, refreshMs)
    return () => window.clearInterval(id)
  }, [isLive, refreshMs])

  const racks = useMemo(() => deriveRacks(rawRacks, thresholds), [rawRacks, thresholds])
  const metrics = useMemo(() => computeMetrics(racks), [racks])
  const facilityHistory = useMemo(() => buildFacilityHistory(racks), [racks])
  const baseItKw = useMemo(() => rawRacks.reduce((s, r) => s + r.basePower, 0), [rawRacks])
  const energy = useMemo(() => buildEnergy(selectedDate, baseItKw, endHour), [selectedDate, baseItKw, endHour])
  const alertReference = isToday ? sessionStart : parseDateKey(selectedDate).getTime() + 11 * 3600000
  const alerts = useMemo(() => buildAlerts(racks, alertReference), [racks, alertReference])
  const zoneSafety = useMemo(() => buildZoneSafety(racks, thresholds), [racks, thresholds])
  const recommendations = useMemo(
    () =>
      buildRecommendations(racks, thresholds).map((rec) => ({
        ...rec,
        decision: recommendationStatus[rec.id] ?? 'pending',
      })),
    [racks, thresholds, recommendationStatus],
  )

  const decideRecommendation = useCallback((id, decision) => {
    setRecommendationStatus((prev) => {
      const next = { ...prev }
      if (decision === 'pending') delete next[id]
      else next[id] = decision
      return next
    })
  }, [])

  const resetRecommendations = useCallback(() => setRecommendationStatus({}), [])
  const markAlertRead = useCallback((id) => setReadAlertIds((prev) => new Set(prev).add(id)), [])
  const markAllAlertsRead = useCallback(() => setReadAlertIds(new Set(alerts.map((a) => a.id))), [alerts])

  const value = useMemo(
    () => ({
      racks,
      metrics,
      facilityHistory,
      energy,
      alerts,
      zoneSafety,
      recommendations,
      thresholds,
      setThresholds,
      liveEnabled,
      setLiveEnabled,
      isLive,
      isToday,
      refreshMs,
      setRefreshMs,
      selectedDate,
      todayKey,
      changeDate,
      lastUpdated,
      readAlertIds,
      markAlertRead,
      markAllAlertsRead,
      decideRecommendation,
      resetRecommendations,
    }),
    [
      racks,
      metrics,
      facilityHistory,
      energy,
      alerts,
      zoneSafety,
      recommendations,
      thresholds,
      setThresholds,
      liveEnabled,
      isLive,
      isToday,
      refreshMs,
      selectedDate,
      todayKey,
      changeDate,
      lastUpdated,
      readAlertIds,
      markAlertRead,
      markAllAlertsRead,
      decideRecommendation,
      resetRecommendations,
    ],
  )

  return <TelemetryContext.Provider value={value}>{children}</TelemetryContext.Provider>
}

export function useTelemetry() {
  const ctx = useContext(TelemetryContext)
  if (!ctx) throw new Error('useTelemetry must be used within TelemetryProvider')
  return ctx
}
