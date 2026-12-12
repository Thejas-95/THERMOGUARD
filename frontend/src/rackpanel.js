// Rack detail components (gauge, sparkline, drawer) modelled on the reference, fed only by API data.
import { api } from "./api.js";
import { lineChart, SERIES, THRESHOLD } from "./charts.js";
import { esc, icon, num, temp, watts, pct, ms, signed, fmtShort, fmtTime, statusChip, riskChip, recTypeChip, nullable, STATUS, toast } from "./ui.js";

/** Gauge range from the configured thresholds: [cool_below − 2, critical + 4]. */
export function gaugeRange(th) {
  return { min: th.cool_below_c - 2, max: th.critical_c + 4 };
}

export function gauge(value, th, { labels = true } = {}) {
  const { min, max } = gaugeRange(th);
  const pos = (v) => `${Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100))}%`;
  return `<div>
    <div class="gauge-track" role="img" aria-label="Temperature ${num(value, 1)} °C on a ${min}–${max} °C scale">
      <span class="gauge-tick" style="left:${pos(th.warning_c)}"></span><span class="gauge-tick" style="left:${pos(th.critical_c)}"></span>
      <span class="gauge-marker" style="left:${pos(value)}"></span>
    </div>
    ${labels ? `<div class="relative h-4 mt-1 font-mono-tg text-[10px] text-on-surface-variant">
      <span class="absolute left-0">${min}°</span>
      <span class="absolute -translate-x-1/2 text-amber-700" style="left:${pos(th.warning_c)}">W ${th.warning_c}°</span>
      <span class="absolute -translate-x-1/2 text-crit" style="left:${pos(th.critical_c)}">C ${th.critical_c}°</span>
      <span class="absolute right-0">${max}°</span></div>` : ""}
  </div>`;
}

/** Tiny inline SVG sparkline of real readings. */
export function sparkline(values, { w = 96, h = 32, color = SERIES.s1 } = {}) {
  const v = values.filter((x) => Number.isFinite(x));
  if (v.length < 2) return `<svg width="${w}" height="${h}" aria-hidden="true"></svg>`;
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const pts = v.map((y, i) => [(i / (v.length - 1)) * (w - 4) + 2, h - 3 - ((y - lo) / span) * (h - 6)]);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
    <path d="${d} L${last[0].toFixed(1)},${h} L2,${h} Z" fill="${color}" opacity="0.08"/>
    <path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3" fill="${color}" stroke="#0C0E14" stroke-width="1.5"/></svg>`;
}

