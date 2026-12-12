import "./style.css";
import { api, subscribe, setUnauthorizedHandler, API_BASE } from "./api.js";
import { destroyCharts, setChartMotion } from "./charts.js";
import { esc, icon, num, fmtTs, fmtShort, relToAsOf, alertChip, errorPanel, loading, toast } from "./ui.js";
import { revealPage, countUp, routeProgress } from "./motion.js";
import { playIntro, shouldShowIntro } from "./intro.js";
import { closeRackDrawer } from "./rackpanel.js";
import { getSession, showLogin, signOut } from "./login.js";
import { initReplay, onReplayChange, reloadTimeline, replay, setLive } from "./replay.js";
import overview from "./pages/overview.js";
import racks from "./pages/racks.js";
import heatmap from "./pages/heatmap.js";
import airflow from "./pages/airflow.js";
import predictions from "./pages/predictions.js";
import optimization from "./pages/optimization.js";
import energy from "./pages/energy.js";
import alerts from "./pages/alerts.js";
import settings from "./pages/settings.js";

const ROUTES = [
  { path: "overview", label: "Facility Overview", icon: "dashboard", page: overview },
  { path: "racks", label: "Rack Intelligence", icon: "dns", page: racks },
  { path: "heatmap", label: "Thermal Heatmap", icon: "device_thermostat", page: heatmap, badge: "hot" },
  { path: "airflow", label: "Airflow Loop", icon: "air", page: airflow },
  { path: "predictions", label: "AI Predictions", icon: "neurology", page: predictions, badge: "risk" },
  { path: "optimization", label: "Cooling Optimization", icon: "mode_fan", page: optimization, badge: "open" },
  { path: "energy", label: "Energy Analytics", icon: "bolt", page: energy },
  { path: "alerts", label: "Alerts & Events", icon: "notifications", page: alerts, badge: "unread" },
  { path: "settings", label: "Settings", icon: "settings", page: settings },
];

const shell = { meta: null, unread: null, status: null, pue: null, badges: {}, stream: "connecting" };

