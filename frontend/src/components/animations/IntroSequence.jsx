import { useEffect, useRef, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { useReducedMotion } from '../../hooks/useReducedMotion.js'

const WORD = 'THERMOGUARD'
const STEP_TIMES = [200, 950, 1500, 2050, 2450, 3400]
const FINAL_STEP = STEP_TIMES.length

export function IntroSequence({ exiting, onEnter, onExited }) {
  const reduced = useReducedMotion()
  const [step, setStep] = useState(0)
  const enterRef = useRef(null)
  const visibleStep = reduced ? FINAL_STEP : step

  useEffect(() => {
    if (reduced) return undefined
    const timers = STEP_TIMES.map((ms, i) => window.setTimeout(() => setStep(i + 1), ms))
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [reduced])

  useEffect(() => {
    if (visibleStep >= FINAL_STEP && !exiting) enterRef.current?.focus({ preventScroll: true })
  }, [visibleStep, exiting])

  useEffect(() => {
    if (!exiting) return undefined
    const t = window.setTimeout(onExited, reduced ? 0 : 700)
    return () => window.clearTimeout(t)
  }, [exiting, onExited, reduced])

  const ready = visibleStep >= FINAL_STEP

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="THERMOGUARD introduction"
      className={`fixed inset-0 z-[100] overflow-hidden bg-obsidian transition-[opacity,transform] duration-700 ease-out ${
        exiting ? 'pointer-events-none scale-[1.04] opacity-0' : 'opacity-100'
      }`}
    >
      <div
        aria-hidden="true"
        className={`tech-grid intro-grid absolute inset-0 transition-opacity duration-[1400ms] ${
          visibleStep >= 3 ? 'opacity-100' : 'opacity-0'
        }`}
      />
      {visibleStep >= 1 && !reduced && (
        <div aria-hidden="true" className="intro-scan absolute inset-x-0 top-0 h-px bg-electric" />
      )}

      <div
        className={`absolute inset-x-5 top-5 flex items-center justify-between font-mono text-[11px] tracking-[0.25em] text-steel transition-opacity duration-700 md:inset-x-8 md:top-7 ${
          visibleStep >= 3 ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <span aria-hidden="true">TG / DC-01 / v4.2</span>
      </div>
      <button
        type="button"
        onClick={onEnter}
        className="absolute right-5 top-4 z-10 inline-flex items-center gap-2 rounded-xs px-2 py-1 font-mono text-[11px] tracking-[0.25em] text-steel transition-colors hover:text-paper focus-visible:outline-2 focus-visible:outline-electric md:right-8 md:top-6"
      >
        SKIP INTRO
        <ArrowRight className="size-3.5" aria-hidden="true" />
      </button>

      <div className="relative flex h-full flex-col items-center justify-center gap-8 px-6 text-center">
        <h1
          aria-label={WORD}
          className="flex overflow-hidden pb-1 text-[clamp(2.6rem,12.5vw,11.5rem)] font-extrabold leading-[0.95] tracking-[-0.045em]"
        >
          {WORD.split('').map((char, i) => (
            <span
              key={`${char}-${i}`}
              aria-hidden="true"
              className={`${visibleStep >= 2 ? 'intro-letter' : 'opacity-0'} ${i >= 6 ? 'text-electric' : 'text-paper'}`}
              style={{ animationDelay: `${i * 45}ms` }}
            >
              {char}
            </span>
          ))}
        </h1>

        <p
          className={`font-mono text-[11px] tracking-[0.45em] text-steel transition-all duration-700 sm:text-sm ${
            visibleStep >= 4 ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'
          }`}
        >
          INTELLIGENT DATA CENTRE COOLING
        </p>

        <div
          role="status"
          aria-live="polite"
          className={`flex w-64 flex-col gap-2 transition-opacity duration-500 ${visibleStep >= 5 ? 'opacity-100' : 'opacity-0'}`}
        >
          <div className="flex justify-between font-mono text-[10px] tracking-[0.25em] text-steel">
            <span>{ready ? 'SYSTEM READY' : 'INITIALIZING SENSORS'}</span>
            <span>{ready ? '20/20' : '··'}</span>
          </div>
          <div className="h-px w-full bg-paper/10">
            <div className={`h-full origin-left bg-electric ${visibleStep >= 5 ? 'intro-progress' : 'scale-x-0'}`} />
          </div>
        </div>

        <button
          ref={enterRef}
          type="button"
          onClick={onEnter}
          tabIndex={ready ? 0 : -1}
          aria-hidden={!ready}
          className={`group inline-flex items-center gap-4 rounded-xs bg-cobalt px-8 py-4 text-sm font-bold tracking-[0.2em] text-paper transition-all duration-500 hover:bg-electric focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-electric ${
            ready ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-3 opacity-0'
          }`}
        >
          ENTER CONTROL ROOM
          <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
