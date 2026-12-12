// Chart.js wrappers following the dataviz rules: one y-axis per chart, thin marks, legend for >= 2 series,
// index tooltips on lines, per-bar tooltips on bars, recessive grid. Series colours validated for CVD.
import {
  Chart, LineController, BarController, LineElement, BarElement, PointElement,
  LinearScale, CategoryScale, Filler, Tooltip, Legend,
} from "chart.js";

Chart.register(LineController, BarController, LineElement, BarElement, PointElement, LinearScale, CategoryScale, Filler, Tooltip, Legend);

export const SERIES = { s1: "#2878b5", s2: "#c2650a", s3: "#6e4fc2" };
export const THRESHOLD = { warning: "#D99A26", critical: "#D94B45" };
const TEXT = "#404750";
const GRID = "#eceef0";

Chart.defaults.font.family = "Inter, system-ui, sans-serif";
Chart.defaults.font.size = 12;
Chart.defaults.color = TEXT;

// Vertical crosshair at the hovered index (as on the reference site's charts).
const crosshair = {
  id: "tgCrosshair",
  afterDatasetsDraw(chart) {
    const active = chart.tooltip?.getActiveElements?.() || [];
    if (!active.length || chart.config.type !== "line") return;
    const x = active[0].element.x;
    const { top, bottom } = chart.chartArea;
    const ctx = chart.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(23,33,43,0.35)";
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.restore();
  },
};
Chart.register(crosshair);

const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const live = new Set();
export function destroyCharts() {
  for (const c of live) c.destroy();
  live.clear();
}

function baseOptions({ yTitle, yUnit = "", legend = true, suggestedMin, suggestedMax, beginAtZero = false }) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: reduced() ? false : { duration: 700, easing: "easeOutQuart" },
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: {
        display: legend,
        position: "top",
        align: "end",
        labels: {
          usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 14,
          filter: (item) => !item.text.startsWith("_"),
          // Swatch takes the series' line colour, never its translucent area fill.
          generateLabels: (chart) => Chart.defaults.plugins.legend.labels.generateLabels(chart).map((l) => {
            const ds = chart.data.datasets[l.datasetIndex];
            return ds?.borderColor ? { ...l, fillStyle: ds.borderColor, strokeStyle: ds.borderColor } : l;
          }),
        },
      },
      tooltip: {
        backgroundColor: "#17212B",
        padding: 10,
        filter: (item) => !item.dataset.label.startsWith("_") && item.raw !== null,
        callbacks: {
          label: (ctx) => {
            const v = ctx.parsed.y ?? ctx.parsed.x;
            return ` ${ctx.dataset.label}: ${v === null || v === undefined ? "—" : v.toLocaleString("en-GB", { maximumFractionDigits: 3 })}${yUnit}`;
          },
        },
      },
    },
    scales: {
      x: { grid: { display: false }, border: { color: "#c0c7d1" }, ticks: { maxRotation: 0, autoSkipPadding: 12 } },
      y: {
        beginAtZero,
        suggestedMin,
        suggestedMax,
        grid: { color: GRID },
        border: { display: false },
        title: { display: !!yTitle, text: yTitle, color: TEXT },
      },
    },
  };
}

/** Lines over a category axis. series: [{label, data, color, dash?, points?}] ; labels starting with "_" are hidden helpers. */
export function lineChart(canvas, { labels, series, yTitle, yUnit, suggestedMin, suggestedMax }) {
  const chart = new Chart(canvas, {
    type: "line",
    data: {
      labels,
      datasets: series.map((s) => ({
        label: s.label,
        data: s.data,
        borderColor: s.color,
        backgroundColor: s.fillColor || s.color,
        pointBackgroundColor: s.color,
        borderWidth: s.dash ? 1.5 : 2,
        borderDash: s.dash || [],
        pointRadius: s.points === false ? 0 : 4,
        pointHoverRadius: s.points === false ? 0 : 6,
        pointBorderColor: "#ffffff",
        pointBorderWidth: 2,
        showLine: s.line !== false,
        fill: s.fill ?? false,
        spanGaps: false,
        tension: 0,
        order: s.order ?? 0,
      })),
    },
    options: baseOptions({ yTitle, yUnit, legend: series.filter((s) => !s.label.startsWith("_")).length >= 2, suggestedMin, suggestedMax }),
  });
  live.add(chart);
  return chart;
}

/** Grouped bars (vertical) or ranked bars (horizontal). */
export function barChart(canvas, { labels, series, yTitle, yUnit, horizontal = false, beginAtZero = true }) {
  const opts = baseOptions({ yTitle, yUnit, legend: series.length >= 2, beginAtZero });
  opts.interaction = { mode: "nearest", intersect: true, axis: horizontal ? "y" : "x" };
  if (horizontal) {
    opts.indexAxis = "y";
    opts.scales = {
      x: { beginAtZero, grid: { color: GRID }, border: { display: false }, title: { display: !!yTitle, text: yTitle, color: TEXT } },
      y: { grid: { display: false }, border: { color: "#c0c7d1" } },
    };
    opts.plugins.tooltip.callbacks.label = (ctx) => ` ${ctx.dataset.label}: ${ctx.parsed.x.toLocaleString("en-GB", { maximumFractionDigits: 4 })}${yUnit || ""}`;
  }
  const chart = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: series.map((s) => ({
        label: s.label,
        data: s.data,
        backgroundColor: s.colors || s.color,
        borderRadius: 4,
        borderSkipped: "start",
        borderColor: "#ffffff",
        borderWidth: { top: 0, right: 2, bottom: 0, left: 2 },
        maxBarThickness: 36,
        categoryPercentage: 0.7,
        barPercentage: 0.9,
      })),
    },
    options: opts,
  });
  live.add(chart);
  return chart;
}