function layout() {
  if (localStorage.getItem("tg-nav-collapsed") === "1") document.body.classList.add("nav-collapsed");
  document.getElementById("root").innerHTML = `
  <aside class="tg-side hidden md:flex flex-col h-screen w-60 bg-ink border-r border-paper/10 fixed top-0 left-0 z-40 select-none">
    <a href="#/overview" class="flex items-center gap-3 h-14 px-5 border-b border-paper/10">
      <span class="w-6 h-6 shrink-0 border border-paper/60 grid place-items-center"><span class="w-3 h-[2px] bg-paper"></span></span>
      <span class="nav-label text-[15px] font-extrabold tracking-tight"><span class="text-paper">THERMO</span><span class="text-electric">GUARD</span></span>
    </a>
    <div class="flex flex-col flex-1 min-h-0 p-3">
      <div class="nav-label font-mono text-[10px] tracking-[0.28em] text-steel/70 px-2 mt-3 mb-3">CONTROL ROOM</div>
      <nav class="space-y-0.5 flex-1 overflow-y-auto" id="nav">
        ${ROUTES.map((r) => `<a class="nav-link" href="#/${r.path}" data-route="${r.path}" title="${r.label}">${icon(r.icon, "icon-sm")}<span class="nav-label">${r.label}</span>${r.badge ? `<span class="nav-label ml-auto" data-badge="${r.badge}"></span>` : ""}</a>`).join("")}
      </nav>
      <div class="side-extra border border-paper/10 bg-graphite/60 rounded p-3 mb-3" id="side-kpi"></div>
      <button class="nav-link w-full" id="collapse-btn" aria-label="Collapse sidebar">${icon("left_panel_close", "icon-sm")}<span class="nav-label">Collapse</span></button>
    </div>
  </aside>
  <div class="tg-main md:ml-60 flex flex-col min-h-screen">
    <header class="sticky top-0 z-30 h-14 bg-carbon/85 backdrop-blur border-b border-paper/10 flex gap-3 justify-between items-center px-6">
      <div class="flex items-center gap-3 min-w-0">
        <span class="font-mono text-[10px] tracking-[0.28em] text-steel">FACILITY</span>
        <span class="font-bold text-[15px] truncate" id="crumb-src">DC-01</span>
        <span id="sys-status"></span>
      </div>
      <div class="flex items-center gap-2.5">
        <button id="live-btn" class="flex items-center gap-2 px-2.5 py-1 rounded border border-paper/15 bg-ink font-mono text-[11px] font-semibold tracking-[0.18em] hover:border-electric/60"></button>
        <span class="hidden lg:inline-flex items-center px-2.5 py-1 rounded border border-paper/15 bg-ink font-mono text-[11px] tracking-[0.12em]" id="as-of" title="'Now' is the latest timestamp in the data, not your clock."></span>
        <button id="replay-intro" class="p-1.5 rounded hover:bg-paper/5 text-steel hover:text-paper" title="Replay intro" aria-label="Replay intro">${icon("replay")}</button>
        <div class="relative">
          <button id="bell" class="p-1.5 rounded hover:bg-paper/5 relative text-steel hover:text-paper" aria-haspopup="true" aria-expanded="false" aria-label="Notifications">${icon("notifications")}<span id="bell-dot"></span></button>
          <div id="notif" class="hidden absolute right-0 mt-2 w-[380px] max-w-[90vw] bg-carbon border border-paper/15 rounded shadow-2xl z-50"></div>
        </div>
        <a id="user-chip" href="#/settings" class="hidden items-center justify-center w-7 h-7 rounded bg-cobalt text-white font-mono text-[11px] font-bold hover:bg-electric transition-colors" title="Operator settings"></a>
        <button id="signout-btn" class="hidden p-1.5 rounded hover:bg-paper/5 text-steel hover:text-paper" title="Sign out" aria-label="Sign out">${icon("logout", "icon-sm")}</button>
      </div>
    </header>
    <div class="pointer-events-none sticky top-14 z-30 h-0.5" aria-hidden="true"><div id="route-bar"></div></div>
    <nav class="md:hidden flex overflow-x-auto gap-1 px-3 py-2 bg-ink border-b border-paper/10">${ROUTES.map((r) => `<a class="nav-link !py-1.5 whitespace-nowrap" href="#/${r.path}" data-route="${r.path}">${r.label}</a>`).join("")}</nav>
    <main class="px-6 lg:px-10 py-8 space-y-10 flex-1 w-full max-w-[1480px]" id="page"></main>
    <footer class="px-6 lg:px-10 py-4 border-t border-paper/10 font-mono text-[10px] tracking-[0.2em] uppercase text-steel flex flex-wrap justify-between gap-2" id="footer"></footer>
  </div>`;

  document.getElementById("collapse-btn").addEventListener("click", () => {
    const on = document.body.classList.toggle("nav-collapsed");
    localStorage.setItem("tg-nav-collapsed", on ? "1" : "0");
  });
  document.getElementById("live-btn").addEventListener("click", () => setLive(!replay.live));
  document.getElementById("bell").addEventListener("click", toggleNotifications);
  document.getElementById("replay-intro").addEventListener("click", () => runIntro());
  document.getElementById("signout-btn").addEventListener("click", () => handleSignOut());
  document.addEventListener("click", (e) => {
    const box = document.getElementById("notif");
    if (!box.classList.contains("hidden") && !e.target.closest("#notif") && !e.target.closest("#bell")) closeNotifications();
  });
  document.addEventListener("keydown", (e) => e.key === "Escape" && closeNotifications());
}

function renderLiveButton() {
  const live = document.getElementById("live-btn");
  if (!live) return;
  if (!replay.ready) {
    live.innerHTML = `<span class="w-2 h-2 rounded-full ${replay.live ? "bg-electric live-dot" : "bg-warn"}"></span>LATEST`;
  } else {
    const pos = `${replay.index + 1}/${replay.timestamps.length}`;
    const secs = `${replay.refreshMs / 1000}s`;
    live.innerHTML = replay.live
      ? `<span class="w-2 h-2 rounded-full bg-electric live-dot"></span>REPLAY ${secs} · ${pos}`
      : `<span class="w-2 h-2 rounded-full bg-warn"></span>PAUSED · ${pos}`;
  }
  live.title = "Updates telemetry values every 2s, 5s, or 10s while keeping graphs static. Click to pause or resume.";
  live.setAttribute("aria-pressed", String(replay.live));
}

