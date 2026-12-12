import { api } from "../api.js";
import { openRackDrawer, bindRecActions } from "../rackpanel.js";
import { lineChart, SERIES, THRESHOLD, destroyCharts } from "../charts.js";
import {
  esc, icon, num, temp, kw, signed, fmtTs, fmtTime, fmtShort, relToAsOf, pageHeader, rangeTabs, heroStat, statStrip, panelHead,
  recTypeChip, STATUS, isNum, toast,
} from "../ui.js";

let state = { range: "24h", seq: 0 };

/** Rack health: segmented proportion bar, big counts and a compact clickable rack grid. */
function rackHealth(cells) {
  const total = cells.length || 1;
  const parts = ["normal", "warning", "critical"].map((k) => [k, cells.filter((c) => c.status === k).length]);
  return `
    <div class="p-4 space-y-4">
      <div class="flex h-1.5 gap-[2px] rounded-full overflow-hidden" role="img" aria-label="${parts.map(([k, n]) => `${n} ${k}`).join(", ")}">
        ${parts.filter(([, n]) => n).map(([k, n]) => `<div class="${STATUS[k].dot} h-full origin-left" style="width:${(n / total) * 100}%;animation:progress-fill 0.9s cubic-bezier(0.4,0,0.2,1) both"></div>`).join("")}
      </div>
      <div class="grid grid-cols-3 gap-2">
        ${parts.map(([k, n]) => `<div><div class="kpi-label">${STATUS[k].label}</div><div class="text-[26px] font-bold ${n && k !== "normal" ? STATUS[k].text : ""}">${n}</div></div>`).join("")}
      </div>
      <div class="grid grid-cols-5 gap-1.5">
        ${cells.map((c) => {
          const cls = c.status === "critical" ? "border-crit/60 bg-crit/15 text-crit" : c.status === "warning" ? "border-warn/50 bg-warn/10 text-warn" : "border-paper/10 bg-paper/[0.03]";
          return `<button type="button" data-rack="${esc(c.rack_id)}" class="border rounded-sm px-1.5 py-1 text-left font-mono text-[10px] leading-tight hover:border-electric/70 transition-colors ${cls}" title="${esc(c.rack_id)} · ${temp(c.temperature_c)} · ${STATUS[c.status].label}">
            <div class="text-steel">${esc(c.rack_id.replace(/^RACK-/, ""))}</div><div class="font-semibold">${num(c.temperature_c, 0)}°</div></button>`;
        }).join("")}
      </div>
    </div>`;
}

function alertRow(a, asOf) {
  const crit = a.type === "critical";
  const ic = a.type === "anomaly" ? icon("troubleshoot", "icon-sm text-violet-700") : icon(crit ? "error" : "warning", `icon-sm ${crit ? "text-crit" : "text-warn"}`);
  const head = a.type === "anomaly" ? `${esc(a.rack_id)} anomaly ${signed(a.residual_c, 1, " °C")}` : `${esc(a.rack_id)} ${crit ? "above critical threshold" : "temperature elevated"}`;
  return `<li class="flex gap-3 px-4 py-3 border-b border-paper/5 last:border-0 ${a.read ? "opacity-70" : ""}">
    <span class="pt-0.5">${ic}</span>
    <div class="min-w-0 flex-1"><div class="text-[13px] font-semibold">${head}</div>
      <div class="text-[11px] text-steel">${temp(a.temperature_c)}${a.threshold_c ? ` · threshold ${temp(a.threshold_c, 0)}` : ""}</div></div>
    <span class="font-mono text-[10px] text-steel whitespace-nowrap">${relToAsOf(a.timestamp, asOf)}</span>
  </li>`;
}

function recRow(r) {
  return `<div class="px-4 py-3 border-b border-paper/5 last:border-0 space-y-1.5">
    <div class="flex items-center justify-between gap-2">${recTypeChip(r.type)}<span class="font-mono text-[10px] uppercase tracking-[0.15em] text-steel">${esc(r.status)}</span></div>
    <div class="text-[13px] font-semibold leading-snug">${esc(r.title)}</div>
    <div class="text-[11px] text-steel">${esc(r.rack_id || r.target_rack_id || "")}</div>
  </div>`;
}

function heroMarkup(ov) {
  const t = ov.temperature;
  return `
    ${heroStat({ label: "Average rack temperature", value: num(t.average_c, 1), unit: "°C", valueCls: ov.system_status === "normal" ? "" : STATUS[ov.system_status].text,
      sub: `Hottest ${esc(t.max_rack_id)} at ${temp(t.max_c)} · coolest ${esc(t.min_rack_id)} at ${temp(t.min_c)}` })}
    ${heroStat({ label: "Partial PUE", value: num(ov.partial_pue.value, 3), title: `${ov.partial_pue.formula}. ${ov.partial_pue.note}`,
      sub: `(IT + cooling) ÷ IT · cooling overhead only, not full PUE` })}
    ${heroStat({ label: "Cooling share of IT power", value: num(ov.cooling_pct_of_it, 1), unit: "%",
      sub: `${kw(ov.cooling_power_kw, 2)} cooling for ${kw(ov.it_power_kw, 2)} IT load` })}`;
}

