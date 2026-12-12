import "./style.css";
import { api, subscribe, API_BASE } from "./api.js";
import { destroyCharts } from "./charts.js";
import { esc, icon, num, fmtTs, fmtShort, relToAsOf, statusChip, alertChip, errorPanel, loading, toast } from "./ui.js";
import { revealPage, wordRise, countUp, routeProgress } from "./motion.js";
import { playIntro, shouldShowIntro } from "./intro.js";
import { closeRackDrawer } from "./rackpanel.js";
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
  { path: "heatmap", label: "Thermal Heatmap", icon: "grid_on", page: heatmap, badge: "hot" },
  { path: "predictions", label: "AI Predictions", icon: "query_stats", page: predictions, badge: "risk" },
  { path: "optimization", label: "Cooling Optimization", icon: "ac_unit", page: optimization, badge: "open" },
  { path: "energy", label: "Energy Analytics", icon: "bolt", page: energy },
  { path: "alerts", label: "Alerts & Events", icon: "notifications", page: alerts, badge: "unread" },
  { path: "assistant", label: "Ask THERMOGUARD", icon: "forum", page: assistant },
];

const shell = { meta: null, unread: null, status: null, pue: null, badges: {}, stream: "connecting", paused: false, pending: 0 };

function layout() {
  if (localStorage.getItem("tg-nav-collapsed") === "1") document.body.classList.add("nav-collapsed");
  document.getElementById("root").innerHTML = `
  <aside class="tg-side hidden md:flex flex-col h-screen w-64 bg-sidebar fixed top-0 left-0 z-40 select-none">
    <div class="p-4 flex flex-col h-full">
      <a href="#/overview" class="flex items-center gap-3 px-2 py-3 mb-4">
        <div class="w-8 h-8 shrink-0 rounded bg-primary flex items-center justify-center text-white">${icon("bolt", "icon-sm")}</div>
        <div class="nav-label leading-tight"><div class="text-headline-md tracking-wide"><span class="text-surface-bright">THERMO</span><span class="text-primary-fixed-dim">GUARD</span></div><div class="text-body-sm text-surface-variant">DC Thermal Intelligence</div></div>
      </a>
      <div class="nav-label font-mono-tg text-[10px] tracking-[0.25em] text-surface-variant/70 px-3 mb-2">CONTROL ROOM</div>
      <nav class="space-y-1 flex-1 overflow-y-auto" id="nav">
        ${ROUTES.map((r) => `<a class="nav-link" href="#/${r.path}" data-route="${r.path}" title="${r.label}">${icon(r.icon)}<span class="nav-label">${r.label}</span>${r.badge ? `<span class="nav-label ml-auto" data-badge="${r.badge}"></span>` : ""}</a>`).join("")}
      </nav>
      <div class="side-extra rounded-lg border border-white/10 p-3 mb-3" id="side-kpi"></div>
      <div class="side-extra text-body-sm text-surface-variant space-y-1 mb-3" id="side-meta"></div>
      <button class="nav-link w-full" id="collapse-btn" aria-label="Collapse sidebar">${icon("left_panel_close")}<span class="nav-label">Collapse</span></button>
    </div>
  </aside>
  <div class="tg-main md:ml-64 flex flex-col min-h-screen">
    <header class="sticky top-0 z-30 bg-surface/90 backdrop-blur border-b border-outline-variant flex flex-wrap gap-3 justify-between items-center px-6 py-3">
      <div class="flex items-center gap-4 flex-wrap">
        <div class="flex items-center gap-2"><span class="font-mono-tg text-[10px] tracking-[0.25em] text-on-surface-variant">THERMOGUARD</span><span class="text-outline">/</span><span class="text-headline-sm" id="crumb"></span></div>
        <div class="flex items-center gap-2 px-3 py-1 bg-surface-container-high rounded border border-outline-variant text-body-sm" id="sys-status"></div>
      </div>
      <div class="flex items-center gap-3">
        <div class="hidden lg:flex items-center gap-2 text-body-sm text-on-surface-variant" id="as-of" title="All times and ranges are measured from the latest timestamp in the data, not from your clock."></div>
        <button id="live-btn" class="flex items-center gap-2 px-3 py-1.5 rounded border border-outline-variant bg-white font-mono-tg text-[11px] tracking-[0.2em] hover:border-primary-container"></button>
        <div class="relative">
          <button id="bell" class="p-2 rounded hover:bg-surface-container relative text-on-surface-variant hover:text-primary" aria-haspopup="true" aria-expanded="false">${icon("notifications")}<span id="bell-dot"></span></button>
          <div id="notif" class="hidden absolute right-0 mt-2 w-[380px] max-w-[90vw] card shadow-xl z-50"></div>
        </div>
      </div>
    </header>
    <nav class="md:hidden flex overflow-x-auto gap-1 px-3 py-2 bg-sidebar">${ROUTES.map((r) => `<a class="nav-link !py-1.5 whitespace-nowrap" href="#/${r.path}" data-route="${r.path}">${r.label}</a>`).join("")}</nav>
    <main class="p-6 space-y-6 flex-1" id="page"></main>
    <footer class="px-6 py-4 border-t border-outline-variant text-body-sm text-on-surface-variant flex flex-wrap justify-between gap-2" id="footer"></footer>
  </div>`;

  document.getElementById("collapse-btn").addEventListener("click", () => {
    const on = document.body.classList.toggle("nav-collapsed");
    localStorage.setItem("tg-nav-collapsed", on ? "1" : "0");
  });
  document.getElementById("live-btn").addEventListener("click", toggleLive);
  document.getElementById("bell").addEventListener("click", toggleNotifications);
  document.addEventListener("click", (e) => {
    const box = document.getElementById("notif");
    if (!box.classList.contains("hidden") && !e.target.closest("#notif") && !e.target.closest("#bell")) closeNotifications();
  });
  document.addEventListener("keydown", (e) => e.key === "Escape" && closeNotifications());
}

