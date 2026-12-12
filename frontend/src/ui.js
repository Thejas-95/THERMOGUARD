// Presentation helpers. No helper here invents values: missing data renders as "—" plus the API's reason.

export const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const isNum = (v) => typeof v === "number" && Number.isFinite(v);

export function num(v, digits = 1) {
  return isNum(v) ? v.toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits }) : "—";
}

export const temp = (v, d = 1) => (isNum(v) ? `${num(v, d)} °C` : "—");
export const watts = (v) => (isNum(v) ? `${num(v, 1)} W` : "—");
export const kw = (v, d = 2) => (isNum(v) ? `${num(v, d)} kW` : "—");
export const pct = (v, d = 0) => (isNum(v) ? `${num(v, d)}%` : "—");
export const ms = (v) => (isNum(v) ? `${num(v, 2)} m/s` : "—");
export const signed = (v, d = 2, unit = "") => (isNum(v) ? `${v > 0 ? "+" : v < 0 ? "−" : "±"}${num(Math.abs(v), d)}${unit}` : "—");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Timestamps are facility-local as written in the data; we show them as given (no timezone shift). */
export function parseTs(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || "");
  return m ? { y: +m[1], mo: +m[2], d: +m[3], h: m[4], mi: m[5] } : null;
}
export function fmtTs(iso) {
  const t = parseTs(iso);
  return t ? `${t.d} ${MONTHS[t.mo - 1]} ${t.y}, ${t.h}:${t.mi}` : "—";
}
export function fmtTime(iso) {
  const t = parseTs(iso);
  return t ? `${t.h}:${t.mi}` : "—";
}
export function fmtShort(iso) {
  const t = parseTs(iso);
  return t ? `${t.d} ${MONTHS[t.mo - 1]} ${t.h}:${t.mi}` : "—";
}

/** Relative time measured from the latest data timestamp (as_of), never from the browser clock. */
export function relToAsOf(iso, asOf) {
  if (!iso || !asOf) return "";
  const diffMin = Math.round((new Date(asOf + "Z") - new Date(iso + "Z")) / 60000);
  if (diffMin <= 0) return "at latest reading";
  if (diffMin < 60) return `${diffMin} min before latest`;
  const h = diffMin / 60;
  if (h < 48) return `${num(h, Number.isInteger(h) ? 0 : 1)} h before latest`;
  return `${num(h / 24, 1)} d before latest`;
}

export const STATUS = {
  normal: { label: "Normal", dot: "bg-ok", text: "text-ok", chip: "bg-emerald-50 text-ok", border: "border-outline-variant", icon: "check_circle" },
  warning: { label: "Warning", dot: "bg-warn", text: "text-amber-700", chip: "bg-amber-50 text-amber-700", border: "border-amber-300", icon: "warning" },
  critical: { label: "Critical", dot: "bg-crit", text: "text-crit", chip: "bg-red-50 text-crit", border: "border-red-300", icon: "error" },
};

export const BAND = {
  cool: { label: "Cool", fill: "#dbeaf6", text: "text-cool", chip: "bg-sky-50 text-cool" },
  normal: { label: "Normal", fill: "#dff3e8", text: "text-ok", chip: "bg-emerald-50 text-ok" },
  elevated: { label: "Elevated", fill: "#fbefd6", text: "text-amber-700", chip: "bg-amber-50 text-amber-700" },
  critical: { label: "Critical", fill: "#fbe0de", text: "text-crit", chip: "bg-red-50 text-crit" },
};

export const RISK = {
  low: { label: "Low", chip: "bg-emerald-50 text-ok", icon: "check_circle" },
  watch: { label: "Watch", chip: "bg-sky-50 text-cool", icon: "visibility" },
  elevated: { label: "Elevated", chip: "bg-amber-50 text-amber-700", icon: "warning" },
  high: { label: "High", chip: "bg-red-50 text-crit", icon: "error" },
};

