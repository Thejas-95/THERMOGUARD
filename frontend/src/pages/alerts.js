import { api } from "../api.js";
import { esc, icon, temp, signed, fmtShort, relToAsOf, pageHeader, alertChip, toast } from "../ui.js";

const state = { type: "", unreadOnly: false };

async function render(el, ctx) {
  const res = await api.alerts({ limit: 1000, unread_only: state.unreadOnly || undefined });
  if (!ctx.isCurrent()) return;
  const items = res.alerts.filter((a) => !state.type || a.type === state.type);
  el.innerHTML = `
    ${pageHeader("Alerts & Events", "Threshold crossings and anomaly flags derived from real readings. A repeat alert is raised only when a rack changes level.",
      `<button class="btn-secondary" data-action="read-all" ${res.unread_count ? "" : "disabled"}>${icon("done_all", "icon-sm")}Mark all read (${res.unread_count})</button>`)}
    <div class="card card-pad space-y-3">
      <div class="flex flex-wrap gap-2 items-center">
        <select class="input" id="f-type">${[["", "All types"], ["critical", "Critical"], ["warning", "Warning"], ["anomaly", "Anomaly"]].map(([v, l]) => `<option value="${v}" ${state.type === v ? "selected" : ""}>${l}</option>`).join("")}</select>
        <label class="flex items-center gap-2 text-body-md"><input type="checkbox" id="f-unread" ${state.unreadOnly ? "checked" : ""}/> Unread only</label>
        <span class="muted-note">${items.length} alert${items.length === 1 ? "" : "s"} · times are relative to the latest reading (${fmtShort(res.as_of)})</span>
      </div>
      <div class="overflow-x-auto"><table class="tbl"><thead><tr><th></th><th>Reading time</th><th>Rack</th><th>Type</th><th>Value</th><th>Event</th><th></th></tr></thead><tbody>
        ${items.map((a) => `<tr class="${a.read ? "" : "font-semibold"}">
          <td>${a.read ? "" : `<span class="w-2 h-2 rounded-full bg-primary-container inline-block" title="unread"></span>`}</td>
          <td class="whitespace-nowrap">${fmtShort(a.timestamp)}<div class="muted-note font-normal">${relToAsOf(a.timestamp, res.as_of)}</div></td>
          <td><a class="text-primary" href="#/racks?rack=${encodeURIComponent(a.rack_id)}">${esc(a.rack_id)}</a></td>
          <td>${alertChip(a.type)}</td>
          <td class="whitespace-nowrap">${temp(a.temperature_c)}${a.residual_c !== null ? `<div class="muted-note font-normal">residual ${signed(a.residual_c, 2, " °C")}</div>` : ""}</td>
          <td class="font-normal">${esc(a.message)}</td>
          <td>${a.read ? "" : `<button class="text-primary text-body-sm" data-read="${esc(a.id)}">Mark read</button>`}</td></tr>`).join("") || `<tr><td colspan="7" class="text-center muted-note py-6">No alerts.</td></tr>`}
      </tbody></table></div>
    </div>`;
  const after = () => { ctx.refreshShell(); render(el, ctx); };
  el.querySelector("#f-type").addEventListener("change", (e) => { state.type = e.target.value; render(el, ctx); });
  el.querySelector("#f-unread").addEventListener("change", (e) => { state.unreadOnly = e.target.checked; render(el, ctx); });
  el.querySelector("[data-action=read-all]").addEventListener("click", async () => { await api.markRead(); toast("All alerts marked read."); after(); });
  el.querySelectorAll("[data-read]").forEach((b) => b.addEventListener("click", async () => { await api.markRead([b.dataset.read]); after(); }));
}

export default { render, destroy() {} };
