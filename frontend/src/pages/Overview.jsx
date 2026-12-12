import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { useTelemetry } from "../hooks/useTelemetry.jsx";
import { CountUp } from "../components/animations/CountUp.jsx";
import { Reveal } from "../components/animations/Reveal.jsx";
import { Eyebrow, LegendItem, Panel } from "../components/ui/primitives.jsx";
import {
  AreaTrendChart,
  TemperatureTrendChart,
} from "../components/charts/Charts.jsx";
import { COLORS } from "../components/charts/chartTheme.js";
import { AlertList } from "../components/dashboard/AlertList.jsx";
import {
  ImpactValue,
  KindTag,
} from "../components/dashboard/RecommendationCard.jsx";

function HeroMetric({ label, value, decimals = 0, unit, note }) {
  return (
    <div className="flex flex-col gap-2 border-t border-paper/15 pt-4">
      <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-steel">
        {label}
      </p>
      <p className="flex items-baseline gap-2 text-[clamp(2.25rem,4.5vw,4.25rem)] font-semibold leading-none tracking-[-0.05em]">
        <CountUp value={value} decimals={decimals} />
        {unit && (
          <span className="text-lg font-medium tracking-normal text-steel">
            {unit}
          </span>
        )}
      </p>
      {note && <p className="text-sm text-steel">{note}</p>}
    </div>
  );
}

function SecondaryMetric({ label, value, decimals = 0, unit, tone = "" }) {
  return (
    <div className="flex flex-col gap-1 py-4">
      <dt className="font-mono text-[10px] uppercase tracking-[0.2em] text-steel">
        {label}
      </dt>
      <dd
        className={`flex items-baseline gap-1 text-2xl font-semibold tracking-tight ${tone}`}
      >
        <CountUp value={value} decimals={decimals} />
        {unit && <span className="text-sm font-medium text-steel">{unit}</span>}
      </dd>
    </div>
  );
}

const HEALTH_CLS = {
  NORMAL: "border-paper/10 bg-paper/5 text-paper hover:border-electric",
  WARNING: "border-warn/50 bg-warn/15 text-warn hover:border-warn",
  CRITICAL: "border-crit/60 bg-crit/20 text-crit hover:border-crit",
};

