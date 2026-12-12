import { api } from "../api.js";
import { esc, icon, num, kw, fmtTs, pageHeader, statusChip, recTypeChip, REC_TYPE, toast } from "../ui.js";
import { bindRecButtons } from "./overview.js";

const state = { type: "", status: "" };

function evidenceTable(ev) {
  const rows = Object.entries(ev).filter(([, v]) => v !== null && v !== undefined && v !== "");
  return `<table class="tbl mt-2"><tbody>${rows.map(([k, v]) => `<tr><td class="text-on-surface-variant font-mono text-label-md">${esc(k)}</td><td>${esc(typeof v === "number" ? v.toLocaleString("en-GB", { maximumFractionDigits: 4 }) : v)}</td></tr>`).join("")}</tbody></table>`;
}

function recRow(r) {
  return `<div class="card card-pad space-y-2 ${r.status !== "open" ? "opacity-70" : ""}">
    <div class="flex items-start justify-between gap-3 flex-wrap">
      <div class="flex items-center gap-2 flex-wrap"><span class="chip bg-surface-container text-on-surface">#${r.priority}</span>${recTypeChip(r.type)}<span class="text-headline-sm">${esc(r.title)}</span></div>
      <span class="chip ${r.status === "open" ? "bg-sky-50 text-cool" : r.status === "acknowledged" ? "bg-emerald-50 text-ok" : "bg-surface-container text-on-surface-variant"}">${esc(r.status)}</span>
    </div>
    <p class="text-body-md"><b>Action:</b> ${esc(r.action)}</p>
    <p class="text-body-sm text-on-surface-variant">${esc(r.rationale)}</p>
    <div class="text-body-sm"><b>Estimated cooling change:</b> ${r.estimated_cooling_kw_delta === null ? `<span class="text-on-surface-variant">not estimated. ${esc(r.estimated_cooling_kw_delta_reason)}</span>` : kw(r.estimated_cooling_kw_delta, 3)}</div>
    <details class="text-body-sm"><summary class="cursor-pointer text-primary">Evidence (data values that triggered this)</summary>${evidenceTable(r.evidence)}</details>
    <div class="flex gap-2 pt-1">
      <button class="btn-primary" data-ack="${esc(r.id)}" ${r.status !== "open" ? "disabled" : ""}>${icon("task_alt", "icon-sm")}Acknowledge</button>
      <button class="btn-secondary" data-dismiss="${esc(r.id)}" ${r.status === "dismissed" ? "disabled" : ""}>Dismiss</button>
      ${r.status_changed_at_utc ? `<span class="muted-note self-center">updated ${esc(r.status_changed_at_utc.slice(0, 16).replace("T", " "))} UTC</span>` : ""}
    </div>
  </div>`;
}

async function render(el, ctx) {
  const [sum, recs] = await Promise.all([api.optimizationSummary(), api.recommendations({ type: state.type, status: state.status })]);
  if (!ctx.isCurrent()) return;
  const ce = sum.cooling_effect_model;
  el.innerHTML = `
    ${pageHeader("Cooling Optimization", `Rule-based recommendations from the readings at ${fmtTs(sum.as_of)}.`)}
    <div class="card card-pad border-amber-300 bg-amber-50/40 flex gap-3 text-body-md">${icon("verified_user", "text-amber-700")}<div><b>${esc(sum.disclaimer)}</b> Acknowledge and Dismiss only record your decision.</div></div>
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <div class="card p-4"><div class="kpi-label mb-2">Thermal safety</div><div class="mt-1">${statusChip(sum.thermal_safety_status)}</div><div class="muted-note mt-2">Worst rack status at the latest reading</div></div>
      <div class="card p-4"><div class="kpi-label mb-2">Cooling power now</div><div class="text-headline-lg">${kw(sum.current_cooling_kw, 3)}</div><div class="muted-note">for ${kw(sum.current_it_kw, 3)} of IT load</div></div>
      <div class="card p-4"><div class="kpi-label mb-2">Eligible for reduction</div><div class="text-headline-lg">${sum.eligible_for_reduction.length}</div><div class="muted-note">${sum.eligible_for_reduction.map(esc).join(", ") || "none"}</div></div>
      <div class="card p-4"><div class="kpi-label mb-2">Recommendations</div><div class="text-body-md space-y-0.5 mt-1">${Object.entries(sum.recommendation_counts).map(([k, v]) => `<div class="flex justify-between"><span>${REC_TYPE[k].label}</span><b>${v}</b></div>`).join("")}</div></div>
    </div>
    <div class="grid grid-cols-1 xl:grid-cols-3 gap-6" data-reveal>
      <div class="xl:col-span-2 space-y-4">
        <div class="flex flex-wrap gap-2 items-center">
          <select class="input" id="f-type"><option value="">All types</option>${Object.entries(REC_TYPE).map(([k, v]) => `<option value="${k}" ${state.type === k ? "selected" : ""}>${v.label}</option>`).join("")}</select>
          <select class="input" id="f-status">${["", "open", "acknowledged", "dismissed"].map((s) => `<option value="${s}" ${state.status === s ? "selected" : ""}>${s || "All statuses"}</option>`).join("")}</select>
          <span class="muted-note">${recs.count} shown</span>
        </div>
        ${recs.recommendations.map(recRow).join("") || `<div class="card card-pad muted-note">No recommendations match.</div>`}
      </div>
      <div class="space-y-6">
        <div class="card card-pad space-y-2">
          <h3 class="card-title">Safety guardrails</h3>
          <ul class="space-y-2 text-body-sm">${sum.guardrails.map((g) => `<li class="flex gap-2"><span class="chip bg-surface-container text-on-surface h-fit">${esc(g.id)}</span><span>${esc(g.rule)}</span></li>`).join("")}</ul>
        </div>
        <div class="card card-pad space-y-2">
          <h3 class="card-title">Blocked from reduction</h3>
          ${sum.blocked_from_reduction.map((b) => `<details class="text-body-sm border-b border-surface-container-high pb-1"><summary class="cursor-pointer"><b>${esc(b.rack_id)}</b> · ${b.reasons.length} guardrail${b.reasons.length > 1 ? "s" : ""}</summary><ul class="list-disc pl-5 text-on-surface-variant mt-1">${b.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></details>`).join("") || `<p class="muted-note">None.</p>`}
        </div>
        <div class="card card-pad space-y-1 text-body-sm">
          <h3 class="card-title">Cooling-effect estimate</h3>
          <div class="font-mono text-label-md">${esc(ce.formula)}</div>
          <div>coefficient ${num(ce.coefficient_c_per_w, 4)} °C/W · t = ${num(ce.t_statistic, 2)} · n = ${ce.n_samples}</div>
          <p class="${ce.available ? "text-ok" : "text-on-surface-variant"}">${ce.available ? "Usable: cooling deltas are estimated from this coefficient." : esc(ce.reason)}</p>
        </div>
      </div>
    </div>`;

  el.querySelector("#f-type").addEventListener("change", (e) => { state.type = e.target.value; render(el, ctx); });
  el.querySelector("#f-status").addEventListener("change", (e) => { state.status = e.target.value; render(el, ctx); });
  bindRecButtons(el, () => render(el, ctx).catch((e) => toast(e.message, "error")));
}

export default { render, destroy() {} };