function renderShell() {
  const m = shell.meta;
  document.getElementById("as-of").innerHTML = m ? `${icon("schedule", "icon-sm")}<span>Data as of <b class="text-on-surface">${fmtTs(m.as_of)}</b></span>` : "";
  document.getElementById("sys-status").innerHTML = shell.status
    ? `${icon("hub", "icon-sm text-primary")}<span class="font-semibold">${m ? m.rack_count : "–"} racks</span>${statusChip(shell.status)}`
    : `<span class="text-on-surface-variant">Status loading…</span>`;
  const n = shell.unread?.unread_count ?? 0;
  document.getElementById("bell-dot").innerHTML = n ? `<span class="absolute top-0.5 right-0.5 min-w-4 h-4 px-1 rounded-full bg-crit text-white text-[10px] leading-4 text-center">${n}</span>` : "";
  document.querySelectorAll("[data-badge]").forEach((el) => {
    const v = shell.badges[el.dataset.badge];
    el.innerHTML = v ? `<span class="chip ${el.dataset.badge === "unread" ? "bg-crit text-white" : "bg-white/10 text-surface-bright"}">${v}</span>` : "";
  });
  const live = document.getElementById("live-btn");
  const connected = shell.stream === "connected";
  live.innerHTML = shell.paused
    ? `<span class="w-2 h-2 rounded-full bg-warn"></span>PAUSED${shell.pending ? ` · ${shell.pending} NEW` : ""}`
    : `<span class="w-2 h-2 rounded-full ${connected ? "bg-primary-container live-dot" : "bg-warn"}"></span>${connected ? "LIVE" : "RECONNECTING"}`;
  live.title = shell.paused
    ? "Updates paused. Click to resume and apply newly ingested readings."
    : "Listening for newly ingested readings (Server-Sent Events). The dashboard only changes when real data arrives. Click to pause.";
  live.setAttribute("aria-pressed", String(!shell.paused));
  document.getElementById("side-kpi").innerHTML = shell.pue !== null
    ? `<div class="font-mono-tg text-[10px] tracking-[0.25em] text-surface-variant">PARTIAL PUE</div>
       <div class="text-headline-lg text-surface-bright mt-1">${num(shell.pue, 3)}</div>
       <div class="text-body-sm text-surface-variant">(IT + cooling) ÷ IT at ${m ? fmtShort(m.as_of) : "latest"}</div>`
    : "";
  document.getElementById("side-meta").innerHTML = m
    ? `<div>${icon("database", "icon-xs")} ${esc(m.data_source)}</div><div>${m.row_count} readings · ${m.timestamp_count} timestamps</div>`
    : "";
  document.getElementById("footer").innerHTML = `<span>THERMOGUARD · data source: ${esc(m?.data_source ?? "—")}${m ? ` · ${m.row_count} rows, sampling interval ${m.sampling_interval_hours ?? "n/a"} h` : ""}</span>
    <span>Recommendation-only. This system does not connect to or control any cooling hardware.</span>`;
}

async function refreshShell() {
  try {
    const [meta, unread, summary, open, preds, ov] = await Promise.all([
      api.meta(), api.unreadCount(), api.optimizationSummary(), api.recommendations({ status: "open" }), api.predictions(), api.overview("1h"),
    ]);
    Object.assign(shell, {
      meta, unread, status: summary.thermal_safety_status, pue: ov.partial_pue.value,
      badges: {
        unread: unread.unread_count,
        open: open.count,
        hot: ov.alert_counts.warning + ov.alert_counts.critical,
        risk: preds.racks.filter((r) => r.risk_level === "high" || r.risk_level === "elevated").length,
      },
    });
  } catch {
    /* page-level error panel reports connectivity */
  }
  renderShell();
}