function RackHealth({ racks, metrics }) {
  const segments = [
    { key: "NORMAL", count: metrics.normalCount, cls: "bg-electric" },
    { key: "WARNING", count: metrics.warningCount, cls: "bg-warn" },
    { key: "CRITICAL", count: metrics.criticalCount, cls: "bg-crit" },
  ];
  return (
    <div className="flex flex-col gap-6">
      <div
        className="flex h-2 overflow-hidden rounded-full bg-paper/5"
        aria-hidden="true"
      >
        {segments.map((s) => (
          <span
            key={s.key}
            className={`${s.cls} transition-[width] duration-700`}
            style={{ width: `${(s.count / metrics.totalRacks) * 100}%` }}
          />
        ))}
      </div>
      <dl className="grid grid-cols-3 gap-4">
        {segments.map((s) => (
          <div key={s.key}>
            <dt className="font-mono text-[10px] tracking-[0.2em] text-steel">
              {s.key}
            </dt>
            <dd className="text-3xl font-semibold tabular-nums">{s.count}</dd>
          </div>
        ))}
      </dl>
      <ul className="grid grid-cols-5 gap-1.5" aria-label="Rack status grid">
        {racks.map((r) => (
          <li key={r.id}>
            <Link
              to={`/heatmap?rack=${r.id}`}
              aria-label={`${r.id}, ${r.temp.toFixed(1)} degrees, ${r.status.toLowerCase()}`}
              className={`flex flex-col rounded-xs border px-1.5 py-1.5 font-mono text-[10px] transition-colors ${HEALTH_CLS[r.status]}`}
            >
              <span className="text-steel">{r.id.replace("R-", "")}</span>
              <span className="tabular-nums">{r.temp.toFixed(0)}°</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Overview() {
  const {
    racks,
    metrics,
    facilityHistory,
    energy,
    alerts,
    recommendations,
    thresholds,
  } = useTelemetry();
  const topRecs = recommendations
    .filter((r) => r.kind !== "hold" && r.decision !== "dismissed")
    .slice(0, 3);

  return (
    <div className="flex flex-col gap-14 lg:gap-20">
      <header className="flex flex-col gap-10">
        <Eyebrow>Data centre operations / DC-01</Eyebrow>
        <h1 className="text-balance text-[clamp(2rem,4.5vw,4.25rem)] font-extrabold uppercase leading-[0.94] tracking-[-0.04em]">
          Cooling intelligence.
          <br />
          <span className="text-electric">Without compromising safety.</span>
        </h1>

        <div className="grid gap-8 md:grid-cols-3">
          <HeroMetric
            label="Average rack temperature"
            value={metrics.avgTemp}
            decimals={1}
            unit="°C"
            note={`Hottest ${metrics.hottest.id} at ${metrics.hottest.temp.toFixed(1)}°C`}
          />
          <HeroMetric
            label="Facility PUE"
            value={metrics.pue}
            decimals={2}
            note="Power usage effectiveness"
          />
          <HeroMetric
            label="Energy efficiency"
            value={metrics.efficiency}
            decimals={1}
            unit="%"
            note="Cooling saved vs. baseline"
          />
        </div>

        <dl className="grid grid-cols-2 divide-paper/10 border-y border-paper/10 sm:grid-cols-3 lg:grid-cols-5 lg:divide-x [&>div]:px-0 lg:[&>div]:px-5 lg:[&>div:first-child]:pl-0">
          <SecondaryMetric label="Monitored racks" value={metrics.totalRacks} />
          <SecondaryMetric label="Active racks" value={metrics.activeRacks} />
          <SecondaryMetric
            label="IT power"
            value={metrics.itKw}
            decimals={1}
            unit="kW"
          />
          <SecondaryMetric
            label="Cooling power"
            value={metrics.coolingKw}
            decimals={1}
            unit="kW"
          />
          <SecondaryMetric
            label="Thermal alerts"
            value={metrics.alertCount}
            tone={
              metrics.criticalCount
                ? "text-crit"
                : metrics.warningCount
                  ? "text-warn"
                  : ""
            }
          />
        </dl>
      </header>

      <Reveal>
        <Panel
          title="Facility temperature · 24 hours"
          action={
            <>
              <LegendItem color={COLORS.electric} label="Average" />
              <LegendItem color={COLORS.paper} label="Peak" dashed />
            </>
          }
        >
          <TemperatureTrendChart
            data={facilityHistory}
            thresholds={thresholds}
            height={300}
          />
        </Panel>
      </Reveal>

      <Reveal className="grid gap-6 lg:grid-cols-2">
        <Panel title="IT power consumption · kW">
          <AreaTrendChart
            data={energy.hourly}
            dataKey="it"
            name="IT load"
            unit=" kW"
            color={COLORS.cobalt}
          />
        </Panel>
        <Panel
          title="Cooling energy · kW"
          action={
            <>
              <LegendItem color={COLORS.electric} label="Optimized" />
              <LegendItem color={COLORS.steel} label="Baseline" dashed />
            </>
          }
        >
          <AreaTrendChart
            data={energy.hourly}
            dataKey="cooling"
            name="Optimized"
            unit=" kW"
            compareKey="baseline"
            compareName="Baseline"
          />
        </Panel>
      </Reveal>

      <Reveal className="grid gap-6 xl:grid-cols-3">
        <Panel
          title="Rack health"
          action={
            <Link
              to="/racks"
              className="inline-flex items-center gap-1 text-electric hover:text-paper"
            >
              All racks <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          }
        >
          <RackHealth racks={racks} metrics={metrics} />
        </Panel>
        <Panel
          title="Recent alerts"
          action={<span className="font-mono text-xs">{alerts.length}</span>}
        >
          <AlertList alerts={alerts} limit={5} />
        </Panel>
        <Panel
          title="AI recommendations"
          action={
            <Link
              to="/cooling"
              className="inline-flex items-center gap-1 text-electric hover:text-paper"
            >
              Review <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          }
        >
          <ul className="-my-2 flex flex-col">
            {topRecs.map((rec) => (
              <li
                key={rec.id}
                className="flex flex-col gap-2 border-b border-paper/5 py-3 last:border-0"
              >
                <div className="flex items-center justify-between gap-3">
                  <KindTag kind={rec.kind} />
                  <ImpactValue kw={rec.impactKw} className="text-sm" />
                </div>
                <p className="text-sm font-medium leading-snug">{rec.action}</p>
                <p className="text-xs text-steel">{rec.safety.label}</p>
              </li>
            ))}
            {!topRecs.length && (
              <li className="py-3 text-sm text-steel">
                No open recommendations.
              </li>
            )}
          </ul>
        </Panel>
      </Reveal>
    </div>
  );
}