export const REC_TYPE = {
  INSPECT: { label: "Inspect", chip: "bg-red-50 text-crit", icon: "search" },
  INCREASE: { label: "Increase cooling", chip: "bg-amber-50 text-amber-700", icon: "ac_unit" },
  REBALANCE: { label: "Rebalance", chip: "bg-violet-50 text-violet-700", icon: "swap_horiz" },
  REDUCE: { label: "Reduce cooling", chip: "bg-emerald-50 text-ok", icon: "energy_savings_leaf" },
};

export const icon = (name, cls = "") => `<span class="material-symbols-outlined ${cls}" aria-hidden="true">${esc(name)}</span>`;

export function statusChip(status) {
  const s = STATUS[status] || STATUS.normal;
  return `<span class="chip ${s.chip}">${icon(s.icon, "icon-xs")}${s.label}</span>`;
}
export function bandChip(band) {
  const b = BAND[band];
  return b ? `<span class="chip ${b.chip}">${b.label}</span>` : "";
}
export function riskChip(risk) {
  const r = RISK[risk];
  return r ? `<span class="chip ${r.chip}">${icon(r.icon, "icon-xs")}${r.label} risk</span>` : `<span class="chip bg-surface-container text-on-surface-variant">No forecast</span>`;
}
export function recTypeChip(type) {
  const t = REC_TYPE[type];
  return `<span class="chip ${t.chip}">${icon(t.icon, "icon-xs")}${t.label}</span>`;
}
export function alertChip(type) {
  if (type === "anomaly") return `<span class="chip bg-violet-50 text-violet-700">${icon("troubleshoot", "icon-xs")}Anomaly</span>`;
  return statusChip(type);
}

/** Render a value that may be null, with the API's reason as a tooltip/note. */
export function nullable(value, formatted, reason) {
  if (value === null || value === undefined) {
    return `<span class="text-on-surface-variant tg-tooltip-anchor" title="${esc(reason || "Not available from the data")}">n/a</span>`;
  }
  return formatted;
}

export function kpiCard({ label, iconName, iconCls = "text-electric", value, valueCls = "", sub = "", title = "" }) {
  return `<div class="card p-4 flex flex-col justify-between gap-3 transition-colors hover:border-paper/20" ${title ? `title="${esc(title)}"` : ""}>
    <div class="flex items-center justify-between"><span class="kpi-label">${esc(label)}</span>${icon(iconName, `icon-sm ${iconCls}`)}</div>
    <div><div class="text-[30px] leading-tight font-bold tracking-tight ${valueCls}">${value}</div><div class="text-body-sm text-steel mt-1 flex items-center gap-1 flex-wrap">${sub}</div></div>
  </div>`;
}

/** Oversized hero figure with hairline rule above (reference "hero stat"). */
export function heroStat({ label, value, unit = "", sub = "", valueCls = "", title = "" }) {
  return `<div class="border-t border-paper/15 pt-4" ${title ? `title="${esc(title)}"` : ""}>
    <div class="kpi-label">${esc(label)}</div>
    <div class="mt-2 flex items-start gap-1.5"><span class="text-[clamp(3rem,6.2vw,5.6rem)] leading-[0.95] font-bold tracking-[-0.04em] ${valueCls}">${value}</span>${unit ? `<span class="text-[15px] text-steel mt-2">${unit}</span>` : ""}</div>
    <div class="text-body-md text-steel mt-2">${sub}</div>
  </div>`;
}

/** Compact divided strip of figures. items: [{label, value, unit?, cls?, title?}] */
export function statStrip(items) {
  const cols = { 3: "lg:grid-cols-3", 4: "lg:grid-cols-4", 5: "lg:grid-cols-5", 6: "lg:grid-cols-6" }[items.length] || "lg:grid-cols-4";
  return `<div class="grid grid-cols-2 sm:grid-cols-3 ${cols} border border-paper/10 rounded divide-x divide-y lg:divide-y-0 divide-paper/10 bg-graphite/40">
    ${items.map((i) => `<div class="px-4 py-3" ${i.title ? `title="${esc(i.title)}"` : ""}><div class="kpi-label">${esc(i.label)}</div>
      <div class="mt-1 text-[22px] font-bold ${i.cls || ""}">${i.value}${i.unit ? `<span class="text-[11px] text-steel font-normal ml-1">${i.unit}</span>` : ""}</div></div>`).join("")}
  </div>`;
}

