// Settings: replay refresh rate (2s / 5s / 10s, default 2s), auto-advance, thresholds (read-only,
// from config.yaml), the signed-in operator and facts about this deployment. Every figure shown
// comes from the API; nothing here is generated.
import { api, API_BASE } from "../api.js";
import { esc, icon, num, fmtTs, pageHeader, panelHead, statusChip } from "../ui.js";
import { gauge } from "../rackpanel.js";
import { replay, REFRESH_OPTIONS, setLive, setRefreshMs, step, goLatest, currentTimestamp } from "../replay.js";
import { getSession } from "../login.js";

const secs = (ms) => `${ms / 1000}s`;
const STORED = { supabase: "Saved to Supabase", sqlite: "Saved on the API server", browser: "Saved in this browser (API unreachable)" };

function telemetryPanel() {
  const n = replay.timestamps.length;
  const pos = replay.index + 1;
  return `
    <section class="card" id="telemetry-panel">
      ${panelHead("Telemetry replay", `<span class="font-mono text-[10px] tracking-[0.18em] uppercase text-steel">${esc(STORED[replay.storedIn] || "")}</span>`)}
      <div class="card-pad space-y-6">
        <div class="flex items-start justify-between gap-6">
          <div>
            <div class="font-semibold">Step through the readings</div>
            <p class="muted-note mt-1 max-w-xl">Each refresh moves the whole dashboard to the next real reading in <span class="font-mono">${esc(replay.dataSource || "the dataset")}</span>, then loops back to the first. Pages show the data exactly as it stood at that reading. Nothing between readings is invented.</p>
          </div>
          <button type="button" role="switch" aria-checked="${replay.live}" data-live
            class="shrink-0 relative w-12 h-7 rounded-full border transition-colors ${replay.live ? "bg-electric border-electric" : "bg-ink border-paper/20"}">
            <span class="absolute top-0.5 ${replay.live ? "left-[22px]" : "left-0.5"} w-[22px] h-[22px] rounded-full bg-paper transition-all"></span>
            <span class="sr-only">Auto-advance</span>
          </button>
        </div>
        <div>
          <div class="kpi-label mb-2">Refresh interval</div>
          <div class="inline-flex gap-1 p-1 border border-paper/10 rounded bg-ink" role="radiogroup" aria-label="Refresh interval">
            ${REFRESH_OPTIONS.map((ms) => `<button class="tab ${ms === replay.refreshMs ? "tab-active" : ""}" role="radio" aria-checked="${ms === replay.refreshMs}" data-rate="${ms}">${secs(ms)}</button>`).join("")}
          </div>
          <p class="muted-note mt-2">Default 2s. The next step waits until the current one has loaded, so a slow connection never piles up requests.</p>
        </div>
        <div class="border-t border-paper/10 pt-5 flex flex-wrap items-center gap-4 justify-between">
          <div>
            <div class="kpi-label">Showing reading</div>
            <div class="text-[22px] font-bold mt-1" data-pos>${n ? `${fmtTs(currentTimestamp())} <span class="text-steel text-[15px] font-normal">· ${pos} of ${n}</span>` : "—"}</div>
          </div>
          <div class="flex gap-2">
            <button class="btn-secondary" data-step="-1">${icon("skip_previous", "icon-sm")} Previous</button>
            <button class="btn-secondary" data-step="1">Next ${icon("skip_next", "icon-sm")}</button>
            <button class="btn-secondary" data-latest>${icon("last_page", "icon-sm")} Latest</button>
          </div>
        </div>
      </div>
    </section>`;
}

