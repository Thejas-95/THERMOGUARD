import { api } from "../api.js";
import { openRackDrawer } from "../rackpanel.js";
import { lineChart, barChart, SERIES, THRESHOLD, destroyCharts } from "../charts.js";
import {
  esc, icon, num, temp, watts, kw, pct, ms, signed, fmtTs, fmtTime, fmtShort, relToAsOf, kpiCard, pageHeader, rangeTabs,
  statusChip, bandChip, riskChip, recTypeChip, alertChip, nullable, STATUS, BAND, isNum, toast,
} from "../ui.js";

let state = { range: "24h", selected: null };

function rackTile(c, selected) {
  const s = STATUS[c.status];
  const b = BAND[c.band];
  const tag = c.is_anomaly
    ? `<div class="text-[11px] text-violet-700 bg-violet-50 px-1.5 py-0.5 rounded w-fit">${icon("troubleshoot", "icon-xs")} Anomaly ${signed(c.residual_c, 1, " °C")}</div>`
    : `<div class="text-[11px] ${b.chip} px-1.5 py-0.5 rounded w-fit">${b.label} band</div>`;
  return `<button type="button" data-rack="${esc(c.rack_id)}" class="text-left p-3 rounded border ${s.border} ${c.status === "normal" ? "bg-surface" : c.status === "warning" ? "bg-amber-50/40" : "bg-red-50/40"} hover:border-primary-container hover:-translate-y-0.5 hover:shadow-md transition-all flex flex-col justify-between ${c.status === "critical" ? "crit-pulse" : ""} ${selected ? "ring-2 ring-primary-container" : ""}">
    <div class="flex justify-between items-center w-full"><span class="text-headline-sm">${esc(c.rack_id)}</span><span class="w-2.5 h-2.5 rounded-full ${s.dot}" title="${s.label}"></span></div>
    <div class="my-2"><div class="text-headline-md ${s.text}">${temp(c.temperature_c)}</div><div class="text-body-sm text-on-surface-variant">${watts(c.power_consumption_w)} / ${pct(c.server_utilization_pct)} util</div></div>
    ${tag}
  </button>`;
}

