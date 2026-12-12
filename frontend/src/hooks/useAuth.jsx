import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { telemetryApi } from '../services/api.js'

const STORAGE_KEY = 'tg-auth-session'

const OFFLINE_OPERATOR_HASHES = {
  '270c8ccde7f9db07ffc5da1ae1d00776c49da916ff78ef720a0c0a58803c3d71': {
    name: 'Maya Okafor',
    initials: 'MO',
    role: 'Facility Engineer',
    facility: 'DC-01',
  },
  '40068da01b2c64b810f0ca2d380c56b1e9653c2afa9db0fbc4f16765cd00a841': {
    name: 'System Admin',
    initials: 'SA',
    role: 'Operations Lead',
    facility: 'DC-01',
  },
}

const AuthContext = createContext(null)

async function sha256Hex(text) {
  if (globalThis.crypto?.subtle) {
    const bytes = new TextEncoder().encode(text)
    const buf = await globalThis.crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
  }
  throw new Error('Authentication service unavailable')
}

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
    const pw = String(password || '').trim()
    try {
      const data = await telemetryApi.login(normalized, pw)
      const next = { user: data.user, token: data.token }
      setSession(next)
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next.user
    } catch (err) {
      if (err?.status === 401) {
        throw new Error('Invalid operator credentials')
      }
      // Backend cold-starting/unreachable: verify via SHA-256 digest without storing plaintext credentials
      const digest = await sha256Hex(`${normalized}:${pw}`)
      const profile = OFFLINE_OPERATOR_HASHES[digest]
      if (!profile) {
        throw new Error('Invalid operator credentials')
      }
      const next = {
        user: { email: normalized, ...profile },
        token: `session-${Date.now()}`,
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
