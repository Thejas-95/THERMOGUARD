// Intro sequence matching the reference site's IntroSequence step-for-step:
//   200 ms scan line · 950 ms letter-rise wordmark · 1500 ms grid + corner label · 2050 ms tagline
//   2450 ms progress · 3400 ms SYSTEM READY + ENTER CONTROL ROOM · exit: fade + scale(1.04) over 700 ms.
// Plays on every page load (Skip / Esc / Enter dismiss it; ?nointro skips it).
// Difference by design: "SYSTEM READY" also waits for the real API to load, and the counter shows the
// actual number of racks in the dataset instead of a fixed figure.
import { api, API_BASE } from "./api.js";
import { reducedMotion } from "./motion.js";

const WORD = "THERMOGUARD";
const STEP_TIMES = [200, 950, 1500, 2050, 2450, 3400];

export function shouldShowIntro() {
  return !new URLSearchParams(location.search).has("nointro");
}

export function playIntro() {
  return new Promise((resolve) => {
    const reduced = reducedMotion();
    const overlay = document.createElement("div");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "THERMOGUARD introduction");
    overlay.className = "fixed inset-0 z-[100] overflow-hidden bg-ink text-paper select-none";
    overlay.style.transition = "opacity 700ms ease-out, transform 700ms ease-out";
    overlay.innerHTML = `
      <div aria-hidden="true" data-grid class="tech-grid intro-grid absolute inset-0" style="opacity:0;transition:opacity 1400ms"></div>
      <div aria-hidden="true" data-scan class="absolute inset-x-0 top-0 h-px bg-electric" style="opacity:0"></div>
      <div data-label class="absolute inset-x-5 top-5 md:inset-x-8 md:top-7 font-mono text-[11px] tracking-[0.25em] text-steel" style="opacity:0;transition:opacity 700ms"><span aria-hidden="true">TG / DC THERMAL / v1</span></div>
      <button type="button" data-skip class="absolute right-5 top-4 md:right-8 md:top-6 z-10 inline-flex items-center gap-2 rounded px-2 py-1 font-mono text-[11px] tracking-[0.25em] text-steel transition-colors hover:text-paper">SKIP INTRO <span aria-hidden="true">→</span></button>
      <div class="relative flex h-full flex-col items-center justify-center gap-8 px-6 text-center">
        <h1 aria-label="${WORD}" class="flex overflow-hidden pb-1 text-[clamp(2.6rem,12.5vw,11.5rem)] font-extrabold leading-[0.95] tracking-[-0.045em]">
          ${[...WORD].map((ch, i) => `<span aria-hidden="true" data-letter class="opacity-0 ${i >= 6 ? "text-electric" : "text-paper"}" style="animation-delay:${i * 45}ms">${ch}</span>`).join("")}
        </h1>
        <p data-tag class="font-mono text-[11px] tracking-[0.45em] text-steel sm:text-sm" style="opacity:0;transform:translateY(0.5rem);transition:all 700ms cubic-bezier(0.4,0,0.2,1)">INTELLIGENT DATA CENTRE COOLING</p>
        <div data-progress role="status" aria-live="polite" class="flex w-64 flex-col gap-2" style="opacity:0;transition:opacity 500ms">
          <div class="flex justify-between font-mono text-[10px] tracking-[0.25em] text-steel"><span data-state>INITIALIZING SENSORS</span><span data-count>··</span></div>
          <div class="h-px w-full bg-paper/10"><div data-bar class="h-full origin-left bg-electric" style="transform:scaleX(0);transition:transform 900ms cubic-bezier(0.4,0,0.2,1)"></div></div>
          <div data-detail class="min-h-[14px] font-mono text-[10px] tracking-[0.12em] text-steel/80"></div>
        </div>
        <button type="button" data-enter tabindex="-1" aria-hidden="true" class="group inline-flex items-center gap-4 rounded bg-cobalt px-8 py-4 text-sm font-bold tracking-[0.2em] text-paper hover:bg-electric"
          style="opacity:0;transform:translateY(0.75rem);pointer-events:none;transition:all 500ms cubic-bezier(0.4,0,0.2,1)">
          ENTER CONTROL ROOM <span aria-hidden="true" class="transition-transform duration-300 group-hover:translate-x-1">→</span>
        </button>
      </div>`;
    document.body.appendChild(overlay);
    document.body.style.overflow = "hidden";

    const $ = (s) => overlay.querySelector(s);
    const show = (el, extra = {}) => Object.assign(el.style, { opacity: "1", transform: "none", ...extra });
    const timers = [];
    let done = false;
    let ready = false;

    const close = () => {
      if (done) return;
      done = true;
      timers.forEach(clearTimeout);
      document.removeEventListener("keydown", onKey);
      Object.assign(overlay.style, { opacity: "0", transform: "scale(1.04)", pointerEvents: "none" });
      document.body.style.overflow = "";
      setTimeout(() => overlay.remove(), reduced ? 0 : 700);
      resolve();
    };
    const onKey = (e) => {
      if (e.key === "Escape" || (e.key === "Enter" && ready)) close();
    };
    document.addEventListener("keydown", onKey);
    $("[data-skip]").addEventListener("click", close);
    $("[data-enter]").addEventListener("click", close);

    // ---- real loading (runs in parallel with the choreography)
    const steps = [() => api.meta(), () => api.health(), () => api.overview("24h"), () => api.unreadCount()];
    let loaded = 0;
    let progressShown = false;
    const updateBar = () => { if (progressShown) $("[data-bar]").style.transform = `scaleX(${loaded / steps.length})`; };
    const loading = (async () => {
      let meta = null;
      for (const step of steps) {
        const out = await step();
        if (!meta) meta = out;
        loaded += 1;
        updateBar();
      }
      return meta;
    })();
    const slow = setTimeout(() => { $("[data-detail]").textContent = "Waking the API… free hosting can take up to a minute"; }, 6000);
    timers.push(slow);

    // ---- choreography, step for step with the reference
    const stepActions = [
      () => { const s = $("[data-scan]"); s.style.opacity = ""; s.classList.add("intro-scan"); },
      () => overlay.querySelectorAll("[data-letter]").forEach((l) => { l.classList.remove("opacity-0"); l.classList.add("intro-letter"); }),
      () => { show($("[data-grid]")); show($("[data-label]")); },
      () => show($("[data-tag]")),
      () => { show($("[data-progress]")); progressShown = true; updateBar(); },
      async () => {
        let meta;
        try {
          meta = await loading;
        } catch {
          clearTimeout(slow);
          $("[data-state]").textContent = "API UNREACHABLE";
          $("[data-state]").classList.add("text-crit");
          $("[data-detail]").textContent = API_BASE;
          enableEnter();
          return;
        }
        clearTimeout(slow);
        if (done) return;
        // let the bar finish its fill before declaring ready
        setTimeout(() => {
          $("[data-state]").textContent = "SYSTEM READY";
          $("[data-count]").textContent = `${meta.rack_count}/${meta.rack_count}`;
          $("[data-detail]").textContent = "";
          enableEnter();
        }, reduced ? 0 : 150);
      },
    ];
    const enableEnter = () => {
      if (done) return;
      ready = true;
      const b = $("[data-enter]");
      b.tabIndex = 0;
      b.removeAttribute("aria-hidden");
      show(b, { pointerEvents: "auto" });
      b.focus({ preventScroll: true });
    };

    if (reduced) {
      stepActions.slice(1).forEach((fn) => fn());
      overlay.querySelectorAll("[data-letter]").forEach((l) => l.classList.remove("intro-letter"));
    } else {
      STEP_TIMES.forEach((ms, i) => timers.push(setTimeout(stepActions[i], ms)));
    }
  });
}