/** Segmented normal/warning/critical proportion bar (2px surface gaps between segments). */
function statusBar(cells) {
  const total = cells.length || 1;
  const parts = ["normal", "warning", "critical"].map((k) => [k, cells.filter((c) => c.status === k).length]);
  return `<div class="mb-4" data-reveal>
    <div class="flex h-2.5 gap-[2px] rounded-full overflow-hidden bg-surface" role="img" aria-label="${parts.map(([k, n]) => `${n} ${k}`).join(", ")}">
      ${parts.filter(([, n]) => n).map(([k, n]) => `<div class="${STATUS[k].dot} h-full origin-left" style="width:${(n / total) * 100}%;animation:progress-fill 0.9s cubic-bezier(0.4,0,0.2,1) both"></div>`).join("")}
    </div>
    <div class="flex gap-4 mt-2 font-mono-tg text-[11px] tracking-[0.15em] uppercase text-on-surface-variant">
      ${parts.map(([k, n]) => `<span class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full ${STATUS[k].dot}"></span>${n} ${STATUS[k].label}</span>`).join("")}
    </div>
  </div>`;
}

function inspector(cell, fc, recs) {
  if (!cell) return `<div class="card card-pad">Select a rack.</div>`;
  const h1 = fc?.forecasts?.[0];
  const rec = recs.find((r) => r.rack_id === cell.rack_id && r.status === "open") || recs.find((r) => r.rack_id === cell.rack_id);
  const stat = (label, value, cls = "") => `<div class="p-3 rounded border border-outline-variant"><div class="text-body-sm text-on-surface-variant">${label}</div><div class="text-headline-md ${cls}">${value}</div></div>`;
  return `<div class="card card-pad flex flex-col gap-4 h-full">
    <div class="flex items-center justify-between pb-3 border-b border-outline-variant">
      <div class="flex items-center gap-2">${icon("dns", "text-primary")}<h3 class="card-title">${esc(cell.rack_id)} Telemetry</h3></div>${statusChip(cell.status)}
    </div>
    <div class="grid grid-cols-2 gap-3">
      ${stat("Inlet temperature", temp(cell.temperature_c), STATUS[cell.status].text)}
      ${stat("IT power", watts(cell.power_consumption_w))}
    </div>
    <dl class="p-3 rounded border border-outline-variant grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-body-sm">
      <dt class="text-on-surface-variant">Airflow (velocity)</dt><dd class="text-right">${ms(cell.airflow_m_s)}</dd>
      <dt class="text-on-surface-variant">Utilization</dt><dd class="text-right">${pct(cell.server_utilization_pct)}</dd>
      <dt class="text-on-surface-variant">Cooling power</dt><dd class="text-right">${watts(cell.cooling_power_w)}</dd>
      <dt class="text-on-surface-variant">Model expectation</dt><dd class="text-right">${nullable(cell.model_expectation_c, temp(cell.model_expectation_c), cell.anomaly_reason)}</dd>
      <dt class="text-on-surface-variant">Residual</dt><dd class="text-right ${cell.is_anomaly ? "text-violet-700 font-semibold" : ""}">${nullable(cell.residual_c, signed(cell.residual_c, 2, " °C"), cell.anomaly_reason)}</dd>
      <dt class="text-on-surface-variant">Trend</dt><dd class="text-right">${nullable(fc?.slope_c_per_h, signed(fc?.slope_c_per_h, 2, " °C/h"), fc?.reason)}</dd>
      <dt class="text-on-surface-variant">Forecast ${h1 ? `+${num(h1.horizon_hours, 0)} h` : ""}</dt>
      <dd class="text-right">${h1 ? `${temp(h1.predicted_c)} <span class="text-on-surface-variant">(${temp(h1.lower_c)} – ${temp(h1.upper_c)})</span>` : nullable(null, "", fc?.reason)}</dd>
    </dl>
    <div>
      <div class="text-label-md text-on-surface-variant mb-2 flex items-center justify-between">Recommended action ${fc ? riskChip(fc.risk_level) : ""}</div>
      ${rec
        ? `<div class="p-3 rounded border border-sky-200 bg-sky-50/40 text-body-sm space-y-2">
            <div class="flex items-center gap-2">${recTypeChip(rec.type)}<span class="text-on-surface-variant">${esc(rec.status)}</span></div>
            <div class="font-semibold">${esc(rec.title)}</div><p>${esc(rec.rationale)}</p></div>
           <div class="flex gap-2 mt-3">
             <button class="btn-primary flex-1 justify-center" data-ack="${esc(rec.id)}" ${rec.status !== "open" ? "disabled" : ""}>${icon("task_alt", "icon-sm")}Acknowledge</button>
             <button class="btn-secondary" data-dismiss="${esc(rec.id)}" ${rec.status === "dismissed" ? "disabled" : ""}>Dismiss</button>
           </div>`
        : `<div class="p-3 rounded border border-outline-variant text-body-sm text-on-surface-variant">No rule fires for this rack at the latest reading.</div>`}
    </div>
    <button type="button" data-drawer="${esc(cell.rack_id)}" class="text-left text-primary text-body-sm font-semibold mt-auto">Open rack details, gauge &amp; history →</button>
  </div>`;
}

function predictionCard(fc, warning) {
  const h = fc.forecasts[0];
  return `<div class="p-3 rounded border border-outline-variant">
    <div class="flex items-center justify-between gap-2"><span class="text-headline-sm">${esc(fc.rack_id)}</span>${riskChip(fc.risk_level)}</div>
    <div class="flex items-end justify-between mt-1">
      <div class="text-body-sm">${temp(fc.current_temperature_c)} → <b class="${h && h.predicted_c >= warning ? "text-crit" : "text-ok"}">${h ? temp(h.predicted_c) : "—"}</b> <span class="text-on-surface-variant">at +${h ? num(h.horizon_hours, 0) : "–"} h</span></div>
      <div class="text-right text-body-sm text-on-surface-variant">R² <b class="text-on-surface">${num(fc.r_squared, 2)}</b> · n=${fc.n_points}</div>
    </div>
  </div>`;
}

function recCard(rec) {
  return `<div class="p-3 rounded border ${rec.type === "INSPECT" || rec.type === "INCREASE" ? "border-amber-300" : "border-outline-variant"} space-y-2">
    <div class="flex items-start justify-between gap-2"><div class="text-headline-sm">${esc(rec.title)}</div>${recTypeChip(rec.type)}</div>
    <p class="text-body-sm text-on-surface-variant">${esc(rec.rationale)}</p>
    <div class="flex gap-2">
      <button class="btn-primary flex-1 justify-center" data-ack="${esc(rec.id)}" ${rec.status !== "open" ? "disabled" : ""}>${rec.status === "open" ? "Acknowledge" : esc(rec.status)}</button>
      <button class="btn-secondary" data-dismiss="${esc(rec.id)}" ${rec.status === "dismissed" ? "disabled" : ""}>Dismiss</button>
    </div>
  </div>`;
}

async function render(el, ctx) {
  const params = new URLSearchParams(location.hash.split("?")[1] || "");
  const [ov, heat, preds, recsRes] = await Promise.all([
    api.overview(state.range), api.heatmap(), api.predictions(), api.recommendations(),
  ]);
  if (!ctx.isCurrent()) return;
  const cells = heat.cells;
  const fcByRack = Object.fromEntries(preds.racks.map((f) => [f.rack_id, f]));
  const recs = recsRes.recommendations;
  if (!state.selected || !cells.find((c) => c.rack_id === state.selected)) {
    state.selected = params.get("rack") || [...cells].sort((a, b) => b.temperature_c - a.temperature_c)[0]?.rack_id;
  }
  const ts = ov.time_series;
  const prev = ts.length >= 2 ? ts[ts.length - 2] : null;
  const itDelta = prev && prev.it_power_kw ? ((ov.it_power_kw - prev.it_power_kw) / prev.it_power_kw) * 100 : null;
  const t = ov.temperature;
  const riskOrder = { high: 0, elevated: 1, watch: 2, low: 3 };
  const topPreds = preds.racks
    .filter((f) => f.available)
    .sort((a, b) => riskOrder[a.risk_level] - riskOrder[b.risk_level] || Math.max(...b.forecasts.map((x) => x.predicted_c)) - Math.max(...a.forecasts.map((x) => x.predicted_c)))
    .slice(0, 3);

  el.innerHTML = `
  <section class="space-y-4">
    ${pageHeader("Data Centre Overview", `Thermal envelope and cooling telemetry from <b>${esc(ov.data_source)}</b> · latest reading ${fmtTs(ov.as_of)}`,
      `<button class="btn-secondary" data-action="refresh">${icon("refresh", "icon-sm")}Refresh</button>
       <span class="btn bg-surface-container border-outline-variant text-on-surface-variant cursor-default" title="${esc(ov.disclaimer)}">${icon("verified_user", "icon-sm")}Recommendation-only</span>`)}
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
      ${kpiCard({ label: "Total IT power", iconName: "bolt", value: kw(ov.it_power_kw, 2),
        sub: isNum(itDelta) ? `${icon(itDelta >= 0 ? "trending_up" : "trending_down", "icon-xs")}${signed(itDelta, 1, "%")} vs previous reading (${fmtTime(prev.timestamp)})` : "No previous reading" })}
      ${kpiCard({ label: "Cooling power", iconName: "ac_unit", value: kw(ov.cooling_power_kw, 2), sub: `${pct(ov.cooling_pct_of_it, 1)} of IT power` })}
      ${kpiCard({ label: "Avg rack temp", iconName: "thermostat", iconCls: "text-tertiary", value: temp(t.average_c, 2), valueCls: STATUS[ov.system_status].text,
        sub: `min ${temp(t.min_c)} (${esc(t.min_rack_id)}) · max ${temp(t.max_c)} (${esc(t.max_rack_id)})` })}
      ${kpiCard({ label: "Partial PUE", iconName: "speed", value: num(ov.partial_pue.value, 3), title: `${ov.partial_pue.formula}. ${ov.partial_pue.note}`,
        sub: `<span class="tg-tooltip-anchor" title="${esc(ov.partial_pue.note)}">cooling overhead only, not full PUE</span>` })}
      ${kpiCard({ label: "Racks & alerts", iconName: "dns", value: `${ov.active_racks}<span class="text-body-lg text-on-surface-variant"> / ${ov.total_racks} active</span>`,
        sub: `<span class="w-2 h-2 rounded-full bg-warn"></span>${ov.alert_counts.warning} warning · <span class="w-2 h-2 rounded-full bg-crit"></span>${ov.alert_counts.critical} critical` ,
        title: `Active = IT power above ${ov.active_power_threshold_w} W at the latest reading` })}
    </div>
  </section>

  <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
    <div class="lg:col-span-2 card card-pad flex flex-col">
      <div class="flex items-center justify-between mb-4 gap-3 flex-wrap">
        <div><h3 class="card-title">Rack Monitoring Grid</h3><p class="card-sub">${cells.length} racks at ${fmtTs(heat.timestamp)} · ${heat.layout === "grid" ? "plain grid (no topology file)" : "topology layout"}</p></div>
        <div class="flex items-center gap-3 text-body-sm">
          <span class="flex items-center gap-1"><span class="w-3 h-3 rounded bg-ok"></span>Normal &lt; ${heat.bands[2].min_c} °C</span>
          <span class="flex items-center gap-1"><span class="w-3 h-3 rounded bg-warn"></span>Warning</span>
          <span class="flex items-center gap-1"><span class="w-3 h-3 rounded bg-crit"></span>Critical ≥ ${heat.bands[3].min_c} °C</span>
        </div>
      </div>
      ${statusBar(cells)}
      <div class="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-5 gap-3 flex-1" id="rack-grid">
        ${cells.map((c) => rackTile(c, c.rack_id === state.selected)).join("")}
      </div>
      <div class="mt-4 pt-3 border-t border-outline-variant flex items-center justify-between text-body-sm text-on-surface-variant flex-wrap gap-2">
        <span>Click a rack to inspect it. Airflow is air velocity in m/s as measured.</span>
        <a class="text-primary font-semibold" href="#/heatmap">Open thermal heatmap →</a>
      </div>
    </div>
    <div id="inspector">${inspector(cells.find((c) => c.rack_id === state.selected), fcByRack[state.selected], recs)}</div>
  </div>

  <div class="card card-pad">
    <div class="flex items-center justify-between mb-4 gap-3 flex-wrap">
      <div><h3 class="card-title">Temperature &amp; Power Trends</h3>
        <p class="card-sub">${ts.length} reading${ts.length === 1 ? "" : "s"} in the last ${esc(ov.range)} before ${fmtTs(ov.as_of)}. Only timestamps present in the data are shown.</p></div>
      ${rangeTabs(state.range)}
    </div>
    <div class="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div><div class="text-label-md text-on-surface-variant mb-1">Rack inlet temperature (°C)</div><div class="chart-box h-64"><canvas id="c-temp" role="img" aria-label="Average and hottest rack temperature over time"></canvas></div></div>
      <div><div class="text-label-md text-on-surface-variant mb-1">Fleet power (kW)</div><div class="chart-box h-64"><canvas id="c-power" role="img" aria-label="IT and cooling power over time"></canvas></div></div>
    </div>
    <details class="mt-3 text-body-sm"><summary class="cursor-pointer text-primary">Show as table</summary>
      <table class="tbl mt-2"><thead><tr><th>Time</th><th>Racks</th><th>Avg °C</th><th>Hottest</th><th>IT kW</th><th>Cooling kW</th></tr></thead>
      <tbody>${ts.map((p) => `<tr><td>${fmtShort(p.timestamp)}</td><td>${p.rack_count}</td><td>${num(p.avg_temperature_c, 2)}</td><td>${num(p.max_temperature_c, 1)} (${esc(p.hottest_rack_id)})</td><td>${num(p.it_power_kw, 3)}</td><td>${num(p.cooling_power_kw, 3)}</td></tr>`).join("")}</tbody></table>
    </details>
  </div>

  <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
    <div class="card card-pad flex flex-col gap-3">
      <div class="flex items-start justify-between gap-2"><h3 class="card-title">Thermal Hotspot Prediction</h3><span class="chip bg-primary-container text-white">+${num(preds.sampling_interval_hours, 0)} h horizon</span></div>
      <p class="card-sub">${esc(preds.model)} per rack, ${preds.racks[0]?.n_points ?? 0} points each. R² shows how well the trend fits.</p>
      ${topPreds.length ? topPreds.map((f) => predictionCard(f, heat.bands[2].min_c)).join("") : `<p class="muted-note">${esc(preds.racks[0]?.reason || "No forecasts available.")}</p>`}
      <a href="#/predictions" class="btn-secondary justify-center mt-auto">View all forecasts</a>
    </div>
    <div class="card card-pad flex flex-col gap-3">
      <div class="flex items-start justify-between gap-2"><h3 class="card-title">Cooling Recommendations</h3>${icon("rule", "text-primary")}</div>
      <p class="card-sub">Rule-based on the latest readings, with safety guardrails. ${esc(ov.disclaimer)}</p>
      ${ov.top_recommendations.length ? ov.top_recommendations.map(recCard).join("") : `<p class="muted-note">No recommendations at the latest reading.</p>`}
      <a href="#/optimization" class="btn-secondary justify-center mt-auto">All ${recs.length} recommendations</a>
    </div>
    <div class="card card-pad flex flex-col gap-3">
      <div class="flex items-center justify-between"><h3 class="card-title">Alerts &amp; Events</h3><button class="text-primary text-body-sm font-semibold" data-action="read-all">Mark all read</button></div>
      <p class="card-sub">Threshold crossings and anomaly flags from real readings.</p>
      <table class="tbl"><thead><tr><th>Time</th><th>Rack</th><th>Event</th><th>Type</th></tr></thead><tbody>
        ${ov.recent_alerts.map((a) => `<tr class="${a.read ? "" : "font-semibold"}"><td class="whitespace-nowrap" title="${relToAsOf(a.timestamp, ov.as_of)}">${fmtTime(a.timestamp)}</td><td>${esc(a.rack_id)}</td><td>${a.type === "anomaly" ? `Residual ${signed(a.residual_c, 2, " °C")}` : `${temp(a.temperature_c)} ≥ ${temp(a.threshold_c, 0)}`}</td><td>${alertChip(a.type)}</td></tr>`).join("")}
      </tbody></table>
      <a href="#/alerts" class="btn-secondary justify-center mt-auto">View complete alert log</a>
    </div>
  </div>`;

  const labels = ts.map((p) => fmtTime(p.timestamp));
  lineChart(el.querySelector("#c-temp"), {
    labels,
    yUnit: " °C",
    series: [
      { label: "Average", data: ts.map((p) => p.avg_temperature_c), color: SERIES.s1 },
      { label: "Hottest rack", data: ts.map((p) => p.max_temperature_c), color: SERIES.s2 },
      { label: `Warning ${ts[0]?.warning_threshold_c ?? ""} °C`, data: ts.map((p) => p.warning_threshold_c), color: THRESHOLD.warning, dash: [6, 4], points: false },
      { label: `Critical ${ts[0]?.critical_threshold_c ?? ""} °C`, data: ts.map((p) => p.critical_threshold_c), color: THRESHOLD.critical, dash: [2, 4], points: false },
    ],
  });
  barChart(el.querySelector("#c-power"), {
    labels,
    yUnit: " kW",
    series: [
      { label: "IT power", data: ts.map((p) => p.it_power_kw), color: SERIES.s1 },
      { label: "Cooling power", data: ts.map((p) => p.cooling_power_kw), color: SERIES.s2 },
    ],
  });

  const rerender = () => { destroyCharts(); render(el, ctx).catch((e) => toast(e.message, "error")); };
  el.querySelectorAll("[data-range]").forEach((b) => b.addEventListener("click", () => { state.range = b.dataset.range; rerender(); }));
  el.querySelector("[data-action=refresh]").addEventListener("click", () => { ctx.refreshShell(); rerender(); });
  el.querySelectorAll("[data-rack]").forEach((b) => b.addEventListener("click", () => {
    state.selected = b.dataset.rack;
    el.querySelectorAll("[data-rack]").forEach((x) => x.classList.toggle("ring-2", x.dataset.rack === state.selected));
    el.querySelectorAll("[data-rack]").forEach((x) => x.classList.toggle("ring-primary-container", x.dataset.rack === state.selected));
    el.querySelector("#inspector").innerHTML = inspector(cells.find((c) => c.rack_id === state.selected), fcByRack[state.selected], recs);
    bindRecButtons(el, rerender);
    bindDrawer();
  }));
  el.querySelectorAll("[data-rack]").forEach((b) => b.addEventListener("dblclick", () => openRackDrawer(b.dataset.rack, { onChange: () => { ctx.refreshShell(); rerender(); } })));
  const bindDrawer = () => el.querySelectorAll("[data-drawer]").forEach((b) => (b.onclick = () => openRackDrawer(b.dataset.drawer, { onChange: () => { ctx.refreshShell(); rerender(); } })));
  bindDrawer();
  bindRecButtons(el, rerender);
  el.querySelector("[data-action=read-all]").addEventListener("click", async () => { await api.markRead(); ctx.refreshShell(); rerender(); });
}

export function bindRecButtons(root, after) {
  root.querySelectorAll("[data-ack]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { await api.acknowledge(b.dataset.ack); toast("Recommendation acknowledged. No hardware was changed."); after(); }
    catch (e) { toast(e.message, "error"); b.disabled = false; }
  }));
  root.querySelectorAll("[data-dismiss]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { await api.dismiss(b.dataset.dismiss); toast("Recommendation dismissed."); after(); }
    catch (e) { toast(e.message, "error"); b.disabled = false; }
  }));
}

export default { render, destroy() {} };