function stripMarkup(ov) {
  const ts = ov.time_series;
  const prev = ts.length >= 2 ? ts[ts.length - 2] : null;
  const itDelta = prev && prev.it_power_kw ? ((ov.it_power_kw - prev.it_power_kw) / prev.it_power_kw) * 100 : null;
  const alertsN = ov.alert_counts.warning + ov.alert_counts.critical;
  return statStrip([
    { label: "Monitored racks", value: ov.total_racks },
    { label: "Active racks", value: ov.active_racks, title: `IT power above ${ov.active_power_threshold_w} W at the latest reading` },
    { label: "IT power", value: num(ov.it_power_kw, 2), unit: `kW${isNum(itDelta) ? ` · ${signed(itDelta, 1, "%")}` : ""}` },
    { label: "Cooling power", value: num(ov.cooling_power_kw, 2), unit: "kW" },
    { label: "Thermal alerts", value: alertsN, cls: ov.alert_counts.critical ? "text-crit" : alertsN ? "text-warn" : "", unit: `${ov.alert_counts.critical} crit · ${ov.alert_counts.warning} warn` },
  ]);
}

function paintValues(el, ctx, ov, cells) {
  const asOf = el.querySelector("#ov-asof");
  if (asOf) asOf.textContent = fmtTs(ov.as_of);
  const hero = el.querySelector("#ov-hero");
  if (hero) hero.innerHTML = heroMarkup(ov);
  const strip = el.querySelector("#ov-strip");
  if (strip) strip.innerHTML = stripMarkup(ov);
  const health = el.querySelector("#ov-health");
  if (health) {
    health.innerHTML = rackHealth(cells);
    health.querySelectorAll("[data-rack]").forEach((b) =>
      b.addEventListener("click", () => openRackDrawer(b.dataset.rack, { onChange: () => { ctx.refreshShell(); tick(el, ctx).catch((e) => toast(e.message, "error")); } }))
    );
  }
  const alertsCount = el.querySelector("#ov-alerts-count");
  if (alertsCount) alertsCount.textContent = String(ov.recent_alerts.length);
  const alertsList = el.querySelector("#ov-alerts");
  if (alertsList) alertsList.innerHTML = ov.recent_alerts.map((a) => alertRow(a, ov.as_of)).join("") || `<li class="px-4 py-6 muted-note">No alerts.</li>`;
  const recs = el.querySelector("#ov-recs");
  if (recs) recs.innerHTML = ov.top_recommendations.map(recRow).join("") || `<p class="px-4 py-6 muted-note">No rule fires at the latest reading.</p>`;
}

