import "./style.css";
import { api, subscribe, API_BASE } from "./api.js";
import { destroyCharts } from "./charts.js";
import { esc, icon, fmtTs, statusChip, errorPanel, loading, toast } from "./ui.js";
import overview from "./pages/overview.js";
import racks from "./pages/racks.js";
import heatmap from "./pages/heatmap.js";
import predictions from "./pages/predictions.js";
import optimization from "./pages/optimization.js";
import energy from "./pages/energy.js";
import alerts from "./pages/alerts.js";
import assistant from "./pages/assistant.js";

const ROUTES = [
  { path: "overview", label: "Overview", icon: "dashboard", page: overview },
  { path: "racks", label: "Rack Intelligence", icon: "dns", page: racks },
  { path: "heatmap", label: "Thermal Heatmap", icon: "grid_on", page: heatmap },
  { path: "predictions", label: "AI Predictions", icon: "query_stats", page: predictions },
  { path: "optimization", label: "Cooling Optimization", icon: "ac_unit", page: optimization },
  { path: "energy", label: "Energy Analytics", icon: "bolt", page: energy },
  { path: "alerts", label: "Alerts & Events", icon: "notifications", page: alerts },
  { path: "assistant", label: "Ask THERMOGUARD", icon: "forum", page: assistant },
];

const shell = { meta: null, unread: null, status: null, stream: "connecting" };

function layout() {
  document.getElementById("root").innerHTML = `
  <aside class="hidden md:flex flex-col h-screen w-64 bg-sidebar fixed top-0 left-0 z-40 select-none">
    <div class="p-4 flex flex-col h-full">
      <a href="#/overview" class="flex items-center gap-3 px-2 py-3 mb-4">
        <div class="w-8 h-8 rounded bg-primary flex items-center justify-center text-white">${icon("bolt", "icon-sm")}</div>
        <div><div class="text-headline-md text-surface-bright tracking-wide">THERMOGUARD</div><div class="text-body-sm text-surface-variant">DC Thermal Intelligence</div></div>
      </a>
      <nav class="space-y-1 flex-1 overflow-y-auto" id="nav">
        ${ROUTES.map((r) => `<a class="nav-link" href="#/${r.path}" data-route="${r.path}">${icon(r.icon)}<span>${r.label}</span>${r.path === "alerts" ? `<span id="nav-unread" class="ml-auto"></span>` : ""}</a>`).join("")}
      </nav>
      <div class="pt-4 border-t border-white/10 text-body-sm text-surface-variant space-y-1" id="side-meta"></div>
    </div>
  </aside>
  <div class="md:ml-64 flex flex-col min-h-screen">
    <header class="sticky top-0 z-30 bg-surface border-b border-outline-variant flex flex-wrap gap-3 justify-between items-center px-6 py-3">
      <div class="flex items-center gap-4 flex-wrap">
        <div class="flex items-center gap-2"><span class="text-headline-lg text-primary">THERMOGUARD</span><span class="text-outline">/</span><span class="text-body-md text-on-surface-variant" id="crumb"></span></div>
        <div class="flex items-center gap-2 px-3 py-1 bg-surface-container-high rounded border border-outline-variant text-body-sm" id="sys-status"></div>
      </div>
      <div class="flex items-center gap-4">
        <div class="flex items-center gap-2 text-body-sm text-on-surface-variant" id="as-of" title="All times and ranges are measured from the latest timestamp in the data, not from your clock."></div>
        <div class="flex items-center gap-1 text-body-sm" id="stream-state"></div>
        <a href="#/alerts" class="p-2 rounded hover:bg-surface-container relative text-on-surface-variant hover:text-primary" aria-label="Alerts">${icon("notifications")}<span id="bell-dot"></span></a>
      </div>
    </header>
    <nav class="md:hidden flex overflow-x-auto gap-1 px-3 py-2 bg-sidebar">${ROUTES.map((r) => `<a class="nav-link !py-1.5 whitespace-nowrap" href="#/${r.path}" data-route="${r.path}">${r.label}</a>`).join("")}</nav>
    <main class="p-6 space-y-6 flex-1" id="page"></main>
    <footer class="px-6 py-4 border-t border-outline-variant text-body-sm text-on-surface-variant flex flex-wrap justify-between gap-2" id="footer"></footer>
  </div>`;
}

