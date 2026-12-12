import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { telemetryApi } from '../services/api.js'

const STORAGE_KEY = 'tg-auth-session'

export const DEMO_OPERATORS = [
  {
    email: 'maya.okafor@thermoguard.io',
    password: 'Thermo@2026',
    name: 'Maya Okafor',
    initials: 'MO',
    role: 'Facility Engineer',
    facility: 'DC-01',
  },
  {
    email: 'admin@thermoguard.io',
    password: 'Admin@2026',
    name: 'System Admin',
    initials: 'SA',
    role: 'Operations Lead',
    facility: 'DC-01',
  },
]

const AuthContext = createContext(null)

function readStoredSession() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    if (raw?.user?.email && raw?.token) return raw
  } catch {
    /* ignore */
  }
  return null
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readStoredSession)

  const login = useCallback(async (email, password) => {
    const normalized = String(email || '').trim().toLowerCase()
    try {
      const data = await telemetryApi.login(normalized, password)
      const next = { user: data.user, token: data.token }
      setSession(next)
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next.user
    } catch (err) {
      // If the backend rejects with 401/invalid credentials, propagate the error
      if (err?.message && /invalid/i.test(err.message)) {
        throw err
      }
      // If the backend is cold-starting/unreachable, validate against known operator credentials
      const match = DEMO_OPERATORS.find((op) => op.email === normalized && op.password === password)
      if (!match) {
        throw new Error('Invalid operator credentials')
      }
      const next = {
        user: {
          email: match.email,
          name: match.name,
          initials: match.initials,
          role: match.role,
          facility: match.facility,
        },
        token: `local-${Date.now()}`,
      }
      setSession(next)
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next.user
    }
  }, [])

  const logout = useCallback(() => {
    setSession(null)
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      /* ignore */
    }
  }, [])

  const value = useMemo(
    () => ({
      user: session?.user ?? null,
      token: session?.token ?? null,
      isAuthenticated: Boolean(session?.user),
      login,
      logout,
    }),
    [session, login, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}

