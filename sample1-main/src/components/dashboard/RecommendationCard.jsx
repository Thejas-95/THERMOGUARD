import { Check, ShieldAlert, ShieldCheck, ShieldX, Undo2, X } from 'lucide-react'
import { signed } from '../../services/format.js'

export const KIND_META = {
  increase: { label: 'Increase cooling', cls: 'border-warn/40 text-warn' },
  reduce: { label: 'Reduce cooling', cls: 'border-electric/50 text-electric' },
  hold: { label: 'Hold', cls: 'border-paper/20 text-steel' },
}

const SAFETY_META = {
  priority: { icon: ShieldAlert, cls: 'text-crit' },
  required: { icon: ShieldAlert, cls: 'text-warn' },
  safe: { icon: ShieldCheck, cls: 'text-electric' },
  hold: { icon: ShieldX, cls: 'text-steel' },
}

export function KindTag({ kind }) {
  const meta = KIND_META[kind]
  return <span className={`rounded-xs border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.2em] ${meta.cls}`}>{meta.label}</span>
}

export function ImpactValue({ kw, className = '' }) {
  const tone = kw < 0 ? 'text-electric' : kw > 0 ? 'text-warn' : 'text-steel'
  return (
    <span className={`font-mono tabular-nums ${tone} ${className}`}>
      {kw === 0 ? '0.0' : signed(kw)} kW
    </span>
  )
}

export function RecommendationCard({ rec, onDecide }) {
  const safety = SAFETY_META[rec.safety.level]
  const SafetyIcon = safety.icon
  const acknowledged = rec.decision === 'acknowledged'
  const dismissed = rec.decision === 'dismissed'

  return (
    <article
      className={`flex flex-col gap-5 rounded-xs border bg-graphite/60 p-5 transition-opacity md:p-6 ${
        acknowledged ? 'border-electric/40' : 'border-paper/10'
      } ${dismissed ? 'opacity-60' : ''}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <KindTag kind={rec.kind} />
        <p className="font-mono text-[11px] uppercase tracking-widest text-steel">{rec.target}</p>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-pretty text-xl font-bold tracking-tight">{rec.action}</h3>
        <p className="text-pretty text-sm leading-relaxed text-steel">{rec.reason}</p>
      </div>

      <dl className="grid gap-4 border-t border-paper/10 pt-4 sm:grid-cols-[auto_1fr] sm:gap-8">
        <div>
          <dt className="font-mono text-[10px] uppercase tracking-[0.2em] text-steel">Energy impact</dt>
          <dd className="mt-1 text-2xl font-semibold">
            <ImpactValue kw={rec.impactKw} />
          </dd>
        </div>
        <div>
          <dt className={`flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] ${safety.cls}`}>
            <SafetyIcon className="size-3.5" aria-hidden="true" />
            {rec.safety.label}
          </dt>
          <dd className="mt-1 text-sm leading-relaxed text-steel">{rec.safety.text}</dd>
        </div>
      </dl>

      {onDecide && rec.kind !== 'hold' && (
        <div className="flex flex-wrap items-center gap-2">
          {rec.decision === 'pending' ? (
            <>
              <button
                type="button"
                onClick={() => onDecide(rec.id, 'acknowledged')}
                className="inline-flex items-center gap-2 rounded-xs bg-cobalt px-4 py-2 text-sm font-semibold text-paper transition-colors hover:bg-electric"
              >
                <Check className="size-4" aria-hidden="true" />
                Acknowledge
              </button>
              <button
                type="button"
                onClick={() => onDecide(rec.id, 'dismissed')}
                className="inline-flex items-center gap-2 rounded-xs border border-paper/15 px-4 py-2 text-sm text-steel transition-colors hover:border-paper/30 hover:text-paper"
              >
                <X className="size-4" aria-hidden="true" />
                Dismiss
              </button>
            </>
          ) : (
            <>
              <span className={`inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] ${acknowledged ? 'text-electric' : 'text-steel'}`}>
                {acknowledged ? <Check className="size-4" aria-hidden="true" /> : <X className="size-4" aria-hidden="true" />}
                {acknowledged ? 'Acknowledged — awaiting operator action' : 'Dismissed'}
              </span>
              <button
                type="button"
                onClick={() => onDecide(rec.id, 'pending')}
                className="ml-auto inline-flex items-center gap-1.5 text-sm text-steel transition-colors hover:text-paper"
              >
                <Undo2 className="size-4" aria-hidden="true" />
                Undo
              </button>
            </>
          )}
        </div>
      )}
    </article>
  )
}
