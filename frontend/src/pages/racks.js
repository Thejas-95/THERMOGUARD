import { api } from "../api.js";
import { lineChart, SERIES, THRESHOLD } from "../charts.js";
import {
  esc, icon, num, temp, watts, pct, ms, signed, fmtShort, fmtTime, pageHeader, rangeTabs, statusChip, bandChip, riskChip, nullable, STATUS,
} from "../ui.js";

const state = { search: "", status: "", sort: "id", order: "asc", range: "24h", selected: null };
let detailChart = [];

const COLS = [
  ["id", "Rack"], ["temp", "Inlet °C"], ["power", "IT power (W)"], ["airflow", "Airflow (m/s)"],
  ["utilization", "Utilization"], ["cooling_power", "Cooling (W)"], ["status", "Status"],
];

function table(list) {
  return `<table class="tbl"><thead><tr>
    ${COLS.map(([k, label]) => `<th><button class="flex items-center gap-1 hover:text-primary" data-sort="${k}">${label}${state.sort === k ? icon(state.order === "asc" ? "arrow_upward" : "arrow_downward", "icon-xs") : ""}</button></th>`).join("")}
    <th>Reading</th></tr></thead><tbody>
    ${list.racks.map((r) => `<tr class="cursor-pointer hover:bg-sky-50 ${r.rack_id === state.selected ? "!bg-sky-50" : ""}" data-row="${esc(r.rack_id)}">
      <td class="font-semibold">${esc(r.rack_id)}${r.zone ? ` <span class="muted-note">${esc(r.zone)}</span>` : ""}</td>
      <td class="${STATUS[r.status].text} font-semibold">${num(r.temperature_c, 1)}</td>
      <td>${num(r.power_consumption_w, 1)}${r.active ? "" : ` <span class="chip bg-surface-container text-on-surface-variant" title="IT power at or below the active-rack threshold">inactive</span>`}</td>
      <td>${num(r.airflow_m_s, 2)}</td><td>${pct(r.server_utilization_pct)}</td><td>${num(r.cooling_power_w, 1)}</td>
      <td>${statusChip(r.status)} ${bandChip(r.band)}</td>
      <td class="whitespace-nowrap">${fmtShort(r.timestamp)}${r.reporting_at_latest ? "" : ` <span class="chip bg-amber-50 text-amber-700">stale</span>`}</td></tr>`).join("")}
    ${list.racks.length ? "" : `<tr><td colspan="8" class="text-center muted-note py-6">No racks match the filters.</td></tr>`}
  </tbody></table>`;
}

