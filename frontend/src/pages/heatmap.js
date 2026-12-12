import { api } from "../api.js";
import { esc, icon, num, temp, watts, pct, ms, signed, fmtTs, fmtTime, fmtShort, pageHeader, statusChip, riskChip } from "../ui.js";
import { floorSweep } from "../motion.js";
import { gaugeRange, rackDetailBody, drawRackChart, bindRecActions } from "../rackpanel.js";

const state = { timestamp: null, selected: null, playing: false };
let playTimer = null;
let panelChart = null;

/** Continuous thermal scale anchored on the configured thresholds (blue → grey → amber → red). */
function scaleStops(th) {
  const { min, max } = gaugeRange(th);
  const mid = (th.cool_below_c + th.warning_c) / 2;
  return [
    [min, [22, 48, 120]],
    [mid, [40, 78, 170]],
    [(mid + th.warning_c) / 2, [112, 92, 56]],
    [th.warning_c, [236, 150, 40]],
    [th.critical_c, [255, 64, 48]],
    [max, [170, 28, 22]],
  ];
}
function tempColor(t, th) {
  const stops = scaleStops(th);
  if (t <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [a, ca] = stops[i - 1], [b, cb] = stops[i];
      const f = (t - a) / (b - a);
      return ca.map((c, k) => Math.round(c + (cb[k] - c) * f));
    }
  }
  return stops[stops.length - 1][1];
}
const rgb = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
const textOn = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255 > 0.6 ? "#050609" : "#ffffff";

function legend(th, cells) {
  const { min, max } = gaugeRange(th);
  const stops = scaleStops(th);
  const pos = (v) => ((v - min) / (max - min)) * 100;
  const grad = stops.map(([v, c]) => `${rgb(c)} ${pos(v).toFixed(1)}%`).join(", ");
  const n = (s) => cells.filter((c) => c.status === s).length;
  return `<div class="max-w-xl">
    <div class="h-2 rounded-full" style="background:linear-gradient(90deg, ${grad})"></div>
    <div class="relative h-8 mt-1 font-mono-tg text-[10px] tracking-[0.1em] text-on-surface-variant uppercase">
      ${[[min, `${min}°`, "Cool"], [(th.cool_below_c + th.warning_c) / 2, `${num((th.cool_below_c + th.warning_c) / 2, 1)}°`, "Normal"], [th.warning_c, `${th.warning_c}°`, "Elevated"], [th.critical_c, `${th.critical_c}°`, "Critical"]]
        .map(([v, a, b], i) => `<span class="absolute ${i ? "-translate-x-1/2 text-center" : ""}" style="left:${pos(v)}%">${a}<br/>${b}</span>`).join("")}
    </div>
    <div class="font-mono-tg text-[11px] tracking-[0.15em] uppercase text-on-surface-variant mt-1">${n("critical")} critical · ${n("warning")} warning · ${n("normal")} normal</div>
  </div>`;
}

function cell(c, th, selected, i) {
  const col = tempColor(c.temperature_c, th);
  const fg = textOn(col);
  return `<button type="button" data-cell="${esc(c.rack_id)}" class="heat-tile group relative overflow-hidden rounded-lg p-3 text-left min-h-[118px] flex flex-col justify-between focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper ${selected ? "ring-2 ring-offset-2 ring-paper ring-offset-ink" : ""} ${c.status === "critical" && !selected ? "crit-pulse" : ""}"
      ${c.status === "critical" ? 'data-critical="1"' : ""} data-glow="0 10px 32px -10px rgba(${col[0]},${col[1]},${col[2]},0.5)"
      style="background:${rgb(col)};color:${fg};${selected ? "" : `box-shadow:0 10px 32px -10px rgba(${col[0]},${col[1]},${col[2]},0.5)`}"
      title="${esc(c.rack_id)}: ${temp(c.temperature_c)} · ${watts(c.power_consumption_w)} · ${ms(c.airflow_m_s)} · ${pct(c.server_utilization_pct)} · cooling ${watts(c.cooling_power_w)}">
    <div class="flex justify-between items-center font-mono-tg text-[11px] tracking-[0.15em]">${esc(c.rack_id)}${c.is_anomaly ? `<span title="Residual ${signed(c.residual_c, 2, " °C")} above model">${icon("troubleshoot", "icon-xs")}</span>` : c.status !== "normal" ? `<span class="w-1.5 h-1.5 rounded-full" style="background:${fg}"></span>` : ""}</div>
    <div class="text-[28px] leading-none font-semibold">${num(c.temperature_c, 1)}<span class="text-body-sm ml-0.5 opacity-80">°C</span></div>
    <div class="text-[11px] opacity-85">${num(c.power_consumption_w, 0)} W · ${num(c.airflow_m_s, 2)} m/s</div>
    <span class="heat-shade" aria-hidden="true"></span>
  </button>`;
}

