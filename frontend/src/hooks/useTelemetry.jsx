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

function readStoredReadAlertIds() {
  try {
    const raw = JSON.parse(localStorage.getItem('tg-read-alert-ids') || '[]')
    if (Array.isArray(raw)) return new Set(raw.filter((x) => typeof x === 'string'))
  } catch {
    /* ignore storage errors */
  }
  return new Set()
}

function readStoredRecStatus() {
  try {
    const raw = JSON.parse(localStorage.getItem('tg-rec-status') || '{}')
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw
  } catch {
    /* ignore storage errors */
  }
  return {}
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
  const [recommendationStatus, setRecommendationStatus] = useState(readStoredRecStatus)
  const [readAlertIds, setReadAlertIds] = useState(readStoredReadAlertIds)
  const [backendConnected, setBackendConnected] = useState(false)

  const isToday = selectedDate === todayKey
  const isLive = liveEnabled && isToday
  const endHour = isToday ? sessionHour : 23
  const inFlightTick = useRef(false)
  const backendConnectedRef = useRef(false)
  const fallbackRandRef = useRef(mulberry32(Date.now() >>> 0))

  const syncStateFromBackend = useCallback(
    (signal) =>
      telemetryApi
        .getState({ date: selectedDate, today: todayKey, hour: sessionHour }, signal, 10000)
        .then((data) => {
          if (!data) return
          backendConnectedRef.current = true
          setBackendConnected(true)
          if (Array.isArray(data.racks) && data.racks.length) {
            setRawRacks(data.racks)
          }
          if (data.lastUpdated) setLastUpdated(data.lastUpdated)
          if (data.recommendationStatus && Object.keys(data.recommendationStatus).length) {
            setRecommendationStatus((prev) => {
              const merged = { ...data.recommendationStatus, ...prev }
              try {
                localStorage.setItem('tg-rec-status', JSON.stringify(merged))
              } catch {
                /* ignore */
              }
              return merged
            })
          }
          if (Array.isArray(data.readAlertIds) && data.readAlertIds.length) {
            setReadAlertIds((prev) => {
              const merged = new Set([...prev, ...data.readAlertIds])
              try {
                localStorage.setItem('tg-read-alert-ids', JSON.stringify([...merged]))
              } catch {
                /* ignore */
              }
              return merged
            })
          }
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
          backendConnectedRef.current = false
          setBackendConnected(false)
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedDate, todayKey, sessionHour],
  )

  // Initial sync with backend telemetry engine, plus periodic wake-up probe if disconnected
  useEffect(() => {
    const controller = new AbortController()
    syncStateFromBackend(controller.signal)
    const probeId = window.setInterval(() => {
      if (!backendConnectedRef.current) {
        syncStateFromBackend(controller.signal)
      }
    }, 15000)
    return () => {
      controller.abort()
      window.clearInterval(probeId)
    }
  }, [syncStateFromBackend])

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
          .then(() => {
            backendConnectedRef.current = true
            setBackendConnected(true)
          })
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
        .then(() => {
          backendConnectedRef.current = true
          setBackendConnected(true)
        })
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
        .then(() => {
          backendConnectedRef.current = true
          setBackendConnected(true)
        })
        .catch(() => {})
    },
    [selectedDate, todayKey, sessionHour],
  )

  useEffect(() => {
    if (!isLive) return undefined
    const tickTimeout = Math.min(1400, Math.max(800, refreshMs - 250))
    const runLocalTick = () => {
      setRawRacks((prev) => tickRacks(prev, fallbackRandRef.current))
      setLastUpdated(Date.now())
    }
    const id = window.setInterval(() => {
      if (!backendConnectedRef.current) {
        runLocalTick()
        return
      }
      if (inFlightTick.current) {
        runLocalTick()
        return
      }
      inFlightTick.current = true
      telemetryApi
        .tick({ date: selectedDate, today: todayKey, hour: sessionHour }, tickTimeout)
        .then((data) => {
          backendConnectedRef.current = true
          setBackendConnected(true)
          if (Array.isArray(data?.racks) && data.racks.length) {
            setRawRacks(data.racks)
          }
          setLastUpdated(data?.lastUpdated ?? Date.now())
        })
        .catch(() => {
          backendConnectedRef.current = false
          setBackendConnected(false)
          runLocalTick()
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
      try {
        localStorage.setItem('tg-rec-status', JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next
    })
    telemetryApi.decideRecommendation(id, decision).catch(() => {})
  }, [])

  const resetRecommendations = useCallback(() => {
    setRecommendationStatus({})
    try {
      localStorage.setItem('tg-rec-status', '{}')
    } catch {
      /* ignore */
    }
    telemetryApi.resetRecommendations().catch(() => {})
  }, [])

  const markAlertRead = useCallback((id) => {
    setReadAlertIds((prev) => {
      const next = new Set(prev).add(id)
      try {
        localStorage.setItem('tg-read-alert-ids', JSON.stringify([...next]))
      } catch {
        /* ignore */
      }
      return next
    })
    telemetryApi.markAlertsRead({ id }).catch(() => {})
  }, [])

  const markAllAlertsRead = useCallback(() => {
    const ids = alerts.map((a) => a.id)
    setReadAlertIds((prev) => {
      const next = new Set([...prev, ...ids])
      try {
        localStorage.setItem('tg-read-alert-ids', JSON.stringify([...next]))
      } catch {
        /* ignore */
      }
      return next
    })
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
