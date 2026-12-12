// Motion helpers ported from the reference site's behaviour, applied to real data only.
// Count-ups always end exactly on the API value; nothing here changes or invents a number.

export const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Staggered fade-up for the page's top-level blocks (and any [data-reveal] inside them). */
export function revealPage(root, step = 60) {
  const blocks = [...root.children, ...root.querySelectorAll("[data-reveal]")];
  blocks.forEach((el, i) => {
    el.classList.add("reveal");
    el.style.animationDelay = `${Math.min(i * step, 600)}ms`;
  });
}

/** Word-rise each [data-line] of a display heading (falls back to the heading itself). */
export function wordRise(el, step = 70) {
  if (!el || el.dataset.risen) return;
  el.dataset.risen = "1";
  const lines = el.querySelectorAll("[data-line]");
  let i = 0;
  (lines.length ? [...lines] : [el]).forEach((line) => {
    const words = line.textContent.trim().split(/\s+/);
    line.innerHTML = words.map((w) => `<span style="animation-delay:${i++ * step}ms">${w.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</span>`).join(" ");
    line.classList.add("word-rise", "overflow-hidden");
  });
}

/** Animate elements with data-count="<final>" from 0 to their exact final value. */
export function countUp(root, duration = 800) {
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

/** Thin progress bar at the top of the viewport on route changes. */
export function routeProgress() {
  let bar = document.getElementById("route-bar");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "route-bar";
    document.body.appendChild(bar);
  }
  bar.classList.remove("run");
  void bar.offsetWidth; // restart animation
  bar.classList.add("run");
}

/** One-shot sweep line over a container (heatmap floor). */
export function sweep(container) {
  if (!container || reducedMotion()) return;
  container.style.position = "relative";
  container.querySelector(".sweep-line")?.remove();
  const line = document.createElement("div");
  line.className = "sweep-line";
  line.style.setProperty("--sweep-h", `${container.clientHeight}px`);
  container.appendChild(line);
  line.addEventListener("animationend", () => line.remove());
}
