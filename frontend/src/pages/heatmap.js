import { api } from "../api.js";
import { esc, icon, num, temp, watts, pct, ms, signed, fmtTs, fmtTime, pageHeader, BAND, STATUS, nullable } from "../ui.js";

const state = { timestamp: null };

function cell(c) {
  const b = BAND[c.band];
  return `<div class="rounded-lg border ${STATUS[c.status].border} p-3 flex flex-col gap-1 min-h-[140px]" style="background:${b.fill}"
      title="${esc(c.rack_id)}: ${temp(c.temperature_c)} · ${watts(c.power_consumption_w)} · ${ms(c.airflow_m_s)} · ${pct(c.server_utilization_pct)} · cooling ${watts(c.cooling_power_w)}">
    <div class="flex justify-between items-center"><span class="text-headline-sm">${esc(c.rack_id)}</span><span class="text-label-sm ${b.text}">${b.label}</span></div>
    <div class="text-headline-lg ${STATUS[c.status].text}">${temp(c.temperature_c)}</div>
    <div class="text-body-sm text-on-surface-variant">${watts(c.power_consumption_w)} · ${pct(c.server_utilization_pct)} · ${ms(c.airflow_m_s)}</div>
    <div class="text-body-sm">Expected ${nullable(c.model_expectation_c, temp(c.model_expectation_c, 2), c.anomaly_reason)} · residual ${nullable(c.residual_c, signed(c.residual_c, 2, " °C"), c.anomaly_reason)}</div>
    ${c.is_anomaly ? `<div class="chip bg-violet-100 text-violet-800 w-fit">${icon("troubleshoot", "icon-xs")}Anomaly</div>` : ""}
    ${c.zone ? `<div class="muted-note">Row ${esc(c.row ?? "—")} · Zone ${esc(c.zone)}</div>` : ""}
  </div>`;
}

async function render(el, ctx) {
  const h = await api.heatmap(state.timestamp || undefined);
  if (!ctx.isCurrent()) return;
  const stamps = h.available_timestamps;
  const idx = stamps.indexOf(h.timestamp);
  const m = h.anomaly_model;
  el.innerHTML = `
    ${pageHeader("Thermal Heatmap", `Per-rack inlet temperature at one timestamp. ${h.topology_loaded ? "Laid out by the provided topology." : "No topology file is loaded, so racks are shown in a plain grid. Rows, aisles and CRAH zones are not in the data."}`)}
    <div class="card card-pad space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2">
          <button class="btn-secondary" data-step="-1" ${idx <= 0 ? "disabled" : ""} aria-label="Previous timestamp">${icon("chevron_left", "icon-sm")}</button>
          <div class="text-headline-sm min-w-[190px] text-center">${fmtTs(h.timestamp)}</div>
          <button class="btn-secondary" data-step="1" ${idx >= stamps.length - 1 ? "disabled" : ""} aria-label="Next timestamp">${icon("chevron_right", "icon-sm")}</button>
          <button class="btn-secondary" data-step="latest" ${idx === stamps.length - 1 ? "disabled" : ""}>Latest</button>
        </div>
        <input type="range" min="0" max="${stamps.length - 1}" value="${idx}" class="flex-1 min-w-[200px] accent-[#2878b5]" id="ts-slider" aria-label="Timestamp" />
        <span class="muted-note">${idx + 1} of ${stamps.length} readings (${fmtTime(stamps[0])}–${fmtTime(stamps[stamps.length - 1])})</span>
      </div>
      <div class="flex flex-wrap gap-3 text-body-sm">
        ${h.bands.map((b) => `<span class="flex items-center gap-1.5"><span class="w-4 h-4 rounded border border-outline-variant" style="background:${BAND[b.band].fill}"></span>${BAND[b.band].label}: ${b.min_c === null ? `&lt; ${b.max_c}` : b.max_c === null ? `≥ ${b.min_c}` : `${b.min_c}–${b.max_c}`} °C</span>`).join("")}
        <span class="flex items-center gap-1.5">${icon("troubleshoot", "icon-xs text-violet-700")} residual above the anomaly threshold</span>
      </div>
      <div class="grid gap-3" style="grid-template-columns: repeat(${Math.min(h.grid_columns + 1, 5)}, minmax(0, 1fr))">${h.cells.map(cell).join("")}</div>
    </div>
    <div class="card card-pad text-body-sm space-y-1">
      <div class="card-title">Anomaly model</div>
      <div class="font-mono text-label-md">${esc(m.formula)}</div>
      ${m.available
        ? `<div>${esc(m.model)} · n = ${m.n_samples} · R² = ${num(m.r_squared, 3)} · residual σ = ${num(m.residual_std, 3)} °C · flag when residual &gt; ${num(m.residual_std_multiplier, 1)}σ = ${num(m.threshold_c, 2)} °C</div>`
        : `<div class="text-on-surface-variant">${esc(m.reason)}</div>`}
      <p class="muted-note">The expectation is fitted on all readings, so it is the same model for every timestamp you step through.</p>
    </div>`;

  const go = (ts) => { state.timestamp = ts; render(el, ctx); };
  el.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.step === "latest") return go(null);
    go(stamps[idx + Number(b.dataset.step)]);
  }));
  el.querySelector("#ts-slider").addEventListener("change", (e) => go(stamps[Number(e.target.value)]));
}

export default { render, destroy() {} };