// ------------------------------------------------------------------ live toggle (real SSE, no fake ticks)
function toggleLive() {
  shell.paused = !shell.paused;
  if (!shell.paused && shell.pending) {
    shell.pending = 0;
    refreshShell();
    route();
    toast("Applied newly ingested readings.");
  }
  renderShell();
}

// ------------------------------------------------------------------ notifications popover
async function toggleNotifications() {
  const box = document.getElementById("notif");
  if (!box.classList.contains("hidden")) return closeNotifications();
  box.classList.remove("hidden");
  box.classList.add("popover");
  document.getElementById("bell").setAttribute("aria-expanded", "true");
  box.innerHTML = `<div class="p-4 text-on-surface-variant">${icon("progress_activity", "animate-spin icon-sm")} Loading…</div>`;
  try {
    const res = await api.alerts({ limit: 8 });
    box.innerHTML = `
      <div class="flex items-center justify-between px-4 py-3 border-b border-outline-variant">
        <div><div class="text-headline-sm">Notifications</div><div class="muted-note">${res.unread_count} unread · relative to ${fmtShort(res.as_of)}</div></div>
        <button class="text-primary text-body-sm font-semibold" data-readall ${res.unread_count ? "" : "disabled"}>Mark all read</button>
      </div>
      <ul class="max-h-[420px] overflow-y-auto divide-y divide-surface-container-high">
        ${res.alerts.map((a, i) => `<li class="reveal px-4 py-3 flex gap-3 ${a.read ? "" : "bg-sky-50/40"}" style="animation-delay:${i * 35}ms">
          <div class="pt-0.5">${alertChip(a.type)}</div>
          <div class="min-w-0"><div class="text-body-md ${a.read ? "" : "font-semibold"}">${esc(a.message)}</div>
          <div class="muted-note">${fmtShort(a.timestamp)} · ${relToAsOf(a.timestamp, res.as_of)}</div></div></li>`).join("") || `<li class="px-4 py-6 muted-note">No alerts.</li>`}
      </ul>
      <a href="#/alerts" class="block text-center py-3 border-t border-outline-variant text-primary text-body-sm font-semibold" data-viewall>View all alerts</a>`;
    box.querySelector("[data-readall]").addEventListener("click", async () => { await api.markRead(); await refreshShell(); closeNotifications(); toast("All alerts marked read."); });
    box.querySelector("[data-viewall]").addEventListener("click", closeNotifications);
  } catch (e) {
    box.innerHTML = `<div class="p-4 text-crit">${esc(e.message)}</div>`;
  }
}
function closeNotifications() {
  const box = document.getElementById("notif");
  box.classList.add("hidden");
  document.getElementById("bell")?.setAttribute("aria-expanded", "false");
}

// ------------------------------------------------------------------ router with progress bar and page reveal
let current = null;
let renderToken = 0;

async function route() {
  const path = (location.hash.replace(/^#\/?/, "").split("?")[0] || "overview").split("/")[0];
  const r = ROUTES.find((x) => x.path === path) || ROUTES[0];
  routeProgress();
  closeRackDrawer(true);
  closeNotifications();
  document.querySelectorAll("[data-route]").forEach((a) => a.classList.toggle("active", a.dataset.route === r.path));
  document.getElementById("crumb").textContent = r.label;
  document.title = `${r.label} · THERMOGUARD`;
  current?.page.destroy?.();
  destroyCharts();
  const changedPage = current !== r;
  current = r;
  const el = document.getElementById("page");
  const token = ++renderToken;
  if (changedPage) el.innerHTML = loading();
  try {
    await r.page.render(el, { refreshShell, isCurrent: () => token === renderToken, animate: changedPage });
    if (token !== renderToken) return;
    if (changedPage) {
      revealPage(el);
      wordRise(el.querySelector("h2"));
      countUp(el);
      window.scrollTo({ top: 0 });
    }
  } catch (err) {
    if (token !== renderToken) return;
    console.error(err);
    el.innerHTML = errorPanel(err);
    el.querySelector("[data-action=retry]")?.addEventListener("click", () => { refreshShell(); current = null; route(); });
  }
}

async function start() {
  layout();
  renderShell();
  if (shouldShowIntro()) await playIntro();
  window.addEventListener("hashchange", route);
  refreshShell();
  route();
  subscribe(
    (event) => {
      if (shell.paused) {
        shell.pending += event.accepted;
        renderShell();
        return;
      }
      toast(`New readings ingested (${event.accepted} rows). Data now as of ${fmtTs(event.as_of)}.`);
      refreshShell();
      route();
    },
    (state) => {
      shell.stream = state;
      renderShell();
    },
  );
}

start();
console.info("THERMOGUARD API:", API_BASE);
