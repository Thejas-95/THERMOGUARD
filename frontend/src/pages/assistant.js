import { api } from "../api.js";
import { esc, icon, fmtTs, pageHeader } from "../ui.js";

const state = { thread: [], rack: "" };
const SUGGESTIONS = [
  "Which racks need attention right now and why?",
  "Why is RACK-05 rated high risk?",
  "Which rack is the most cooling-efficient?",
  "Summarise the anomalies seen in this data.",
];

// Minimal, safe markdown: escape first, then bold and bullet lists.
function md(text) {
  const lines = esc(text).split(/\r?\n/);
  let out = "";
  let inList = false;
  for (const line of lines) {
    const m = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (m) {
      if (!inList) { out += `<ul class="list-disc pl-5 space-y-0.5">`; inList = true; }
      out += `<li>${m[1]}</li>`;
      continue;
    }
    if (inList) { out += "</ul>"; inList = false; }
    out += line.trim() ? `<p>${line}</p>` : "";
  }
  if (inList) out += "</ul>";
  return out.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
}

function bubble(m) {
  if (m.role === "user") {
    return `<div class="flex justify-end"><div class="max-w-[80%] px-4 py-2 rounded-lg bg-primary-container text-white text-body-md">${esc(m.text)}${m.rack ? `<div class="text-label-sm opacity-80 mt-1">focus: ${esc(m.rack)}</div>` : ""}</div></div>`;
  }
  if (m.role === "error") {
    return `<div class="max-w-[85%] px-4 py-3 rounded-lg border border-red-300 bg-red-50/50 text-body-md">${icon("error", "text-crit icon-sm")} ${esc(m.text)}</div>`;
  }
  return `<div class="max-w-[85%] card p-4 space-y-2 text-body-md">
    <div class="space-y-2">${md(m.text)}</div>
    <div class="text-label-sm text-on-surface-variant border-t border-surface-container-high pt-2">${icon("auto_awesome", "icon-xs")} ${esc(m.label)} · ${esc(m.model)} · data as of ${fmtTs(m.as_of)}${m.failover > 1 ? ` · answered by key ${m.slot} after ${m.failover - 1} rate-limited key${m.failover > 2 ? "s" : ""}` : ""}</div>
  </div>`;
}

async function render(el, ctx) {
  const [status, racks] = await Promise.all([api.assistantStatus(), api.racks({})]);
  if (!ctx.isCurrent()) return;
  el.innerHTML = `
    ${pageHeader("Ask THERMOGUARD", `Questions are answered by Google Gemini using only a snapshot of the real data (as of ${fmtTs(status.as_of)}). Answers are AI-generated text: the dashboard figures remain the source of truth.`)}
    <div class="grid grid-cols-1 xl:grid-cols-4 gap-6">
      <div class="xl:col-span-3 card card-pad flex flex-col gap-4 min-h-[480px]">
        <div id="thread" class="flex-1 space-y-3 overflow-y-auto max-h-[60vh]">
          ${state.thread.length ? state.thread.map(bubble).join("") : `<div class="text-on-surface-variant text-body-md">Try one of these:</div>
            <div class="flex flex-wrap gap-2">${SUGGESTIONS.map((s) => `<button class="btn-secondary" data-suggest="${esc(s)}">${esc(s)}</button>`).join("")}</div>`}
        </div>
        <form id="ask-form" class="flex flex-wrap gap-2 items-center border-t border-outline-variant pt-4">
          <select class="input" id="ask-rack" aria-label="Focus rack"><option value="">All racks</option>${racks.racks.map((r) => `<option ${state.rack === r.rack_id ? "selected" : ""}>${esc(r.rack_id)}</option>`).join("")}</select>
          <input class="input flex-1 min-w-[240px]" id="ask-q" maxlength="1000" placeholder="${status.configured ? "Ask about temperatures, risks, recommendations, energy…" : "Assistant is not configured on the server"}" ${status.configured ? "" : "disabled"} />
          <button class="btn-primary" type="submit" ${status.configured ? "" : "disabled"}>${icon("send", "icon-sm")}Ask</button>
        </form>
      </div>
      <div class="card card-pad space-y-3 text-body-sm h-fit">
        <h3 class="card-title">Gemini keys</h3>
        ${status.configured
          ? `<p class="text-on-surface-variant">${status.keys_available} of ${status.keys_total} available · model ${esc(status.model)}. When a key reaches its limit, the next one is used automatically.</p>
             <ul class="space-y-1">${status.keys.map((k) => `<li class="flex items-center justify-between gap-2"><span>Key ${k.slot} <span class="text-on-surface-variant">${esc(k.key)}</span>${k.active ? ` <span class="chip bg-sky-50 text-cool">active</span>` : ""}</span>
               <span class="chip ${k.available ? "bg-emerald-50 text-ok" : "bg-amber-50 text-amber-700"}" title="${esc(k.last_error || "")}">${k.available ? "ready" : `cooling ${Math.ceil(k.cooldown_remaining_s)}s`}</span></li>`).join("")}</ul>`
          : `<p class="text-on-surface-variant">No keys configured. Set <code>GEMINI_API_KEYS</code> on the backend (comma-separated, e.g. 5 keys).</p>`}
        <p class="muted-note">Keys stay on the server and are never sent to the browser. Only the last 4 characters are shown.</p>
      </div>
    </div>`;

  const thread = el.querySelector("#thread");
  thread.scrollTop = thread.scrollHeight;
  const send = async (question) => {
    const rack = el.querySelector("#ask-rack").value;
    state.rack = rack;
    state.thread.push({ role: "user", text: question, rack });
    state.thread.push({ role: "pending" });
    thread.innerHTML = state.thread.filter((m) => m.role !== "pending").map(bubble).join("") +
      `<div class="text-on-surface-variant flex items-center gap-2">${icon("progress_activity", "animate-spin icon-sm")} Analysing the data snapshot…</div>`;
    thread.scrollTop = thread.scrollHeight;
    try {
      const r = await api.ask(question, rack);
      state.thread = state.thread.filter((m) => m.role !== "pending");
      state.thread.push({ role: "assistant", text: r.answer, model: r.model, label: r.label, as_of: r.as_of, slot: r.key_slot, failover: r.failover_attempts });
    } catch (e) {
      state.thread = state.thread.filter((m) => m.role !== "pending");
      state.thread.push({ role: "error", text: e.message });
    }
    if (ctx.isCurrent()) render(el, ctx);
  };
  el.querySelector("#ask-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = el.querySelector("#ask-q").value.trim();
    if (q.length >= 2) send(q);
  });
  el.querySelectorAll("[data-suggest]").forEach((b) => b.addEventListener("click", () => send(b.dataset.suggest)));
}

export default { render, live: false, destroy() {} };
