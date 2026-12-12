// Intro sequence matching the reference site: scan line, masked grid, letter-rise wordmark, tagline,
// "INITIALIZING SENSORS → SYSTEM READY" progress, ENTER CONTROL ROOM, crossfade onto the dashboard.
// Plays on every page load (Skip / Esc / Enter dismiss it). The progress and the sensor counter track
// REAL API loading; the counter ends on the actual number of racks in the dataset.
import { api, API_BASE } from "./api.js";
import { reducedMotion } from "./motion.js";

export function shouldShowIntro() {
  return !new URLSearchParams(location.search).has("nointro");
}

export function playIntro() {
  return new Promise((resolve) => {
    const word = "THERMOGUARD";
    const EASE = "cubic-bezier(0.4,0,0.2,1)";
    const LETTERS_AT = 450;
    const overlay = document.createElement("div");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", "THERMOGUARD introduction");
    overlay.className = "fixed inset-0 z-[100] overflow-hidden bg-ink text-paper select-none";
    overlay.style.transition = `opacity 700ms ease-out, transform 700ms ease-out`;
    overlay.innerHTML = `
      <div data-grid class="tech-grid absolute inset-0" style="opacity:0;transition:opacity 1400ms ease-out;-webkit-mask-image:radial-gradient(#000 20%, transparent 75%);mask-image:radial-gradient(#000 20%, transparent 75%)"></div>
      <div class="absolute inset-x-0 top-0 h-px bg-electric shadow-[0_0_16px_2px_rgba(52,120,255,0.75)]" style="opacity:0;animation: scan-down 1.35s ${EASE} forwards"></div>
      <div data-label class="absolute left-5 top-5 font-mono text-[11px] tracking-[0.25em] text-steel" style="opacity:0;transition:opacity 700ms ease-out">TG / DC THERMAL / v1</div>
      <button type="button" data-skip class="absolute right-5 top-4 z-10 inline-flex items-center gap-2 rounded px-2 py-1 font-mono text-[11px] tracking-[0.25em] text-steel transition-colors hover:text-paper">SKIP INTRO <span aria-hidden="true">→</span></button>
      <div class="relative flex h-full flex-col items-center justify-center gap-8 px-6 text-center">
        <h1 class="flex overflow-hidden pb-[0.06em] font-extrabold leading-[0.92] tracking-[-0.045em] text-[clamp(2.6rem,12.5vw,11.5rem)]" aria-label="THERMOGUARD">
          ${[...word].map((ch, i) => `<span aria-hidden="true" class="inline-block ${i < 6 ? "text-paper" : "text-electric"}" style="opacity:0;animation: letter-rise 0.75s ${EASE} ${LETTERS_AT + i * 45}ms forwards">${ch}</span>`).join("")}
        </h1>
        <p data-tag class="font-mono text-[11px] tracking-[0.45em] text-steel sm:text-[13px]" style="opacity:0;transform:translateY(8px);transition:opacity 700ms ${EASE}, transform 700ms ${EASE}">INTELLIGENT DATA CENTRE COOLING</p>
        <div data-progress class="flex w-64 flex-col gap-2" style="opacity:0;transition:opacity 500ms ease-out">
          <div class="flex justify-between font-mono text-[10px] tracking-[0.25em] text-steel"><span data-state>INITIALIZING SENSORS</span><span data-count>0/0</span></div>
          <div class="h-px w-full bg-paper/10"><div data-bar class="h-full origin-left bg-electric" style="transform:scaleX(0);transition:transform 600ms ${EASE}"></div></div>
          <div data-detail class="min-h-[14px] font-mono text-[10px] tracking-[0.12em] text-steel/80"></div>
        </div>
        <button type="button" data-enter class="group inline-flex items-center gap-4 rounded bg-cobalt px-8 py-4 text-[13px] font-bold tracking-[0.2em] text-white transition-colors hover:bg-electric"
          style="opacity:0;transform:translateY(10px);pointer-events:none;transition:opacity 600ms ${EASE}, transform 600ms ${EASE}, background-color 200ms">
          ENTER CONTROL ROOM <span aria-hidden="true" class="transition-transform duration-300 group-hover:translate-x-1">→</span>
        </button>
      </div>`;
    document.body.appendChild(overlay);
    document.body.style.overflow = "hidden";

    const $ = (s) => overlay.querySelector(s);
    const fast = reducedMotion();
    const timers = [];
    const at = (ms, fn) => timers.push(setTimeout(fn, fast ? 0 : ms));
    const show = (el, extra = {}) => Object.assign(el.style, { opacity: "1", transform: "none", ...extra });
    let done = false;
    let ready = false;

    const close = () => {
      if (done) return;
      done = true;
      timers.forEach(clearTimeout);
      document.removeEventListener("keydown", onKey);
      overlay.style.opacity = "0";
      overlay.style.transform = "scale(1.03)";
      overlay.style.pointerEvents = "none";
      document.body.style.overflow = "";
      setTimeout(() => overlay.remove(), 700);
      resolve();
    };
    const onKey = (e) => {
      if (e.key === "Escape" || (e.key === "Enter" && ready)) close();
    };
    document.addEventListener("keydown", onKey);
    $("[data-skip]").addEventListener("click", close);
    $("[data-enter]").addEventListener("click", close);

    // Choreography (matches the reference's pacing).
    at(900, () => { show($("[data-grid]")); show($("[data-label]")); });
    at(1700, () => show($("[data-tag]")));
    at(2100, () => show($("[data-progress]")));

    // Real loading: metadata (rack count), health, overview, alerts.
    let total = 0;
    const steps = [
      async () => { const m = await api.meta(); total = m.rack_count; return m; },
      () => api.health(),
      () => api.overview("24h"),
      () => api.unreadCount(),
    ];
    const setProgress = (n) => {
      $("[data-bar]").style.transform = `scaleX(${n / steps.length})`;
      $("[data-count]").textContent = `${Math.round((n / steps.length) * total)}/${total}`;
    };
    const slow = setTimeout(() => { $("[data-detail]").textContent = "Waking the API… free hosting can take up to a minute"; }, 5000);
    timers.push(slow);

    const t0 = performance.now();
    const minDelay = (ms) => new Promise((r) => setTimeout(r, fast ? 0 : Math.max(0, ms - (performance.now() - t0))));

    (async () => {
      try {
        for (let i = 0; i < steps.length; i++) {
          await steps[i]();
          await minDelay(2200 + i * 230); // let the bar fill visibly, like the reference
          setProgress(i + 1);
        }
        clearTimeout(slow);
        await minDelay(3050);
        $("[data-state]").textContent = "SYSTEM READY";
        $("[data-detail]").textContent = "";
      } catch {
        clearTimeout(slow);
        $("[data-state]").textContent = "API UNREACHABLE";
        $("[data-state]").classList.add("text-crit");
        $("[data-detail]").textContent = API_BASE;
      }
      if (done) return;
      await minDelay(3400);
      ready = true;
      const b = $("[data-enter]");
      show(b, { pointerEvents: "auto" });
      b.focus({ preventScroll: true });
    })();
  });
}