function renderShell() {
  const m = shell.meta;
  document.getElementById("as-of").innerHTML = m ? `${icon("schedule", "icon-sm")}<span>Data as of <b class="text-on-surface">${fmtTs(m.as_of)}</b></span>` : "";
  document.getElementById("sys-status").innerHTML = shell.status
    ? `${icon("hub", "icon-sm text-primary")}<span class="font-semibold">${m ? m.rack_count : "–"} racks</span>${statusChip(shell.status)}`
    : `<span class="text-on-surface-variant">Status loading…</span>`;
  const n = shell.unread?.unread_count ?? 0;
  document.getElementById("bell-dot").innerHTML = n ? `<span class="absolute top-0.5 right-0.5 min-w-4 h-4 px-1 rounded-full bg-crit text-white text-[10px] leading-4 text-center">${n}</span>` : "";
  document.getElementById("nav-unread").innerHTML = n ? `<span class="chip bg-crit text-white">${n}</span>` : "";
  const streamColor = shell.stream === "connected" ? "bg-ok" : "bg-warn";
  document.getElementById("stream-state").innerHTML = `<span class="w-2 h-2 rounded-full ${streamColor}"></span><span class="text-on-surface-variant" title="Server-Sent Events: the dashboard refreshes only when new real readings are ingested.">${shell.stream === "connected" ? "Listening for new data" : "Reconnecting…"}</span>`;
  document.getElementById("side-meta").innerHTML = m
    ? `<div>${icon("database", "icon-xs")} ${esc(m.data_source)}</div><div>${m.row_count} readings · ${m.timestamp_count} timestamps</div><div>${fmtTs(m.first_timestamp)} →<br/>${fmtTs(m.latest_timestamp)}</div>`
    : "";
  document.getElementById("footer").innerHTML = `<span>THERMOGUARD · data source: ${esc(m?.data_source ?? "—")} · ${m ? `${m.row_count} rows, sampling interval ${m.sampling_interval_hours ?? "n/a"} h` : ""}</span>
    <span>Recommendation-only. This system does not connect to or control any cooling hardware.</span>`;
}

async function refreshShell() {
  try {
    const [meta, unread, summary] = await Promise.all([api.meta(), api.unreadCount(), api.optimizationSummary()]);
    Object.assign(shell, { meta, unread, status: summary.thermal_safety_status });
  } catch {
    /* page-level error panel reports connectivity */
  }
  renderShell();
}

let current = null;
let renderToken = 0;

async function route() {
  const path = (location.hash.replace(/^#\/?/, "").split("?")[0] || "overview").split("/")[0];
  const r = ROUTES.find((x) => x.path === path) || ROUTES[0];
  document.querySelectorAll("[data-route]").forEach((a) => a.classList.toggle("active", a.dataset.route === r.path));
  document.getElementById("crumb").textContent = r.label;
  document.title = `${r.label} · THERMOGUARD`;
  current?.page.destroy?.();
  destroyCharts();
  current = r;
  const el = document.getElementById("page");
  const token = ++renderToken;
  el.innerHTML = loading();
  try {
    await r.page.render(el, { refreshShell, isCurrent: () => token === renderToken });
  } catch (err) {
    if (token !== renderToken) return;
    console.error(err);
    el.innerHTML = errorPanel(err);
    el.querySelector("[data-action=retry]")?.addEventListener("click", () => {
      refreshShell();
      route();
    });
  }
}

layout();
renderShell();
window.addEventListener("hashchange", route);
refreshShell();
route();

subscribe(
  (event) => {
    toast(`New readings ingested (${event.accepted} rows). Data now as of ${fmtTs(event.as_of)}.`);
    refreshShell();
    route();
  },
  (state) => {
    shell.stream = state;
    renderShell();
  },
);

console.info("THERMOGUARD API:", API_BASE);