/** Panel header row: mono uppercase title on the left, optional action on the right. */
export function panelHead(title, right = "") {
  return `<div class="flex items-center justify-between gap-3 px-4 py-3 border-b border-paper/10"><h3 class="card-title">${title}</h3><div class="flex items-center gap-2">${right}</div></div>`;
}

// Two-line display headline (second line in electric blue), as on the reference site.
const HEADLINES = {
  "Data Centre Overview": ["Cooling intelligence.", "Without compromising safety."],
  "Rack Intelligence": ["Every rack.", "Every degree."],
  "Thermal Heatmap": ["The floor,", "in heat."],
  "AI Predictions": ["See the heat", "before it arrives."],
  "Cooling Optimization": ["Less energy.", "Never less margin."],
  "Energy Analytics": ["Measured.", "Then integrated."],
  "Alerts & Events": ["Every crossing.", "On the record."],
  "Ask THERMOGUARD": ["Ask the data.", "Grounded answers only."],
  "Airflow Loop": ["Cool air in.", "Heat out. Round again."],
  "Settings": ["Your cadence.", "Real readings only."],
};

export function pageHeader(title, subtitle, actions = "", crumb = "") {
  const lines = HEADLINES[title] || [title, ""];
  return `<div class="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
    <div class="space-y-5 max-w-5xl">
      <div class="flex items-center gap-2 font-mono text-[11px] tracking-[0.25em] uppercase text-steel"><span class="mark-sq"></span>${esc(title)}${crumb ? ` / ${crumb}` : ""}</div>
      <h2 class="font-extrabold uppercase leading-[0.94] tracking-[-0.035em] text-[clamp(2.4rem,5.6vw,5.25rem)]" aria-label="${esc(title)}">
        <span class="block text-paper" data-line>${esc(lines[0])}</span>${lines[1] ? `<span class="block text-electric" data-line>${esc(lines[1])}</span>` : ""}
      </h2>
      <p class="text-[15px] leading-relaxed text-steel max-w-2xl">${subtitle}</p>
    </div>
    <div class="flex items-center gap-2 flex-wrap">${actions}</div>
  </div>`;
}

export function rangeTabs(current, name = "range") {
  return `<div class="inline-flex gap-1 p-1 border border-paper/10 rounded bg-ink" role="tablist">
    ${["1h", "6h", "24h", "7d"].map((r) => `<button class="tab ${r === current ? "tab-active" : ""}" data-${name}="${r}" role="tab" aria-selected="${r === current}">${r}</button>`).join("")}
  </div>`;
}

export function loading(label = "Loading data…") {
  return `<div class="card card-pad flex items-center gap-3 text-on-surface-variant">${icon("progress_activity", "animate-spin")}<span>${esc(label)}</span></div>`;
}

export function errorPanel(err) {
  const unreachable = err && err.status === 0;
  return `<div class="card card-pad border-red-300 bg-red-50/40">
    <div class="flex items-center gap-2 text-crit font-semibold">${icon("cloud_off")} ${unreachable ? "API unreachable" : "Request failed"}</div>
    <p class="mt-2 text-body-md">${esc(err?.message || String(err))}</p>
    ${unreachable ? `<p class="mt-1 muted-note">The free Render instance sleeps when idle and can take up to a minute to wake. Retry shortly.</p>` : ""}
    <button class="btn-secondary mt-3" data-action="retry">${icon("refresh", "icon-sm")}Retry</button>
  </div>`;
}

let toastTimer;
export function toast(message, kind = "info") {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.setAttribute("role", "status");
    el.className = "fixed bottom-6 right-6 z-[90] max-w-sm px-4 py-3 rounded border border-paper/15 shadow-2xl text-body-md text-white transition-opacity";
    document.body.appendChild(el);
  }
  el.style.background = kind === "error" ? "#7A1C17" : "#0B0D13";
  el.textContent = message;
  el.style.opacity = "1";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.style.opacity = "0"), 4000);
}