/** Detail body shared by the drawer and the heatmap's inline panel. */
export function rackDetailBody(d, { th, fleet, recs }) {
  const L = d.latest;
  const fc = d.forecast;
  const h1 = fc.forecasts?.[0];
  const dTemp = Number.isFinite(fleet?.avgTemp) ? L.temperature_c - fleet.avgTemp : null;
  const dAir = Number.isFinite(fleet?.avgAirflow) && fleet.avgAirflow ? ((L.airflow_m_s - fleet.avgAirflow) / fleet.avgAirflow) * 100 : null;
  const tone = (v, bad) => (v === null ? "" : bad(v) ? "text-amber-700" : "text-on-surface");
  const row = (label, value, cls = "") => `<div class="flex justify-between py-2 border-b border-surface-container-high text-body-md"><span class="text-on-surface-variant">${label}</span><span class="font-mono-tg ${cls}">${value}</span></div>`;
  const rackRecs = (recs || []).filter((r) => r.rack_id === L.rack_id);
  return `
    <div class="grid grid-cols-3 border border-outline-variant rounded-lg divide-x divide-outline-variant">
      ${[["Temperature", num(L.temperature_c, 1), "°C", STATUS[L.status].text], ["IT power", num(L.power_consumption_w, 1), "W", ""], ["Airflow", num(L.airflow_m_s, 2), "m/s", ""]]
        .map(([l, v, u, c]) => `<div class="p-3"><div class="font-mono-tg text-[10px] tracking-[0.2em] uppercase text-on-surface-variant">${l}</div><div class="text-headline-lg ${c}">${v}<span class="text-body-sm text-on-surface-variant ml-1">${u}</span></div></div>`).join("")}
    </div>
    <div>
      <div class="font-mono-tg text-[10px] tracking-[0.2em] uppercase text-on-surface-variant mb-2">Thermal condition</div>
      ${gauge(L.temperature_c, th)}
    </div>
    <div>
      ${row("Delta vs fleet average", dTemp === null ? "—" : signed(dTemp, 1, " °C"), tone(dTemp, (v) => v > 0))}
      ${row("Airflow vs fleet average", dAir === null ? "—" : signed(dAir, 0, "%"), tone(dAir, (v) => v < 0))}
      ${row("Utilization", pct(L.server_utilization_pct))}
      ${row("Cooling power", watts(L.cooling_power_w))}
      ${row("Rate of change (OLS)", fc.available ? signed(fc.slope_c_per_h, 2, " °C/h") : `<span title="${esc(fc.reason)}">n/a</span>`, fc.slope_c_per_h > 0 ? "text-amber-700" : "")}
      ${row(`Projection +${h1 ? num(h1.horizon_hours, 0) : "?"} h`, h1 ? `${num(h1.predicted_c, 1)} °C <span class="text-on-surface-variant">(${num(h1.lower_c, 1)}–${num(h1.upper_c, 1)})</span>` : "n/a", h1 && h1.predicted_c >= th.warning_c ? "text-amber-700" : "")}
      ${row("Model expectation", d.anomaly ? nullable(d.anomaly.expected_c, temp(d.anomaly.expected_c, 2), d.anomaly.reason) : "—")}
      ${row("Residual", d.anomaly ? nullable(d.anomaly.residual_c, signed(d.anomaly.residual_c, 2, " °C"), d.anomaly.reason) : "—", d.anomaly?.is_anomaly ? "text-violet-700" : "")}
    </div>
    ${d.anomaly?.is_anomaly ? `<div class="p-3 rounded border border-violet-200 bg-violet-50/60 text-body-sm">${icon("troubleshoot", "icon-xs text-violet-700")} ${esc(d.anomaly.message)}</div>` : ""}
    <div>
      <div class="font-mono-tg text-[10px] tracking-[0.2em] uppercase text-on-surface-variant mb-1">Temperature · ${d.history.length} readings · R² ${num(fc.r_squared, 2)}</div>
      <div class="chart-box h-48"><canvas data-rack-chart></canvas></div>
    </div>
    <div class="space-y-2">
      <div class="font-mono-tg text-[10px] tracking-[0.2em] uppercase text-on-surface-variant">Recommendations for ${esc(L.rack_id)}</div>
      ${rackRecs.length ? rackRecs.map((r) => `<div class="p-3 rounded border border-outline-variant space-y-2">
          <div class="flex items-center justify-between gap-2">${recTypeChip(r.type)}<span class="text-label-sm text-on-surface-variant">${esc(r.status)}</span></div>
          <div class="text-headline-sm">${esc(r.title)}</div><p class="text-body-sm text-on-surface-variant">${esc(r.rationale)}</p>
          <div class="flex gap-2"><button class="btn-primary" data-ack="${esc(r.id)}" ${r.status !== "open" ? "disabled" : ""}>${icon("check", "icon-sm")}Acknowledge</button><button class="btn-secondary" data-dismiss="${esc(r.id)}" ${r.status === "dismissed" ? "disabled" : ""}>${icon("close", "icon-sm")}Dismiss</button></div>
        </div>`).join("") : `<p class="muted-note">No rule fires for this rack at the latest reading.</p>`}
    </div>`;
}

export function drawRackChart(root, d, th) {
  const canvas = root.querySelector("[data-rack-chart]");
  if (!canvas) return null;
  const hist = d.history;
  const fcs = d.forecast.available ? d.forecast.forecasts : [];
  const labels = [...hist.map((h) => fmtTime(h.timestamp)), ...fcs.map((f) => `${fmtTime(f.target_timestamp)}*`)];
  const n = hist.length;
  const series = [
    { label: "Measured", data: [...hist.map((h) => h.temperature_c), ...fcs.map(() => null)], color: SERIES.s1, fill: "origin", fillColor: "rgba(40,120,181,0.08)" },
  ];
  if (fcs.length) series.push({ label: "Trend forecast", data: [...Array(n - 1).fill(null), hist[n - 1].temperature_c, ...fcs.map((f) => f.predicted_c)], color: SERIES.s3, dash: [5, 4] });
  series.push({ label: `Warning ${th.warning_c} °C`, data: labels.map(() => th.warning_c), color: THRESHOLD.warning, dash: [6, 4], points: false });
  series.push({ label: `Critical ${th.critical_c} °C`, data: labels.map(() => th.critical_c), color: THRESHOLD.critical, dash: [2, 4], points: false });
  return lineChart(canvas, { labels, series, yUnit: " °C" });
}