function stopPlay() {
  state.playing = false;
  clearInterval(playTimer);
  playTimer = null;
}

async function renderPanel(el, ctx, th, rackId) {
  const box = el.querySelector("#rack-panel");
  if (!box || !rackId) return;
  try {
    const [d, list, recs] = await Promise.all([api.rack(rackId, "all"), api.racks({}), api.recommendations()]);
    if (!ctx.isCurrent()) return;
    const latest = list.racks.filter((r) => r.reporting_at_latest);
    const fleet = {
      avgTemp: latest.reduce((s, r) => s + r.temperature_c, 0) / (latest.length || 1),
      avgAirflow: latest.reduce((s, r) => s + r.airflow_m_s, 0) / (latest.length || 1),
    };
    box.innerHTML = `<div class="card card-pad space-y-5 fade-in">
      <div class="flex items-start justify-between gap-3 flex-wrap">
        <div><div class="font-mono-tg text-[10px] tracking-[0.25em] uppercase text-on-surface-variant">Selected rack · latest reading ${fmtShort(d.latest.timestamp)}</div>
          <h3 class="text-headline-xl">${esc(d.rack_id)}</h3><div class="flex gap-2 mt-1">${statusChip(d.latest.status)}${riskChip(d.forecast.risk_level)}</div></div>
      </div>
      ${rackDetailBody(d, { th, fleet, recs: recs.recommendations })}
    </div>`;
    panelChart?.destroy();
    panelChart = drawRackChart(box, d, th);
    bindRecActions(box, () => { ctx.refreshShell(); renderPanel(el, ctx, th, rackId); });
  } catch (e) {
    box.innerHTML = `<div class="card card-pad text-crit">${esc(e.message)}</div>`;
  }
}