function renderShell() {
  const m = shell.meta;
  const session = getSession();
  const facility = session?.user?.facility || "DC-01";
  document.getElementById("crumb-src").textContent = facility;
  const st = shell.status;
  const stCls = st === "critical" ? "text-crit border-crit/40 bg-crit/10" : st === "warning" ? "text-warn border-warn/40 bg-warn/10" : "text-electric border-electric/40 bg-electric/10";
  document.getElementById("sys-status").innerHTML = st
    ? `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border font-mono text-[10px] tracking-[0.18em] uppercase ${stCls}"><span class="w-1.5 h-1.5 rounded-full bg-current"></span>${st === "normal" ? "nominal" : st}</span>`
    : "";
  document.getElementById("as-of").textContent = m ? fmtTs(m.as_of).toUpperCase() : "";
  const n = shell.unread?.unread_count ?? 0;
  document.getElementById("bell-dot").innerHTML = n ? `<span class="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-crit text-white text-[9px] font-bold leading-4 text-center">${n}</span>` : "";
  document.querySelectorAll("[data-badge]").forEach((el) => {
    const v = shell.badges[el.dataset.badge];
    el.innerHTML = v ? `<span class="inline-flex min-w-5 h-5 px-1 items-center justify-center rounded-sm bg-paper/10 text-paper font-mono text-[10px]">${v}</span>` : "";
  });
  renderLiveButton();

  const chip = document.getElementById("user-chip");
  const signoutBtn = document.getElementById("signout-btn");
  if (chip) {
    if (session?.user) {
      chip.textContent = session.user.initials || (session.user.name || session.user.email || "OP").slice(0, 2).toUpperCase();
      chip.title = `${session.user.name || session.user.email} · Settings`;
      chip.classList.remove("hidden");
      chip.classList.add("inline-flex");
    } else {
      chip.classList.add("hidden");
      chip.classList.remove("inline-flex");
    }
  }
  if (signoutBtn) signoutBtn.classList.toggle("hidden", !session?.user);

  document.getElementById("side-kpi").innerHTML = shell.pue !== null
    ? `<div class="font-mono text-[10px] tracking-[0.22em] text-steel">PARTIAL PUE</div>
       <div class="text-[22px] font-bold mt-1">${num(shell.pue, 3)}</div>
       <div class="text-[11px] text-steel">(IT + cooling) ÷ IT · ${m ? fmtShort(m.as_of) : "latest"}</div>`
    : "";
  document.getElementById("footer").innerHTML = `<span>THERMOGUARD · Decision support only · no hardware control</span>
    <span>Facility ${esc(facility)}${m ? ` · ${m.row_count} readings · ${m.rack_count} racks` : ""}</span>`;
}