async function render(el, ctx, force = false) {
  const mySeq = ++state.seq;
  const [ov, heat, fullOv] = await Promise.all([
    api.overview(state.range, true, force),
    api.heatmap(),
    api.overview(state.range, false, force),
  ]);
  if (!ctx.isCurrent() || mySeq !== state.seq) return;
  const ts = fullOv.time_series;

  destroyCharts(el);
  el.innerHTML = `
  ${pageHeader("Data Centre Overview",
    `Thermal envelope and cooling telemetry from <span class="text-paper">${esc(ov.data_source)}</span>, as of <span id="ov-asof">${fmtTs(ov.as_of)}</span>. Recommendations are advisory; nothing here controls hardware.`,
    `<button class="btn-secondary" data-action="refresh">${icon("refresh", "icon-sm")}Refresh</button>`, "Latest reading")}

  <section class="space-y-6">
    <div class="grid grid-cols-1 md:grid-cols-3 gap-8" id="ov-hero">${heroMarkup(ov)}</div>
    <div id="ov-strip">${stripMarkup(ov)}</div>
  </section>

  <section class="card" data-reveal>
    ${panelHead(`Facility temperature · ${esc(fullOv.range)}`, rangeTabs(state.range))}
    <div class="p-4"><div class="chart-box h-72"><canvas id="c-temp" role="img" aria-label="Average and hottest rack temperature over time"></canvas></div>
      <p class="muted-note mt-2">${ts.length} reading${ts.length === 1 ? "" : "s"} before ${fmtTs(fullOv.as_of)}. Only timestamps present in the data are plotted.</p>
      <details class="mt-2 text-body-sm"><summary class="cursor-pointer text-electric">Show as table</summary>
        <table class="tbl mt-2"><thead><tr><th>Time</th><th>Racks</th><th>Avg °C</th><th>Hottest</th><th>IT kW</th><th>Cooling kW</th></tr></thead>
        <tbody>${ts.map((p) => `<tr><td>${fmtShort(p.timestamp)}</td><td>${p.rack_count}</td><td>${num(p.avg_temperature_c, 2)}</td><td>${num(p.max_temperature_c, 1)} (${esc(p.hottest_rack_id)})</td><td>${num(p.it_power_kw, 3)}</td><td>${num(p.cooling_power_kw, 3)}</td></tr>`).join("")}</tbody></table>
      </details>
    </div>
  </section>

  <section class="grid grid-cols-1 lg:grid-cols-2 gap-6" data-reveal>
    <div class="card">${panelHead("IT power consumption · kW")}<div class="p-4"><div class="chart-box h-56"><canvas id="c-it" role="img" aria-label="IT power over time"></canvas></div></div></div>
    <div class="card">${panelHead("Cooling power · kW")}<div class="p-4"><div class="chart-box h-56"><canvas id="c-cool" role="img" aria-label="Cooling power over time"></canvas></div></div></div>
  </section>

  <section class="grid grid-cols-1 lg:grid-cols-3 gap-6" data-reveal>
    <div class="card">${panelHead("Rack health", `<a href="#/racks" class="text-electric text-[13px] font-semibold">All racks ↗</a>`)}<div id="ov-health"></div></div>
    <div class="card">${panelHead("Recent alerts", `<span class="font-mono text-[11px] text-steel" id="ov-alerts-count">${ov.recent_alerts.length}</span>`)}
      <ul id="ov-alerts"></ul>
      <div class="px-4 py-3 border-t border-paper/10"><a href="#/alerts" class="text-electric text-[13px] font-semibold">Alert log ↗</a></div></div>
    <div class="card">${panelHead("Recommendations", `<a href="#/optimization" class="text-electric text-[13px] font-semibold">Review ↗</a>`)}
      <div id="ov-recs"></div>
      <p class="px-4 py-3 border-t border-paper/10 text-[11px] text-steel">${esc(ov.disclaimer)}</p></div>
  </section>`;

  paintValues(el, ctx, ov, heat.cells);

  const labels = ts.map((p) => fmtTime(p.timestamp));
  lineChart(el.querySelector("#c-temp"), {
    labels,
    yUnit: " °C",
    series: [
      { label: "Average", data: ts.map((p) => p.avg_temperature_c), color: SERIES.s1, fill: "origin" },
      { label: "Peak (hottest rack)", data: ts.map((p) => p.max_temperature_c), color: "#E6E9F0", dash: [2, 3] },
      { label: "_warning", data: ts.map((p) => p.warning_threshold_c), color: THRESHOLD.warning, dash: [4, 4], points: false, tag: `Warning ${ts[0]?.warning_threshold_c ?? ""}°` },
      { label: "_critical", data: ts.map((p) => p.critical_threshold_c), color: THRESHOLD.critical, dash: [4, 4], points: false, tag: `Critical ${ts[0]?.critical_threshold_c ?? ""}°` },
    ],
  });
  lineChart(el.querySelector("#c-it"), { labels, yUnit: " kW", series: [{ label: "IT power", data: ts.map((p) => p.it_power_kw), color: SERIES.s1, fill: "origin" }] });
  lineChart(el.querySelector("#c-cool"), { labels, yUnit: " kW", series: [{ label: "Cooling power", data: ts.map((p) => p.cooling_power_kw), color: SERIES.s1, fill: "origin" }] });

  const rerender = (force = false) => { render(el, ctx, force).catch((e) => toast(e.message, "error")); };
  el.querySelectorAll("[data-range]").forEach((b) => b.addEventListener("click", () => { state.range = b.dataset.range; rerender(false); }));
  el.querySelector("[data-action=refresh]").addEventListener("click", () => { api.clearCache(); ctx.refreshShell(); rerender(true); });
}

/** Replay step: update KPI figures, rack grid, alerts, and recommendations in place while keeping charts static. */
async function tick(el, ctx) {
  if (!el.querySelector("#ov-hero") || !el.querySelector("#c-temp")) return render(el, ctx);
  const mySeq = state.seq;
  const [ov, heat] = await Promise.all([api.overview(state.range), api.heatmap()]);
  if (!ctx.isCurrent() || mySeq !== state.seq) return;
  paintValues(el, ctx, ov, heat.cells);
}

/** Kept for pages that import it. */
export function bindRecButtons(root, after) {
  bindRecActions(root, after);
}

export default { render, tick, destroy() {} };