async function render(el, ctx) {
  const [h, meta] = await Promise.all([api.heatmap(state.timestamp || undefined), api.meta()]);
  if (!ctx.isCurrent()) return;
  const th = meta.thresholds;
  const stamps = h.available_timestamps;
  const idx = stamps.indexOf(h.timestamp);
  if (!state.selected || !h.cells.find((c) => c.rack_id === state.selected)) {
    state.selected = [...h.cells].sort((a, b) => b.temperature_c - a.temperature_c)[0]?.rack_id;
  }
  const m = h.anomaly_model;
  const cols = Math.min(h.grid_columns + 1, 5);
  el.innerHTML = `
    ${pageHeader("Thermal Heatmap", `Inlet temperature across the floor at one reading. ${h.topology_loaded ? "Laid out by the provided topology." : "No topology file is loaded, so racks are shown in a plain grid (rows, aisles and CRAH zones are not in the data)."}`)}
    <div class="card card-pad space-y-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2">
          <button class="btn-secondary" data-step="-1" ${idx <= 0 ? "disabled" : ""} aria-label="Previous reading">${icon("chevron_left", "icon-sm")}</button>
          <div class="min-w-[200px] text-center"><div class="font-mono-tg text-[10px] tracking-[0.25em] text-on-surface-variant">READING ${idx + 1} / ${stamps.length}</div><div class="text-headline-sm">${fmtTs(h.timestamp)}</div></div>
          <button class="btn-secondary" data-step="1" ${idx >= stamps.length - 1 ? "disabled" : ""} aria-label="Next reading">${icon("chevron_right", "icon-sm")}</button>
          <button class="btn-primary" data-play aria-pressed="${state.playing}">${icon(state.playing ? "pause" : "play_arrow", "icon-sm")}${state.playing ? "Pause" : "Play history"}</button>
          <button class="btn-secondary" data-step="latest" ${idx === stamps.length - 1 ? "disabled" : ""}>Latest</button>
        </div>
        <div class="flex-1 min-w-[220px] flex items-center gap-1" role="group" aria-label="Readings timeline">
          ${stamps.map((s, i) => `<button class="flex-1 h-2 rounded-full transition-colors ${i === idx ? "bg-primary-container" : i < idx ? "bg-primary-container/40" : "bg-surface-container-high"} hover:bg-primary-container/70" data-jump="${i}" title="${fmtShort(s)}"></button>`).join("")}
        </div>
      </div>
      <div id="floor" class="relative rounded-lg border border-outline-variant bg-ink p-4 sm:p-6 overflow-hidden">
        <div class="tech-grid pointer-events-none absolute inset-0 opacity-70" aria-hidden="true"></div>
        ${floorSweep()}
        <div class="relative grid gap-3" style="grid-template-columns: repeat(${cols}, minmax(0, 1fr))">${h.cells.map((c, i) => cell(c, th, c.rack_id === state.selected, i)).join("")}</div>
      </div>
      ${legend(th, h.cells)}
    </div>
    <div id="rack-panel"></div>
    <div class="card card-pad text-body-sm space-y-1">
      <div class="card-title">Anomaly model</div>
      <div class="font-mono-tg text-label-md">${esc(m.formula)}</div>
      ${m.available
        ? `<div>${esc(m.model)} · n = ${m.n_samples} · R² = ${num(m.r_squared, 3)} · residual σ = ${num(m.residual_std, 3)} °C · flag when residual &gt; ${num(m.residual_std_multiplier, 1)}σ = ${num(m.threshold_c, 2)} °C</div>`
        : `<div class="text-on-surface-variant">${esc(m.reason)}</div>`}
      <p class="muted-note">The expectation is fitted on all readings, so the same model applies at every timestamp you step through.</p>
    </div>`;

  const go = (ts) => { state.timestamp = ts; return render(el, ctx); };
  el.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => {
    stopPlay();
    if (b.dataset.step === "latest") return go(null);
    go(stamps[idx + Number(b.dataset.step)]);
  }));
  el.querySelectorAll("[data-jump]").forEach((b) => b.addEventListener("click", () => { stopPlay(); go(stamps[Number(b.dataset.jump)]); }));
  el.querySelector("[data-play]").addEventListener("click", () => {
    if (state.playing) { stopPlay(); return render(el, ctx); }
    state.playing = true;
    let i = idx >= stamps.length - 1 ? 0 : idx + 1;
    go(stamps[i]);
    playTimer = setInterval(() => {
      if (!ctx.isCurrent()) return stopPlay();
      i += 1;
      if (i >= stamps.length) { stopPlay(); return render(el, ctx); }
      go(stamps[i]);
    }, 1800);
  });
  el.querySelectorAll("[data-cell]").forEach((b) => b.addEventListener("click", () => {
    state.selected = b.dataset.cell;
    el.querySelectorAll("[data-cell]").forEach((x) => {
      const on = x.dataset.cell === state.selected;
      ["ring-2", "ring-offset-2", "ring-paper", "ring-offset-ink"].forEach((k) => x.classList.toggle(k, on));
      x.style.boxShadow = on ? "" : x.dataset.glow;
      if (x.dataset.critical) x.classList.toggle("crit-pulse", !on);
    });
    renderPanel(el, ctx, th, state.selected);
    el.querySelector("#rack-panel").scrollIntoView({ behavior: "smooth", block: "start" });
  }));
  renderPanel(el, ctx, th, state.selected);
}

export default { render, skipTick: () => state.playing || state.timestamp !== null, destroy() { stopPlay(); panelChart?.destroy(); panelChart = null; } };