async function render(el, ctx) {
  const [meta, ov] = await Promise.all([api.meta(), api.overview("1h")]);
  if (!ctx.isCurrent()) return;
  replay.dataSource = meta.data_source;
  const th = meta.thresholds;
  const session = getSession();
  const t = ov.temperature || {};
  const hottest = t.max_rack_id ? { rack_id: t.max_rack_id, temperature_c: t.max_c } : null;
  const counts = ov.alert_counts || {};
  el.innerHTML = `
    ${pageHeader("Settings", "How often the dashboard moves to the next reading, the thresholds it classifies against, and what this deployment is serving.")}
    <div class="grid grid-cols-1 xl:grid-cols-5 gap-6">
      <div class="xl:col-span-3 space-y-6">
        ${telemetryPanel()}
        <section class="card" data-reveal>
          ${panelHead("Thermal thresholds", `<span class="font-mono text-[10px] tracking-[0.18em] uppercase text-steel">config.yaml · read-only</span>`)}
          <div class="card-pad space-y-5">
            <div class="grid grid-cols-3 gap-4">
              ${[["Cool below", th.cool_below_c, "text-electric"], ["Warning at", th.warning_c, "text-warn"], ["Critical at", th.critical_c, "text-crit"]].map(([l, v, c]) => `
                <div><div class="kpi-label">${l}</div><div class="text-[26px] font-bold mt-1 ${c}">${num(v, 1)} °C</div></div>`).join("")}
            </div>
            ${hottest ? `<div>
              <div class="flex items-center justify-between mb-2"><span class="muted-note">Hottest rack at this reading: <span class="text-paper font-semibold">${esc(hottest.rack_id)}</span> · ${num(hottest.temperature_c, 1)} °C</span>${statusChip(hottest.temperature_c >= th.critical_c ? "critical" : hottest.temperature_c >= th.warning_c ? "warning" : "normal")}</div>
              ${gauge(hottest.temperature_c, th)}
            </div>` : ""}
            <p class="muted-note">At this reading: ${counts.critical ?? 0} critical, ${counts.warning ?? 0} warning. Thresholds are set by the operator in <span class="font-mono">config.yaml</span> on the server, so every page and alert uses the same values.</p>
          </div>
        </section>
      </div>
      <div class="xl:col-span-2 space-y-6">
        <section class="card" data-reveal>
          ${panelHead("Operator")}
          <div class="card-pad">
            ${session ? `<div class="flex items-center gap-4">
              <span class="w-12 h-12 rounded-full bg-cobalt grid place-items-center font-bold">${esc(session.user.initials || "")}</span>
              <div class="min-w-0"><div class="font-semibold">${esc(session.user.name || session.user.email)}</div>
              <div class="muted-note">${esc([session.user.role, session.user.email].filter(Boolean).join(" · "))}</div>
              <div class="font-mono text-[10px] tracking-[0.18em] uppercase text-steel mt-1">${session.provider === "offline" ? "Signed in offline" : "Signed in via API"}</div></div>
            </div>` : `<p class="muted-note">Not signed in.</p>`}
            <div class="flex gap-2 mt-5">
              <button class="btn-secondary" data-intro>${icon("replay", "icon-sm")} Replay intro</button>
              <button class="btn-secondary" data-signout>${icon("logout", "icon-sm")} Sign out</button>
            </div>
          </div>
        </section>
        <section class="card" data-reveal>
          ${panelHead("About this deployment")}
          <dl class="card-pad grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-[13px]">
            <dt class="text-steel">Data source</dt><dd class="font-mono break-all">${esc(meta.data_source)}</dd>
            <dt class="text-steel">Readings</dt><dd>${meta.row_count} rows · ${meta.rack_count} racks · ${meta.timestamp_count} timestamps</dd>
            <dt class="text-steel">First reading</dt><dd>${fmtTs(meta.first_timestamp)}</dd>
            <dt class="text-steel">Latest reading</dt><dd>${fmtTs(replay.timestamps.at(-1) || meta.latest_timestamp)}</dd>
            <dt class="text-steel">Sampling</dt><dd>${meta.sampling_interval_hours ? `every ${num(meta.sampling_interval_hours, 2)} h` : esc(meta.sampling_interval_reason || "—")}</dd>
            <dt class="text-steel">API</dt><dd class="font-mono break-all">${esc(API_BASE)}</dd>
            <dt class="text-steel">Hardware control</dt><dd>None. Recommendations only.</dd>
          </dl>
        </section>
      </div>
    </div>`;
  bind(el, ctx);
}

function bindTelemetry(el, ctx) {
  el.querySelector("[data-live]").addEventListener("click", async () => { await setLive(!replay.live); refreshPanel(el, ctx); });
  el.querySelectorAll("[data-rate]").forEach((b) => b.addEventListener("click", async () => { await setRefreshMs(Number(b.dataset.rate)); refreshPanel(el, ctx); }));
  el.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => step(Number(b.dataset.step))));
  el.querySelector("[data-latest]").addEventListener("click", () => goLatest());
}

function bind(el, ctx) {
  bindTelemetry(el, ctx);
  el.querySelector("[data-intro]")?.addEventListener("click", () => ctx.replayIntro?.());
  el.querySelector("[data-signout]")?.addEventListener("click", () => ctx.signOut?.());
}

function refreshPanel(el, ctx) {
  const panel = el.querySelector("#telemetry-panel");
  if (!panel) return;
  panel.outerHTML = telemetryPanel();
  bindTelemetry(el, ctx);
}

// Each replay step re-renders the page in place so the threshold readout follows the reading.
export default { render, destroy() {} };
