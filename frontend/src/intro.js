// Intro sequence modelled on the reference (letter-rise wordmark, scan line, progress, Enter Control Room),
// in the white theme. The progress bar tracks REAL loading steps against the API, not a timer.
import { api, API_BASE } from "./api.js";
import { reducedMotion } from "./motion.js";

const SEEN_KEY = "tg-intro-seen";

export function shouldShowIntro() {
  if (new URLSearchParams(location.search).has("intro")) return true;
  return !sessionStorage.getItem(SEEN_KEY);
}

export function playIntro() {
  return new Promise((resolve) => {
    const word = "THERMOGUARD";
    const overlay = document.createElement("div");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", "THERMOGUARD introduction");
    overlay.className = "fixed inset-0 z-[100] bg-[#f8f9fb] overflow-hidden select-none";
    overlay.innerHTML = `
      <div class="tech-grid absolute inset-0"></div>
      <div class="absolute inset-x-0 top-0 h-px bg-[#2878b5] shadow-[0_0_14px_2px_rgba(40,120,181,0.55)]" style="animation: scan-down 1.35s cubic-bezier(0.4,0,0.2,1) forwards"></div>
      <div class="absolute inset-x-5 top-5 flex items-center justify-between font-mono-tg text-[11px] tracking-[0.25em] text-[#687684]">
        <span>TG / ${location.host.toUpperCase() || "LOCAL"} / DATA-DRIVEN</span>
        <button type="button" data-skip class="inline-flex items-center gap-2 px-2 py-1 rounded hover:bg-[#e6e8ea] text-[#404750]">SKIP INTRO →</button>
      </div>
      <div class="relative h-full flex flex-col items-center justify-center gap-8 px-6 text-center">
        <h1 class="flex overflow-hidden pb-1 font-extrabold leading-[0.95] tracking-[-0.045em] text-[clamp(2.6rem,11vw,9.5rem)]">
          ${[...word].map((ch, i) => `<span class="inline-block ${i < 6 ? "text-[#17212B]" : "text-[#2878b5]"}" style="opacity:0;animation: letter-rise 0.75s cubic-bezier(0.4,0,0.2,1) ${i * 45}ms forwards">${ch}</span>`).join("")}
        </h1>
        <p data-tag class="font-mono-tg text-[11px] sm:text-sm tracking-[0.45em] text-[#687684] opacity-0 translate-y-2 transition-all duration-700">DATA CENTRE THERMAL INTELLIGENCE</p>
        <div data-progress class="flex w-72 flex-col gap-2 opacity-0 transition-opacity duration-500">
          <div class="flex justify-between font-mono-tg text-[10px] tracking-[0.25em] text-[#687684]"><span data-label>CONNECTING TO API</span><span data-count>0/4</span></div>
          <div class="h-px w-full bg-[#17212B]/10"><div data-bar class="h-full origin-left bg-[#2878b5] transition-transform duration-500" style="transform:scaleX(0)"></div></div>
          <div data-detail class="font-mono-tg text-[10px] tracking-[0.15em] text-[#687684] min-h-[14px]"></div>
        </div>
        <button type="button" data-enter class="group inline-flex items-center gap-4 rounded bg-[#005f97] px-8 py-4 text-sm font-bold tracking-[0.2em] text-white opacity-0 translate-y-3 pointer-events-none transition-all duration-500 hover:bg-[#2878b5]">
          ENTER CONTROL ROOM <span class="transition-transform duration-300 group-hover:translate-x-1">→</span>
        </button>
      </div>`;
    document.body.appendChild(overlay);
    document.body.style.overflow = "hidden";

    const $ = (s) => overlay.querySelector(s);
    const timers = [];
    const later = (fn, ms) => timers.push(setTimeout(fn, reducedMotion() ? 0 : ms));
    let done = false;

    const close = () => {
      if (done) return;
      done = true;
      timers.forEach(clearTimeout);
      sessionStorage.setItem(SEEN_KEY, "1");
      overlay.style.transition = "opacity 0.6s cubic-bezier(0.4,0,0.2,1), transform 0.6s cubic-bezier(0.4,0,0.2,1)";
      overlay.style.opacity = "0";
      overlay.style.transform = "scale(1.02)";
      document.body.style.overflow = "";
      setTimeout(() => overlay.remove(), 600);
      document.removeEventListener("keydown", onKey);
      resolve();
    };
    const onKey = (e) => { if (e.key === "Escape" || (e.key === "Enter" && !$("[data-enter]").classList.contains("pointer-events-none"))) close(); };
    document.addEventListener("keydown", onKey);
    $("[data-skip]").addEventListener("click", close);
    $("[data-enter]").addEventListener("click", close);

    later(() => $("[data-tag]").classList.remove("opacity-0", "translate-y-2"), 800);
    later(() => $("[data-progress]").classList.remove("opacity-0"), 1050);

    // Real loading steps: health, metadata, overview, alerts.
    const steps = [
      ["CHECKING API", () => api.health()],
      ["READING DATASET", () => api.meta()],
      ["COMPUTING OVERVIEW", () => api.overview("24h")],
      ["DERIVING ALERTS", () => api.unreadCount()],
    ];
    const setProgress = (n, label) => {
      $("[data-bar]").style.transform = `scaleX(${n / steps.length})`;
      $("[data-count]").textContent = `${n}/${steps.length}`;
      if (label) $("[data-label]").textContent = label;
    };
    const slowTimer = setTimeout(() => { $("[data-detail]").textContent = "Waking the API (free hosting can take up to a minute)…"; }, 4000);
    timers.push(slowTimer);

    const t0 = performance.now();
    (async () => {
      let meta = null;
      try {
        for (let i = 0; i < steps.length; i++) {
          setProgress(i, steps[i][0]);
          const out = await steps[i][1]();
          if (i === 1) meta = out;
        }
        clearTimeout(slowTimer);
        await new Promise((r) => setTimeout(r, reducedMotion() ? 0 : Math.max(0, 1200 - (performance.now() - t0))));
        setProgress(steps.length, "SYSTEM READY");
        $("[data-detail]").textContent = meta ? `${meta.rack_count} RACKS · ${meta.row_count} READINGS · ${meta.data_source}` : "";
      } catch (e) {
        clearTimeout(slowTimer);
        $("[data-label]").textContent = "API UNREACHABLE";
        $("[data-label]").classList.add("text-[#D94B45]");
        $("[data-detail]").textContent = API_BASE;
      }
      later(() => {
        const b = $("[data-enter]");
        b.classList.remove("opacity-0", "translate-y-3", "pointer-events-none");
        b.focus();
      }, Math.max(250, 1700 - (performance.now() - t0)));
    })();
  });
}