async function refreshShell() {
  try {
    const [meta, unread, open, preds, ov] = await Promise.all([
      api.meta(), api.unreadCount(), api.recommendations({ status: "open" }), api.predictions(), api.overview("1h"),
    ]);
    Object.assign(shell, {
      meta, unread, status: ov.system_status, pue: ov.partial_pue.value,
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
        ${res.alerts.map((a) => `<li class="px-4 py-3 flex gap-3 transition-colors hover:bg-paper/5 ${a.read ? "" : "bg-sky-50/40"}">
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
let routeToken = 0;
let tickToken = 0;

function pageCtx(myRoute, myTick, animate, { isTick = false } = {}) {
  return {
    refreshShell,
    isCurrent: () => (isTick ? myRoute === routeToken && myTick === tickToken : myRoute === routeToken),
    animate,
    replayIntro: runIntro,
    signOut: handleSignOut,
  };
}

async function route() {
  const path = (location.hash.replace(/^#\/?/, "").split("?")[0] || "overview").split("/")[0];
  const r = ROUTES.find((x) => x.path === path) || ROUTES[0];
  routeProgress();
  closeRackDrawer(true);
  closeNotifications();
  document.querySelectorAll("[data-route]").forEach((a) => a.classList.toggle("active", a.dataset.route === r.path));
  document.title = `${r.label} · THERMOGUARD`;
  current?.page.destroy?.();
  destroyCharts();
  const changedPage = current !== r;
  current = r;
  const el = document.getElementById("page");
  const myRoute = ++routeToken;
  const myTick = ++tickToken;
  let settled = false;
  const spinTimer = changedPage ? setTimeout(() => { if (!settled && myRoute === routeToken) el.innerHTML = loading(); }, 120) : null;
  try {
    await r.page.render(el, pageCtx(myRoute, myTick, changedPage));
    settled = true;
    clearTimeout(spinTimer);
    if (myRoute !== routeToken) return;
    if (changedPage) {
      revealPage(el);
      countUp(el);
      window.scrollTo({ top: 0 });
    }
  } catch (err) {
    settled = true;
    clearTimeout(spinTimer);
    if (myRoute !== routeToken) return;
    console.error(err);
    el.innerHTML = errorPanel(err);
    el.querySelector("[data-action=retry]")?.addEventListener("click", () => { api.clearCache(); refreshShell(); current = null; route(); });
  }
}

async function refreshPageInPlace() {
  const r = current;
  if (!r) return;
  const page = r.page;
  if (page.live === false || page.skipTick?.()) return;
  const el = document.getElementById("page");
  const active = document.activeElement;
  if (active && el.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;

  const myRoute = routeToken;
  const myTick = ++tickToken;
  setChartMotion(false);
  try {
    if (typeof page.tick === "function") {
      await page.tick(el, pageCtx(myRoute, myTick, false, { isTick: true }));
    } else {
      await page.render(el, pageCtx(myRoute, myTick, false, { isTick: true }));
    }
  } catch (err) {
    if (myRoute !== routeToken || myTick !== tickToken) return;
    console.error(err);
  } finally {
    setChartMotion(true);
  }
}

async function onTick() {
  await Promise.all([refreshShell(), refreshPageInPlace()]);
}

/** Play the intro over the dashboard, which is inert (not focusable or announced) until it closes. */
async function runIntro() {
  if (document.querySelector('[aria-label="THERMOGUARD introduction"]')) return;
  const root = document.getElementById("root");
  root.inert = true;
  root.setAttribute("aria-hidden", "true");
  closeNotifications();
  await playIntro();
  root.inert = false;
  root.removeAttribute("aria-hidden");
}

let authModalPromise = null;
async function requireLogin() {
  if (getSession()) return;
  if (authModalPromise) return authModalPromise;
  const root = document.getElementById("root");
  root.inert = true;
  root.setAttribute("aria-hidden", "true");
  authModalPromise = showLogin().finally(() => {
    authModalPromise = null;
    root.inert = false;
    root.removeAttribute("aria-hidden");
    renderShell();
  });
  await authModalPromise;
}

async function handleSignOut() {
  signOut();
  closeRackDrawer(true);
  closeNotifications();
  renderShell();
  await requireLogin();
}

async function start() {
  layout();
  renderShell();
  setUnauthorizedHandler(() => {
    if (!authModalPromise) handleSignOut();
  });
  onReplayChange(() => renderLiveButton());
  window.addEventListener("hashchange", route);
  refreshShell();
  route();
  subscribe(
    async (event) => {
      api.clearCache();
      await reloadTimeline();
      await onTick();
      toast(`New readings ingested (${event.accepted} rows). Data now as of ${fmtTs(event.as_of)}.`);
    },
    (state) => {
      shell.stream = state;
      renderShell();
    },
  );
  if (shouldShowIntro()) await runIntro();
  await requireLogin();
  await initReplay(onTick);
}

start();
console.info("THERMOGUARD API:", API_BASE);
