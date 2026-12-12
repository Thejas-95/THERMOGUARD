// Motion helpers ported from the reference site (sample1-main), applied to real data only.
// Count-ups always end exactly on the API value; nothing here changes or invents a number.

export const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

let observer = null;

/**
 * Reference behaviour: the whole page fades up once (`page-enter`, 0.55 s), and sections marked
 * [data-reveal] fade up as they scroll into view (`Reveal`: IntersectionObserver, threshold 0.08,
 * rootMargin -40px at the bottom, 0.7 s). `data-reveal-delay` staggers siblings, as `<Reveal delay>`.
 */
export function revealPage(root) {
  root.classList.remove("page-enter");
  void root.offsetWidth; // restart the entrance animation
  root.classList.add("page-enter");

  observer?.disconnect();
  const targets = root.querySelectorAll("[data-reveal]");
  if (reducedMotion() || !("IntersectionObserver" in window)) {
    targets.forEach((el) => el.classList.add("reveal", "is-visible"));
    return;
  }
  observer = new IntersectionObserver(
    (entries) => entries.forEach((e) => {
      if (!e.isIntersecting) return;
      e.target.classList.add("is-visible");
      observer.unobserve(e.target);
    }),
    { threshold: 0.08, rootMargin: "0px 0px -40px 0px" },
  );
  targets.forEach((el) => {
    el.classList.add("reveal");
    el.style.transitionDelay = `${Number(el.dataset.revealDelay || 0)}ms`;
    observer.observe(el);
  });
}

/** Animate elements with data-count="<final>" up to their exact final value (reference: 1100 ms, ease-out cubic). */
export function countUp(root, duration = 1100) {
  const els = root.querySelectorAll("[data-count]");
  if (reducedMotion()) return;
  els.forEach((el) => {
    const target = Number(el.dataset.count);
    if (!Number.isFinite(target)) return;
    const decimals = Number(el.dataset.decimals ?? 0);
    const finalText = el.textContent;
    const start = performance.now();
    const fmt = (v) => v.toLocaleString("en-GB", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = t < 1 ? fmt(target * eased) : finalText;
      if (t < 1) requestAnimationFrame(tick);
    };
    el.textContent = fmt(0);
    requestAnimationFrame(tick);
  });
}

/** 2 px bar under the top bar on every route change (reference: route-progress, 0.6 s). */
export function routeProgress() {
  const bar = document.getElementById("route-bar");
  if (!bar) return;
  bar.classList.remove("run");
  void bar.offsetWidth; // restart animation
  bar.classList.add("run");
}

/** Markup for the heatmap floor's continuous scan line (reference: floor-sweep, 7 s linear, infinite). */
export const floorSweep = () =>
  `<div class="floor-sweep pointer-events-none absolute inset-0 z-10" aria-hidden="true"><div class="h-px w-full bg-electric/80 shadow-[0_0_24px_4px_rgba(52,120,255,0.35)]"></div></div>`;
