"""Energy analytics by integrating sampled power over time.

For each pair of consecutive timestamps (t_i, t_{i+1}) with Δt = t_{i+1} − t_i (hours), and each
rack that has a reading at BOTH timestamps:
    trapezoidal : E = (P_i + P_{i+1}) / 2 · Δt
    rectangular : E = P_i · Δt               (left Riemann sum)
Intervals with Δt > max_gap_intervals × sampling interval are not integrated (reported as gaps).
No savings, baselines or "optimised" figures are produced: the data has no before/after measurements.
"""

from __future__ import annotations

from typing import Any

import pandas as pd

from .analytics import partial_pue, r, sampling_interval_hours
from .config import AppConfig

FORMULAS = {
    "trapezoidal": "E_interval = Σ_racks (P_i + P_(i+1)) / 2 × Δt_hours; kWh = Wh / 1000",
    "rectangular": "E_interval = Σ_racks P_i × Δt_hours (left Riemann sum); kWh = Wh / 1000",
}


def energy_analytics(window_df: pd.DataFrame, full_df: pd.DataFrame, cfg: AppConfig) -> dict[str, Any]:
    """Compute interval energies, per-timestamp ratios and per-rack efficiency for a window."""
    method = cfg.energy.integration_method
    interval_h, _ = sampling_interval_hours(full_df)
    intervals: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []
    total_it_wh = total_cool_wh = 0.0

    timestamps = sorted(window_df["timestamp"].unique())
    by_ts = {ts: g.set_index("rack_id") for ts, g in window_df.groupby("timestamp")}
    for t0, t1 in zip(timestamps[:-1], timestamps[1:]):
        t0, t1 = pd.Timestamp(t0), pd.Timestamp(t1)
        hours = (t1 - t0).total_seconds() / 3600.0
        if interval_h is not None and hours > cfg.energy.max_gap_intervals * interval_h:
            skipped.append({
                "start": t0.to_pydatetime(), "end": t1.to_pydatetime(), "hours": r(hours, 4),
                "reason": f"data_gap: {hours:.2f} h exceeds {cfg.energy.max_gap_intervals} × sampling interval",
            })
            continue
        a, b = by_ts[t0], by_ts[t1]
        racks = a.index.intersection(b.index)
        if method == "trapezoidal":
            it_wh = float(((a.loc[racks, "power_consumption_w"] + b.loc[racks, "power_consumption_w"]) / 2).sum() * hours)
            cool_wh = float(((a.loc[racks, "cooling_power_w"] + b.loc[racks, "cooling_power_w"]) / 2).sum() * hours)
        else:
            it_wh = float(a.loc[racks, "power_consumption_w"].sum() * hours)
            cool_wh = float(a.loc[racks, "cooling_power_w"].sum() * hours)
        total_it_wh += it_wh
        total_cool_wh += cool_wh
        intervals.append({
            "start": t0.to_pydatetime(), "end": t1.to_pydatetime(), "hours": r(hours, 4),
            "racks_integrated": int(len(racks)),
            "it_energy_kwh": r(it_wh / 1000.0, 5), "cooling_energy_kwh": r(cool_wh / 1000.0, 5),
        })

    per_ts: list[dict[str, Any]] = []
    for ts, g in window_df.groupby("timestamp", sort=True):
        it_w, cool_w = float(g["power_consumption_w"].sum()), float(g["cooling_power_w"].sum())
        per_ts.append({
            "timestamp": ts.to_pydatetime(), "rack_count": int(len(g)),
            "it_power_kw": r(it_w / 1000.0, 4), "cooling_power_kw": r(cool_w / 1000.0, 4),
            "cooling_to_it_ratio": r(cool_w / it_w, 4) if it_w > 0 else None,
            "partial_pue": r(partial_pue(it_w, cool_w), 4),
        })

    eff = (
        window_df.groupby("rack_id")
        .agg(samples=("temperature_c", "size"), it=("power_consumption_w", "sum"), cool=("cooling_power_w", "sum"))
        .reset_index()
    )
    eff = eff[eff["it"] > 0].copy()
    eff["ratio"] = eff["cool"] / eff["it"]
    eff = eff.sort_values(["ratio", "rack_id"]).reset_index(drop=True)
    best = eff.iloc[0] if len(eff) else None
    rack_eff = [
        {
            "rank": i + 1, "rack_id": row.rack_id, "samples": int(row.samples),
            "it_power_sum_w": r(row.it, 2), "cooling_power_sum_w": r(row.cool, 2),
            "cooling_w_per_it_w": r(row.ratio, 4),
            "efficiency_gap_vs_best": r(row.ratio - best.ratio, 4),  # type: ignore[union-attr]
        }
        for i, row in enumerate(eff.itertuples(index=False))
    ]

    notes = [
        f"Integration method: {method}. Sampling interval inferred from the data: "
        + (f"{interval_h:g} h." if interval_h is not None else "unknown (fewer than two timestamps)."),
        "With hourly samples, energy assumes power varies linearly (trapezoidal) or stays constant "
        "(rectangular) between readings; short spikes between samples are not captured.",
        "cooling_w_per_it_w = Σ cooling_power_w / Σ power_consumption_w over the window (lower is better).",
        "No savings or optimised-cooling figures are reported: the data contains no measured before/after comparison.",
    ]
    if len(timestamps) < 2:
        notes.append("insufficient_data: fewer than two timestamps in the window, so no interval energy can be integrated.")

    return {
        "integration_method": method,
        "integration_formula": FORMULAS[method],
        "sampling_interval_hours": interval_h,
        "totals": {
            "it_energy_kwh": r(total_it_wh / 1000.0, 5),
            "cooling_energy_kwh": r(total_cool_wh / 1000.0, 5),
            "cooling_to_it_ratio": r(total_cool_wh / total_it_wh, 4) if total_it_wh > 0 else None,
            "partial_pue": r(partial_pue(total_it_wh, total_cool_wh), 4),
        },
        "intervals": intervals,
        "skipped_intervals": skipped,
        "per_timestamp": per_ts,
        "rack_efficiency": rack_eff,
        "efficiency_benchmark": {
            "best_rack_id": None if best is None else best.rack_id,
            "best_cooling_w_per_it_w": None if best is None else r(best.ratio, 4),
        },
        "notes": notes,
    }