let openDrawer = null;

/** Slide-in drawer from the right with a blurred backdrop (Esc / backdrop / × to close). */
export async function openRackDrawer(rackId, { onChange } = {}) {
  closeRackDrawer(true);
  const backdrop = document.createElement("div");
  backdrop.className = "drawer-backdrop";
  const panel = document.createElement("aside");
  panel.className = "drawer-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-label", `${rackId} details`);
  panel.innerHTML = `<div class="p-6 text-on-surface-variant flex items-center gap-2">${icon("progress_activity", "animate-spin")} Loading ${esc(rackId)}…</div>`;
  const state = { backdrop, panel, chart: null, previous: document.activeElement, overflow: document.body.style.overflow };
  document.body.append(backdrop, panel);
  document.body.style.overflow = "hidden";
  openDrawer = state;
  const onKey = (e) => e.key === "Escape" && closeRackDrawer();
  state.onKey = onKey;
  document.addEventListener("keydown", onKey);
  backdrop.addEventListener("click", () => closeRackDrawer());

  const load = async () => {
    try {
      const [d, meta, list, recs] = await Promise.all([api.rack(rackId, "all"), api.meta(), api.racks({}), api.recommendations()]);
      if (openDrawer !== state) return;
      const latest = list.racks.filter((r) => r.reporting_at_latest);
      const fleet = {
        avgTemp: latest.reduce((s, r) => s + r.temperature_c, 0) / (latest.length || 1),
        avgAirflow: latest.reduce((s, r) => s + r.airflow_m_s, 0) / (latest.length || 1),
      };
      const th = meta.thresholds;
      panel.innerHTML = `
        <div class="sticky top-0 bg-carbon/95 backdrop-blur border-b border-outline-variant px-6 py-4 flex items-start justify-between z-10">
          <div>
            <div class="font-mono-tg text-[10px] tracking-[0.25em] uppercase text-on-surface-variant">${d.row ? `Row ${esc(d.row)} · ` : ""}${d.zone ? `Zone ${esc(d.zone)} · ` : ""}Reading ${fmtShort(d.latest.timestamp)}</div>
            <h2 class="text-headline-xl mt-1">${esc(d.rack_id)}</h2>
            <div class="flex gap-2 mt-1">${statusChip(d.latest.status)}${riskChip(d.forecast.risk_level)}</div>
          </div>
          <button class="p-2 rounded hover:bg-surface-container" data-close aria-label="Close">${icon("close")}</button>
        </div>
        <div class="p-6 space-y-5">${rackDetailBody(d, { th, fleet, recs: recs.recommendations })}
          <a href="#/racks?rack=${encodeURIComponent(d.rack_id)}&view=table" class="text-primary text-body-sm font-semibold" data-close>Open full history table →</a></div>`;
      panel.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => closeRackDrawer()));
      state.chart?.destroy();
      state.chart = drawRackChart(panel, d, th);
      bindRecActions(panel, async () => { await load(); onChange?.(); });
      panel.querySelector("[data-close]")?.focus();
    } catch (e) {
      panel.innerHTML = `<div class="p-6"><button class="float-right" data-close>${icon("close")}</button><p class="text-crit">${esc(e.message)}</p></div>`;
      panel.querySelector("[data-close]").addEventListener("click", () => closeRackDrawer());
    }
  };
  await load();
}

export function closeRackDrawer(immediate = false) {
  const s = openDrawer;
  if (!s) return;
  openDrawer = null;
  document.removeEventListener("keydown", s.onKey);
  s.chart?.destroy();
  // Reference drawer unmounts at once (no exit animation), restores scrolling and focus.
  s.backdrop.remove();
  s.panel.remove();
  document.body.style.overflow = s.overflow;
  if (!immediate) s.previous?.focus?.();
}

export function bindRecActions(root, after) {
  root.querySelectorAll("[data-ack]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { await api.acknowledge(b.dataset.ack); toast("Recommendation acknowledged. No hardware was changed."); after?.(); }
    catch (e) { toast(e.message, "error"); b.disabled = false; }
  }));
  root.querySelectorAll("[data-dismiss]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { await api.dismiss(b.dataset.dismiss); toast("Recommendation dismissed."); after?.(); }
    catch (e) { toast(e.message, "error"); b.disabled = false; }
  }));
}
