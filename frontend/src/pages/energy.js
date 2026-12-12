import { api } from "../api.js";
import { lineChart, barChart, destroyCharts, SERIES } from "../charts.js";
import { esc, icon, num, kw, fmtTs, fmtTime, fmtShort, kpiCard, pageHeader, rangeTabs } from "../ui.js";

const state = { range: "24h" };

async function render(el, ctx) {
  const e = await api.energy(state.range);
  if (!ctx.isCurrent()) return;
  const t = e.totals;
  const pts = e.per_timestamp;
  const best = e.efficiency_benchmark;
  destroyCharts(el);
  el.innerHTML = `
    ${pageHeader("Energy Analytics", `Energy integrated from sampled power (${esc(e.integration_method)}), last ${esc(e.range)} before ${fmtTs(e.as_of)}.`, rangeTabs(state.range))}
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      ${kpiCard({ label: "IT energy", iconName: "bolt", value: `${num(t.it_energy_kwh, 3)} kWh`, sub: `${e.intervals.length} interval${e.intervals.length === 1 ? "" : "s"} integrated` })}
      ${kpiCard({ label: "Cooling energy", iconName: "ac_unit", value: `${num(t.cooling_energy_kwh, 3)} kWh`, sub: `cooling ÷ IT = ${num(t.cooling_to_it_ratio, 3)}` })}
      ${kpiCard({ label: "Partial PUE (window)", iconName: "speed", value: num(t.partial_pue, 3), sub: `<span title="${esc(e.partial_pue_formula)}" class="tg-tooltip-anchor">cooling overhead only</span>` })}
      ${kpiCard({ label: "Best cooling W per IT W", iconName: "military_tech", iconCls: "text-tertiary", value: best.best_rack_id ? `${num(best.best_cooling_w_per_it_w, 3)}` : "—", sub: best.best_rack_id ? `${esc(best.best_rack_id)} · observation, not a saving` : "no data" })}
    </div>
    <div class="grid grid-cols-1 xl:grid-cols-2 gap-6" data-reveal>
      <div class="card card-pad"><h3 class="card-title">Power per reading (kW)</h3><p class="card-sub mb-2">Fleet sum at each timestamp in the data.</p><div class="chart-box h-64"><canvas id="e-power"></canvas></div></div>
      <div class="card card-pad"><h3 class="card-title">Partial PUE per reading</h3><p class="card-sub mb-2">${esc(e.partial_pue_formula)}</p><div class="chart-box h-64"><canvas id="e-pue"></canvas></div></div>
    </div>
    <div class="grid grid-cols-1 xl:grid-cols-3 gap-6" data-reveal>
      <div class="card card-pad xl:col-span-2">
        <h3 class="card-title">Rack cooling efficiency</h3>
        <p class="card-sub mb-2">Σ cooling W ÷ Σ IT W over the window, lower is better. The gap is measured against the best rack (${esc(best.best_rack_id ?? "—")}). ${esc(best.label)}</p>
        <div class="chart-box" style="height:${Math.max(220, e.rack_efficiency.length * 30)}px"><canvas id="e-eff"></canvas></div>
        <details class="text-body-sm mt-2"><summary class="cursor-pointer text-primary">Show as table</summary>
          <table class="tbl mt-2"><thead><tr><th>#</th><th>Rack</th><th>Samples</th><th>Σ IT W</th><th>Σ cooling W</th><th>Cooling W / IT W</th><th>Gap vs best</th></tr></thead><tbody>
          ${e.rack_efficiency.map((r) => `<tr><td>${r.rank}</td><td>${esc(r.rack_id)}</td><td>${r.samples}</td><td>${num(r.it_power_sum_w, 1)}</td><td>${num(r.cooling_power_sum_w, 1)}</td><td>${num(r.cooling_w_per_it_w, 4)}</td><td>+${num(r.efficiency_gap_vs_best, 4)}</td></tr>`).join("")}
          </tbody></table></details>
      </div>
      <div class="card card-pad space-y-3">
        <h3 class="card-title">Method</h3>
        <div class="font-mono text-label-md">${esc(e.integration_formula)}</div>
        <ul class="list-disc pl-5 text-body-sm text-on-surface-variant space-y-1">${e.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>
        ${e.skipped_intervals.length ? `<div class="text-body-sm text-amber-700">${icon("warning", "icon-xs")} ${e.skipped_intervals.length} gap(s) not integrated.</div>` : ""}
        <table class="tbl"><thead><tr><th>Interval</th><th>h</th><th>IT kWh</th><th>Cooling kWh</th></tr></thead><tbody>
          ${e.intervals.map((i) => `<tr><td class="whitespace-nowrap">${fmtTime(i.start)}–${fmtTime(i.end)}</td><td>${num(i.hours, 2)}</td><td>${num(i.it_energy_kwh, 4)}</td><td>${num(i.cooling_energy_kwh, 4)}</td></tr>`).join("") || `<tr><td colspan="4" class="muted-note">Fewer than two readings in this window.</td></tr>`}
        </tbody></table>
      </div>
    </div>`;

  const labels = pts.map((p) => fmtTime(p.timestamp));
  barChart(el.querySelector("#e-power"), {
    labels, yUnit: " kW",
    series: [
      { label: "IT power", data: pts.map((p) => p.it_power_kw), color: SERIES.s1 },
      { label: "Cooling power", data: pts.map((p) => p.cooling_power_kw), color: SERIES.s2 },
    ],
  });
  lineChart(el.querySelector("#e-pue"), { labels, yUnit: "", series: [{ label: "Partial PUE", data: pts.map((p) => p.partial_pue), color: SERIES.s1 }] });
  barChart(el.querySelector("#e-eff"), {
    labels: e.rack_efficiency.map((r) => r.rack_id), horizontal: true, yUnit: " W/W", yTitle: "cooling W per IT W",
    series: [{ label: "Cooling W per IT W", data: e.rack_efficiency.map((r) => r.cooling_w_per_it_w), color: SERIES.s2 }],
  });
  el.querySelectorAll("[data-range]").forEach((b) => b.addEventListener("click", () => { state.range = b.dataset.range; render(el, ctx); }));
}

export default { render, live: false, destroy() {} };
