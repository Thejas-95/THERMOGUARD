import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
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
import { telemetryApi } from '../services/api.js'
import { parseDateKey, toDateKey } from '../services/format.js'

const TelemetryContext = createContext(null)

const ALLOWED_REFRESH_MS = [2000, 5000, 10000]
const DEFAULT_REFRESH_MS = 2000

function readStoredRefreshMs() {
  try {
    const raw = Number(localStorage.getItem('tg-refresh-ms'))
    if (ALLOWED_REFRESH_MS.includes(raw)) return raw
  } catch {
    /* ignore storage errors */
  }
  return DEFAULT_REFRESH_MS
}

function readStoredThresholds() {
  try {
    const raw = JSON.parse(localStorage.getItem('tg-thresholds') || 'null')
    if (raw && Number.isFinite(Number(raw.warning)) && Number.isFinite(Number(raw.critical))) {
      return sanitizeThresholds(raw)
    }
  } catch {
    /* ignore storage errors */
  }
  return DEFAULT_THRESHOLDS
}

function readStoredLiveEnabled() {
  try {
    const raw = localStorage.getItem('tg-live-enabled')
    if (raw === 'false') return false
  } catch {
    /* ignore storage errors */
  }
  return true
}

export function TelemetryProvider({ children }) {
  const [sessionStart] = useState(() => Date.now())
  const todayKey = useMemo(() => toDateKey(new Date(sessionStart)), [sessionStart])
  const sessionHour = new Date(sessionStart).getHours()

  const [selectedDate, setSelectedDate] = useState(todayKey)
  const [thresholds, setThresholdsState] = useState(readStoredThresholds)
  const [liveEnabled, setLiveEnabledState] = useState(readStoredLiveEnabled)
  const [refreshMs, setRefreshMsState] = useState(readStoredRefreshMs)
  const [rawRacks, setRawRacks] = useState(() => createInitialRacks(todayKey, sessionHour))
  const [lastUpdated, setLastUpdated] = useState(sessionStart)
  const [recommendationStatus, setRecommendationStatus] = useState({})
  const [readAlertIds, setReadAlertIds] = useState(() => new Set())
  const [backendConnected, setBackendConnected] = useState(false)

  const isToday = selectedDate === todayKey
  const isLive = liveEnabled && isToday
  const endHour = isToday ? sessionHour : 23
  const inFlightTick = useRef(false)
  const fallbackRandRef = useRef(mulberry32(Date.now() >>> 0))

  // Initial sync with backend telemetry engine
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    telemetryApi
      .getState({ date: selectedDate, today: todayKey, hour: sessionHour }, controller.signal)
      .then((data) => {
        if (!active || !data) return
        setBackendConnected(true)
        if (Array.isArray(data.racks) && data.racks.length) {
          setRawRacks(data.racks)
        }
        if (data.lastUpdated) setLastUpdated(data.lastUpdated)
        if (data.recommendationStatus) setRecommendationStatus(data.recommendationStatus)
        if (Array.isArray(data.readAlertIds)) setReadAlertIds(new Set(data.readAlertIds))
        // Keep client settings (default 2s) synced to backend if they differ
        if (
          data.refreshMs !== refreshMs ||
          data.liveEnabled !== liveEnabled ||
          data.thresholds?.warning !== thresholds.warning ||
          data.thresholds?.critical !== thresholds.critical
        ) {
          telemetryApi
            .updateSettings({
              warning: thresholds.warning,
              critical: thresholds.critical,
              liveEnabled,
              refreshMs,
              date: selectedDate,
              today: todayKey,
              hour: sessionHour,
            })
            .catch(() => {})
        }
      })
      .catch(() => {
        if (active) setBackendConnected(false)
      })
    return () => {
      active = false
      controller.abort()
    }
    // Sync when selected date changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, todayKey, sessionHour])

  const changeDate = useCallback(
    (dateKey) => {
      if (!dateKey || dateKey > todayKey) return
      setSelectedDate(dateKey)
      setRawRacks(createInitialRacks(dateKey, dateKey === todayKey ? sessionHour : 23))
      setLastUpdated(Date.now())
    },
    [todayKey, sessionHour],
  )

  const setThresholds = useCallback(
    (next) => {
      setThresholdsState((prev) => {
        const sanitized = sanitizeThresholds({ ...prev, ...next })
        try {
          localStorage.setItem('tg-thresholds', JSON.stringify(sanitized))
        } catch {
          /* ignore */
        }
        telemetryApi
          .updateSettings({
            warning: sanitized.warning,
            critical: sanitized.critical,
            date: selectedDate,
            today: todayKey,
            hour: sessionHour,
          })
          .then(() => setBackendConnected(true))
          .catch(() => {})
        return sanitized
      })
    },
    [selectedDate, todayKey, sessionHour],
  )

  const setLiveEnabled = useCallback(
    (nextVal) => {
      const next = Boolean(nextVal)
      setLiveEnabledState(next)
      try {
        localStorage.setItem('tg-live-enabled', String(next))
      } catch {
        /* ignore */
      }
      telemetryApi
        .updateSettings({
          liveEnabled: next,
          date: selectedDate,
          today: todayKey,
          hour: sessionHour,
        })
        .then(() => setBackendConnected(true))
        .catch(() => {})
    },
    [selectedDate, todayKey, sessionHour],
  )

  const setRefreshMs = useCallback(
    (ms) => {
      const next = ALLOWED_REFRESH_MS.includes(Number(ms)) ? Number(ms) : DEFAULT_REFRESH_MS
      setRefreshMsState(next)
      try {
        localStorage.setItem('tg-refresh-ms', String(next))
      } catch {
        /* ignore */
      }
      telemetryApi
        .updateSettings({
          refreshMs: next,
          date: selectedDate,
          today: todayKey,
          hour: sessionHour,
        })
        .then(() => setBackendConnected(true))
        .catch(() => {})
    },
    [selectedDate, todayKey, sessionHour],
  )

  useEffect(() => {
    if (!isLive) return undefined
    const id = window.setInterval(() => {
      if (inFlightTick.current) return
      inFlightTick.current = true
      telemetryApi
        .tick({ date: selectedDate, today: todayKey, hour: sessionHour })
        .then((data) => {
          setBackendConnected(true)
          if (Array.isArray(data?.racks) && data.racks.length) {
            setRawRacks(data.racks)
          }
          setLastUpdated(data?.lastUpdated ?? Date.now())
        })
        .catch(() => {
          // Keep temperature ticking smoothly even while backend wakes from cold start
          setBackendConnected(false)
          setRawRacks((prev) => tickRacks(prev, fallbackRandRef.current))
          setLastUpdated(Date.now())
        })
        .finally(() => {
          inFlightTick.current = false
        })
    }, refreshMs)
    return () => window.clearInterval(id)
  }, [isLive, refreshMs, selectedDate, todayKey, sessionHour])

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
    telemetryApi.decideRecommendation(id, decision).catch(() => {})
  }, [])

  const resetRecommendations = useCallback(() => {
    setRecommendationStatus({})
    telemetryApi.resetRecommendations().catch(() => {})
  }, [])

  const markAlertRead = useCallback((id) => {
    setReadAlertIds((prev) => new Set(prev).add(id))
    telemetryApi.markAlertsRead({ id }).catch(() => {})
  }, [])

  const markAllAlertsRead = useCallback(() => {
    const ids = alerts.map((a) => a.id)
    setReadAlertIds(new Set(ids))
    telemetryApi.markAlertsRead({ ids, all: true }).catch(() => {})
  }, [alerts])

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
      backendConnected,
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
      backendConnected,
    ],
  )

  return <TelemetryContext.Provider value={value}>{children}</TelemetryContext.Provider>
}

export function useTelemetry() {
  const ctx = useContext(TelemetryContext)
  if (!ctx) throw new Error('useTelemetry must be used within TelemetryProvider')
  return ctx
}