function detail(d) {
  const fc = d.forecast;
  return `<div class="card card-pad space-y-4">
    <div class="flex items-center justify-between flex-wrap gap-2"><div class="flex items-center gap-2">${icon("dns", "text-primary")}<h3 class="card-title">${esc(d.rack_id)}</h3>${statusChip(d.latest.status)}${riskChip(fc.risk_level)}</div>${rangeTabs(state.range, "drange")}</div>
    <div class="grid grid-cols-2 md:grid-cols-5 gap-3">
      ${[["Inlet", temp(d.latest.temperature_c)], ["IT power", watts(d.latest.power_consumption_w)], ["Airflow", ms(d.latest.airflow_m_s)], ["Utilization", pct(d.latest.server_utilization_pct)], ["Cooling", watts(d.latest.cooling_power_w)]]
        .map(([l, v]) => `<div class="p-3 rounded border border-outline-variant"><div class="text-body-sm text-on-surface-variant">${l}</div><div class="text-headline-sm">${v}</div></div>`).join("")}
    </div>
    <div class="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div><div class="text-label-md text-on-surface-variant mb-1">Inlet temperature and trend forecast (°C)</div><div class="chart-box h-60"><canvas id="d-temp"></canvas></div></div>
      <div><div class="text-label-md text-on-surface-variant mb-1">IT and cooling power (W)</div><div class="chart-box h-60"><canvas id="d-power"></canvas></div></div>
    </div>
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4 text-body-sm">
      <div class="p-3 rounded border border-outline-variant space-y-1">
        <div class="font-semibold">Forecast · ${esc(fc.model)}</div>
        ${fc.available
          ? `<div>Slope ${signed(fc.slope_c_per_h, 2, " °C/h")} · R² ${num(fc.r_squared, 2)} · n=${fc.n_points}</div>
             <ul class="list-disc pl-5 text-on-surface-variant">${fc.explanation.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`
          : `<div class="text-on-surface-variant">${esc(fc.reason)}</div>`}
      </div>
      <div class="p-3 rounded border border-outline-variant space-y-1">
        <div class="font-semibold">Anomaly check at ${fmtShort(d.latest.timestamp)}</div>
        ${d.anomaly && d.anomaly.expected_c !== undefined && d.anomaly.expected_c !== null
          ? `<div>Measured ${temp(d.anomaly.measured_c)} vs expected ${temp(d.anomaly.expected_c, 2)} → residual ${signed(d.anomaly.residual_c, 2, " °C")} (threshold ${temp(d.anomaly.threshold_c, 2)})</div>
             <div class="${d.anomaly.is_anomaly ? "text-violet-700 font-semibold" : "text-ok"}">${d.anomaly.is_anomaly ? esc(d.anomaly.message) : "Within the expected range."}</div>`
          : `<div class="text-on-surface-variant">${esc(d.anomaly?.reason || "Not available")}</div>`}
      </div>
    </div>
    <details class="text-body-sm"><summary class="cursor-pointer text-primary">History table (${d.history.length} readings)</summary>
      <table class="tbl mt-2"><thead><tr><th>Time</th><th>°C</th><th>W</th><th>m/s</th><th>Util</th><th>Cooling W</th><th>Status</th></tr></thead><tbody>
      ${d.history.map((h) => `<tr><td>${fmtShort(h.timestamp)}</td><td>${num(h.temperature_c, 1)}</td><td>${num(h.power_consumption_w, 1)}</td><td>${num(h.airflow_m_s, 2)}</td><td>${pct(h.server_utilization_pct)}</td><td>${num(h.cooling_power_w, 1)}</td><td>${statusChip(h.status)}</td></tr>`).join("")}
      </tbody></table></details>
  </div>`;
}

function drawDetail(root, d, warning) {
  detailChart.forEach((c) => c.destroy());
  const hist = d.history;
  const fcs = d.forecast.available ? d.forecast.forecasts : [];
  const labels = [...hist.map((h) => fmtTime(h.timestamp)), ...fcs.map((f) => `${fmtTime(f.target_timestamp)} (fc)`)];
  const pad = (arr, n) => [...arr, ...Array(n).fill(null)];
  const lastIdx = hist.length - 1;
  const fcLine = fcs.length ? [...Array(lastIdx).fill(null), hist[lastIdx].temperature_c, ...fcs.map((f) => f.predicted_c)] : [];
  const series = [
    { label: "Measured", data: pad(hist.map((h) => h.temperature_c), fcs.length), color: SERIES.s1 },
  ];
  if (fcs.length) {
    series.push({ label: "Trend forecast", data: fcLine, color: SERIES.s3, dash: [5, 4] });
    if (fcs[0].upper_c !== undefined && fcs[0].upper_c !== null) {
      series.push({ label: "_upper", data: [...Array(hist.length).fill(null), ...fcs.map((f) => f.upper_c)], color: "rgba(110,79,194,0)", points: false, order: 2 });
      series.push({ label: "95% prediction interval", data: [...Array(hist.length).fill(null), ...fcs.map((f) => f.lower_c)], color: "rgba(110,79,194,0.35)", fillColor: "rgba(110,79,194,0.12)", fill: "-1", points: false, order: 2 });
    }
  }
  series.push({ label: `Warning ${warning} °C`, data: labels.map(() => warning), color: THRESHOLD.warning, dash: [6, 4], points: false });
  detailChart = [
    lineChart(root.querySelector("#d-temp"), { labels, series, yUnit: " °C" }),
    lineChart(root.querySelector("#d-power"), {
      labels: hist.map((h) => fmtTime(h.timestamp)), yUnit: " W",
      series: [
        { label: "IT power", data: hist.map((h) => h.power_consumption_w), color: SERIES.s1 },
        { label: "Cooling power", data: hist.map((h) => h.cooling_power_w), color: SERIES.s2 },
      ],
    }),
  ];
}

async function render(el, ctx) {
  const q = new URLSearchParams(location.hash.split("?")[1] || "");
  if (q.get("rack")) state.selected = q.get("rack");
  const list = await api.racks({ search: state.search, status: state.status, sort: state.sort, order: state.order });
  if (!ctx.isCurrent()) return;
  if (!state.selected) state.selected = list.racks[0]?.rack_id;
  el.innerHTML = `
    ${pageHeader("Rack Intelligence", `Each rack's latest reading from ${esc(list.data_source)}. Click a row for its full history, forecast and anomaly check.`)}
    <div class="card card-pad space-y-4">
      <div class="flex flex-wrap gap-3 items-center">
        <label class="relative">${icon("search", "absolute left-2 top-1.5 text-on-surface-variant icon-sm")}<input class="input pl-8" placeholder="Search rack id" value="${esc(state.search)}" id="f-search" /></label>
        <select class="input" id="f-status">
          ${["", "normal", "warning", "critical"].map((s) => `<option value="${s}" ${s === state.status ? "selected" : ""}>${s ? s[0].toUpperCase() + s.slice(1) : "All statuses"}</option>`).join("")}
        </select>
        <span class="muted-note">${list.count} rack${list.count === 1 ? "" : "s"}</span>
      </div>
      <div class="overflow-x-auto" id="tbl">${table(list)}</div>
    </div>
    <div id="detail"></div>`;

  const reload = () => render(el, ctx);
  let t;
  el.querySelector("#f-search").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { state.search = e.target.value; reload().then(() => { const i = el.querySelector("#f-search"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 250); });
  el.querySelector("#f-status").addEventListener("change", (e) => { state.status = e.target.value; reload(); });
  el.querySelectorAll("[data-sort]").forEach((b) => b.addEventListener("click", () => {
    if (state.sort === b.dataset.sort) state.order = state.order === "asc" ? "desc" : "asc";
    else { state.sort = b.dataset.sort; state.order = b.dataset.sort === "id" ? "asc" : "desc"; }
    reload();
  }));
  el.querySelectorAll("[data-row]").forEach((tr) => tr.addEventListener("click", () => { state.selected = tr.dataset.row; history.replaceState(null, "", `#/racks?rack=${encodeURIComponent(state.selected)}`); reload(); }));
  await loadDetail(el, ctx);
}

async function loadDetail(el, ctx) {
  if (!state.selected) return;
  const box = el.querySelector("#detail");
  try {
    const [d, meta] = await Promise.all([api.rack(state.selected, state.range), api.meta()]);
    if (!ctx.isCurrent()) return;
    box.innerHTML = detail(d);
    drawDetail(box, d, meta.thresholds.warning_c);
    box.querySelectorAll("[data-drange]").forEach((b) => b.addEventListener("click", () => { state.range = b.dataset.drange; loadDetail(el, ctx); }));
  } catch (e) {
    box.innerHTML = `<div class="card card-pad text-crit">${esc(e.message)}</div>`;
  }
}

export default { render, destroy() { detailChart.forEach((c) => c.destroy()); detailChart = []; } };
