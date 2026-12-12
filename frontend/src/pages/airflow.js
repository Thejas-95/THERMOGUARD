// Airflow loop: cooling unit -> cooled supply air -> rack inlet -> servers add heat -> fan exhaust ->
// back to the cooling unit. Every value comes from GET /airflow-loop and carries its provenance:
// measured (a CSV column), calculated (formula shown), or not available (reason shown).
// The moving dashes only illustrate direction; their speed is scaled to the measured airflow.
import { api } from "../api.js";
import { esc, icon, num, fmtShort, pageHeader, panelHead, statusChip } from "../ui.js";

const state = { rack: null, mounted: false, seq: 0 };
const DIGITS = { "°C": 1, W: 0, "m/s": 2, "m³/s": 3, "W/W": 2, racks: 0 };
const PROV = {
  measured: { label: "Measured", cls: "text-electric border-electric/40 bg-electric/10" },
  calculated: { label: "Calculated", cls: "text-steel border-paper/20 bg-paper/5" },
  not_available: { label: "Not available", cls: "text-warn border-warn/40 bg-warn/10" },
};

const fmt = (s) => (s && s.value !== null && s.value !== undefined ? `${num(s.value, DIGITS[s.unit] ?? 2)} ${s.unit}` : "—");
const chip = (p) => `<span class="inline-flex items-center px-1.5 py-0.5 rounded border font-mono text-[9px] tracking-[0.16em] uppercase ${PROV[p].cls}">${PROV[p].label}</span>`;

function note(s) {
  if (s.provenance === "not_available") return `<span class="text-warn">${esc(s.reason)}</span>`;
  const bits = [];
  if (s.source_column) bits.push(`from <span class="font-mono">${esc(s.source_column)}</span>`);
  if (s.formula) bits.push(`<span class="font-mono">${esc(s.formula)}</span>`);
  if (s.assumption) bits.push(`Assumes: ${esc(s.assumption)}`);
  return bits.join(" · ");
}

function stageRow(s) {
  return `<li class="py-3 flex gap-4 justify-between">
    <div class="min-w-0"><div class="text-[13px] font-semibold">${esc(s.label)}</div><div class="text-[11px] text-steel mt-1 leading-relaxed">${note(s)}</div></div>
    <div class="text-right shrink-0"><div class="text-[17px] font-bold tabular-nums">${fmt(s)}</div><div class="mt-1">${chip(s.provenance)}</div></div>
  </li>`;
}

