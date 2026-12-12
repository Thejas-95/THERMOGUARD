import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Eye, EyeOff, KeyRound, Lock, Mail } from 'lucide-react'
import { DEMO_OPERATORS, useAuth } from '../hooks/useAuth.jsx'
import { Logo } from '../components/layout/Logo.jsx'
import { Eyebrow } from '../components/ui/primitives.jsx'

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      await login(email, password)
      navigate('/', { replace: true })
    } catch (err) {
      setError(err?.message || 'Invalid operator credentials')
    } finally {
      setSubmitting(false)
    }
  }

  const fillDemo = (op) => {
    setEmail(op.email)
    setPassword(op.password)
    setError('')
  }

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-obsidian px-4 py-12 text-paper">
      <div aria-hidden="true" className="tech-grid intro-grid pointer-events-none absolute inset-0 opacity-75" />

      <div className="page-enter relative z-10 flex w-full max-w-md flex-col gap-6">
        <div className="flex items-center justify-between">
          <Logo />
          <span className="font-mono text-[10px] uppercase tracking-[0.25em] text-steel">DC-01 · HALL 1</span>
        </div>

        <section className="rounded-xs border border-paper/10 bg-graphite/90 p-6 shadow-2xl backdrop-blur-md sm:p-8">
          <div className="flex flex-col gap-3">
            <Eyebrow>Operator access</Eyebrow>
            <h1 className="text-2xl font-extrabold uppercase tracking-tight sm:text-3xl">Enter control room</h1>
            <p className="text-sm text-steel">Sign in with your DC-01 facility credentials to access live rack telemetry and cooling controls.</p>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <label htmlFor="login-email" className="font-mono text-[11px] uppercase tracking-[0.2em] text-steel">
                Operator email
              </label>
              <div className="flex items-center gap-2.5 rounded-xs border border-paper/10 bg-obsidian px-3 py-2.5 focus-within:border-electric">
                <Mail className="size-4 shrink-0 text-steel" aria-hidden="true" />
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="username"
                  placeholder="maya.okafor@thermoguard.io"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-transparent text-sm text-paper outline-none placeholder:text-steel/50"
                />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor="login-password" className="font-mono text-[11px] uppercase tracking-[0.2em] text-steel">
                Password
              </label>
              <div className="flex items-center gap-2.5 rounded-xs border border-paper/10 bg-obsidian px-3 py-2.5 focus-within:border-electric">
                <Lock className="size-4 shrink-0 text-steel" aria-hidden="true" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="Enter password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-transparent text-sm text-paper outline-none placeholder:text-steel/50"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="text-steel transition-colors hover:text-paper"
                >
                  {showPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
                </button>
              </div>
            </div>

            {error && (
              <p role="alert" className="rounded-xs border border-crit/40 bg-crit/10 px-3 py-2 text-xs text-crit">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="group inline-flex w-full items-center justify-center gap-3 rounded-xs bg-cobalt px-6 py-3 text-sm font-bold uppercase tracking-[0.18em] text-paper transition-colors hover:bg-electric disabled:opacity-50"
            >
              {submitting ? 'Authenticating...' : 'Sign in'}
              <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
            </button>
          </form>

          <div className="mt-6 border-t border-paper/10 pt-5">
            <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-steel">
              <KeyRound className="size-3.5 text-electric" aria-hidden="true" />
              Authorized operator credentials
            </div>
            <div className="mt-3 flex flex-col gap-2">
              {DEMO_OPERATORS.map((op) => (
                <button
                  key={op.email}
                  type="button"
                  onClick={() => fillDemo(op)}
                  className="flex items-center justify-between gap-3 rounded-xs border border-paper/10 bg-obsidian/80 px-3 py-2 text-left transition-colors hover:border-electric/50"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-xs text-paper">{op.email}</span>
                    <span className="block text-[11px] text-steel">
                      {op.role} · Password: <code className="font-mono text-electric">{op.password}</code>
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[10px] uppercase tracking-widest text-electric">Use</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        <p className="text-center font-mono text-[10px] uppercase tracking-[0.22em] text-steel/70">
          THERMOGUARD · DECISION SUPPORT ONLY · DC-01
        </p>
      </div>
    </div>
  )
}