/** SVG loop. Text nodes carry data-k so a replay step can update them without rebuilding the drawing. */
function diagram() {
  const label = (x, y, k, anchor = "middle") => `
    <text x="${x}" y="${y}" text-anchor="${anchor}" class="fill-steel" style="font:500 10px 'JetBrains Mono',monospace;letter-spacing:.18em" data-k="${k}-label"></text>
    <text x="${x}" y="${y + 22}" text-anchor="${anchor}" class="fill-paper" style="font:700 19px Inter,sans-serif" data-k="${k}-value"></text>
    <text x="${x}" y="${y + 38}" text-anchor="${anchor}" style="font:500 9px 'JetBrains Mono',monospace;letter-spacing:.16em" data-k="${k}-prov"></text>`;
  return `
  <svg viewBox="0 0 920 380" class="w-full h-auto" role="img" aria-labelledby="loop-title">
    <title id="loop-title">Airflow loop from the cooling unit through the rack and back</title>
    <defs>
      <marker id="arrow-cold" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#3478FF"/></marker>
      <marker id="arrow-hot" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#F5A524"/></marker>
    </defs>
    <!-- ducts -->
    <path d="M222 150 H588" stroke="#3478FF" stroke-opacity=".18" stroke-width="18" fill="none" stroke-linecap="round"/>
    <path d="M222 150 H588" stroke="#3478FF" stroke-width="2.5" fill="none" class="flow-dash" marker-end="url(#arrow-cold)"/>
    <path d="M826 190 H872 V336 H130 V252" stroke="#F5A524" stroke-opacity=".16" stroke-width="18" fill="none" stroke-linejoin="round" stroke-linecap="round"/>
    <path d="M826 190 H872 V336 H130 V252" stroke="#F5A524" stroke-width="2.5" fill="none" class="flow-dash" stroke-linejoin="round" marker-end="url(#arrow-hot)"/>
    <!-- cooling unit -->
    <rect x="40" y="110" width="182" height="142" rx="4" fill="#0B0D13" stroke="#FFFFFF" stroke-opacity=".18"/>
    <g transform="translate(131 156)" stroke="#3478FF" stroke-width="1.6" stroke-linecap="round">
      <path d="M0 -16V16M-14 -8L14 8M-14 8L14 -8"/>
    </g>
    <text x="131" y="196" text-anchor="middle" class="fill-paper" style="font:700 11px 'JetBrains Mono',monospace;letter-spacing:.2em">COOLING UNIT</text>
    <text x="131" y="218" text-anchor="middle" class="fill-paper" style="font:700 17px Inter,sans-serif" data-k="cooling-value"></text>
    <text x="131" y="236" text-anchor="middle" style="font:500 9px 'JetBrains Mono',monospace;letter-spacing:.16em" data-k="cooling-prov"></text>
    <!-- rack with servers -->
    <rect x="588" y="80" width="200" height="220" rx="4" fill="#11141C" stroke="#FFFFFF" stroke-opacity=".22" data-k="rack-box"/>
    ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="604" y="${100 + i * 26}" width="168" height="16" rx="2" fill="#FFFFFF" fill-opacity=".05" stroke="#FFFFFF" stroke-opacity=".1"/><circle cx="762" cy="${108 + i * 26}" r="2" class="live-dot" fill="#3478FF"/>`).join("")}
    <text x="688" y="72" text-anchor="middle" class="fill-paper" style="font:700 12px 'JetBrains Mono',monospace;letter-spacing:.2em" data-k="rack-name"></text>
    <!-- fan -->
    <g transform="translate(808 190)">
      <circle r="20" fill="#0B0D13" stroke="#F5A524" stroke-opacity=".7"/>
      <g class="fan-spin" fill="#F5A524" fill-opacity=".85">
        <path d="M0 0 C4 -6 4 -14 0 -16 C-3 -12 -3 -5 0 0Z"/><path d="M0 0 C4 -6 4 -14 0 -16 C-3 -12 -3 -5 0 0Z" transform="rotate(120)"/><path d="M0 0 C4 -6 4 -14 0 -16 C-3 -12 -3 -5 0 0Z" transform="rotate(240)"/>
      </g>
    </g>
    <!-- value labels -->
    ${label(405, 92, "supply")}
    ${label(405, 188, "inlet")}
    ${label(688, 326, "heat")}
    ${label(500, 290, "exhaust")}
  </svg>`;
}

function setText(el, k, text, color) {
  const n = el.querySelector(`[data-k="${k}"]`);
  if (!n) return;
  n.textContent = text;
  if (color) n.setAttribute("fill", color);
}

const PROV_COLOR = { measured: "#3478FF", calculated: "#A8B0C0", not_available: "#F5A524" };

function paint(el, d) {
  const st = Object.fromEntries(d.rack.stages.map((s) => [s.key, s]));
  const put = (k, title, s) => {
    setText(el, `${k}-label`, title);
    setText(el, `${k}-value`, fmt(s));
    setText(el, `${k}-prov`, PROV[s.provenance].label.toUpperCase(), PROV_COLOR[s.provenance]);
  };
  put("supply", "COOLED SUPPLY AIR", st.supply_air_c);
  put("inlet", "SERVER INLET", st.inlet_air_c);
  put("heat", "HEAT ADDED", st.heat_added_w);
  put("exhaust", "HOT EXHAUST (FAN)", st.exhaust_air_c);
  setText(el, "cooling-value", fmt(st.cooling_power_w));
  setText(el, "cooling-prov", PROV[st.cooling_power_w.provenance].label.toUpperCase(), PROV_COLOR[st.cooling_power_w.provenance]);
  setText(el, "rack-name", d.rack.rack_id);
  const statusColor = { critical: "#FF3B30", warning: "#F5A524", normal: "#FFFFFF" }[d.rack.status];
  el.querySelector('[data-k="rack-box"]')?.setAttribute("stroke", statusColor);

  // Dash speed: one cycle takes 4.8 / airflow seconds (scaled for display, not physical speed).
  const v = st.airflow_m_s?.value;
  const svg = el.querySelector("#loop-svg");
  if (svg && v > 0) svg.style.setProperty("--flow-dur", `${(4.8 / v).toFixed(2)}s`);

  const pick = el.querySelector("#rack-pick");
  if (pick) {
    const existing = Array.from(pick.options).map((o) => o.value);
    if (existing.join("\0") !== d.rack_ids.join("\0")) {
      pick.innerHTML = d.rack_ids.map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join("");
    }
    if (pick.value !== d.rack.rack_id) pick.value = d.rack.rack_id;
  }

  el.querySelector("#loop-head").innerHTML = `
    <div class="flex flex-wrap items-center gap-3">
      <span class="text-[15px] font-bold">${esc(d.rack.rack_id)}</span>${statusChip(d.rack.status)}
      <span class="muted-note">Reading ${fmtShort(d.rack.timestamp)}${d.rack.reporting_at_latest ? "" : " · this rack did not report at the latest reading"}</span>
    </div>
    <span class="font-mono text-[10px] tracking-[0.18em] uppercase text-steel">Airflow ${fmt(st.airflow_m_s)} · animation speed scaled to it</span>`;
  el.querySelector("#rack-stages").innerHTML = d.rack.stages.map(stageRow).join("");
  el.querySelector("#facility-stages").innerHTML = d.facility.map(stageRow).join("");
}

async function load(requestedRack = state.rack) {
  const mySeq = ++state.seq;
  const d = await api.airflowLoop(requestedRack);
  if (!state.mounted || mySeq !== state.seq) return null;
  state.rack = d.rack.rack_id;
  return d;
}

async function render(el, ctx) {
  state.mounted = true;
  const d = await load(state.rack);
  if (!d || !ctx.isCurrent()) return;
  const area = d.constants.rack_inlet_area_m2;
  el.innerHTML = `
    ${pageHeader("Airflow Loop", "Cooled air enters the front of the rack, the servers warm it as they draw power, the fans push it out the back, and the cooling unit removes that heat before sending the same air round again.",
      `<label class="flex items-center gap-2"><span class="kpi-label">Rack</span>
        <select id="rack-pick" class="bg-ink border border-paper/15 rounded px-2.5 py-1.5 font-mono text-[12px]">${d.rack_ids.map((r) => `<option value="${esc(r)}" ${r === d.rack.rack_id ? "selected" : ""}>${esc(r)}</option>`).join("")}</select></label>`)}
    <section class="card overflow-hidden">
      <div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-paper/10" id="loop-head"></div>
      <div class="p-4 lg:p-6 bg-ink/40" id="loop-svg">${diagram()}</div>
      <div class="px-4 py-3 border-t border-paper/10 flex flex-wrap gap-x-6 gap-y-2 text-[12px] text-steel">
        <span class="flex items-center gap-2"><span class="w-5 h-0.5 bg-electric"></span>Cooled air to the server</span>
        <span class="flex items-center gap-2"><span class="w-5 h-0.5 bg-warn"></span>Hot air back to the cooling unit</span>
        <span class="flex items-center gap-2">${chip("measured")} read from the CSV</span>
        <span class="flex items-center gap-2">${chip("calculated")} formula shown below</span>
        <span class="flex items-center gap-2">${chip("not_available")} reason shown below</span>
      </div>
    </section>
    <div class="grid grid-cols-1 xl:grid-cols-5 gap-6" data-reveal>
      <section class="card xl:col-span-3">${panelHead("Around the loop for this rack")}<ul class="px-4 divide-y divide-paper/10" id="rack-stages"></ul></section>
      <div class="xl:col-span-2 space-y-6">
        <section class="card">${panelHead("Whole facility at this reading")}<ul class="px-4 divide-y divide-paper/10" id="facility-stages"></ul></section>
        <section class="card card-pad space-y-3 text-[13px]">
          <div class="card-title">How the hot side is worked out</div>
          <p class="text-steel">The CSV measures air <em>speed</em> (m/s), not volume. The exhaust temperature needs the volume of air, so it needs the open area the air passes through:</p>
          <p class="font-mono text-[12px] bg-ink border border-paper/10 rounded px-3 py-2">exhaust = inlet + power ÷ (${d.constants.air_density_kg_m3} kg/m³ × airflow × area × ${d.constants.air_specific_heat_j_kg_k} J/kg·K)</p>
          <p class="text-steel">${area === null
            ? `Rack inlet area: <span class="text-warn">not set</span>. Add <span class="font-mono">airflow.rack_inlet_area_m2</span> to config.yaml and the exhaust temperature appears. Until then it stays blank rather than guessed.`
            : `Rack inlet area: <span class="text-paper">${num(area, 3)} m²</span> (config.yaml).`}</p>
          <p class="text-steel">To show measured supply air instead of the inlet value, add a <span class="font-mono">supply_air_temp_c</span> column to the CSV. Blank cells stay "not measured".</p>
        </section>
      </div>
    </div>`;
  paint(el, d);
  el.querySelector("#rack-pick").addEventListener("change", async (e) => {
    state.rack = e.target.value;
    const next = await load(state.rack);
    if (next) paint(el, next);
  });
}

/** Replay step: refresh the numbers only, so the flow animation keeps running smoothly. */
async function tick(el, ctx) {
  if (!el.querySelector("#loop-svg")) return render(el, ctx);
  const d = await load(state.rack);
  if (d && ctx.isCurrent()) paint(el, d);
}

function destroy() {
  state.mounted = false;
  state.seq += 1;
}

export default { render, tick, destroy };
