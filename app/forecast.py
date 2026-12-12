"""Per-rack temperature forecast: ordinary least squares linear trend on observed data.

For rack i with points (x_k, y_k), x in hours since the first point used:
    slope b = Sxy / Sxx,  intercept a = ȳ - b·x̄
    residual standard error s = sqrt(SSE / (n - 2))
    prediction at x0: ŷ = a + b·x0
    prediction interval: ŷ ± t(1 - α/2, n - 2) · s · sqrt(1 + 1/n + (x0 - x̄)² / Sxx)
This is a simple statistical extrapolation, not a trained or deep-learning model.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd
from scipy import stats

from .analytics import fleet_averages, r, sampling_interval_hours
from .config import AppConfig


def fit_linear_trend(x: np.ndarray, y: np.ndarray) -> dict[str, Any]:
    """OLS of y on x. Returns slope, intercept, r_squared, residual_std_error, n, x_mean, sxx, dof."""
    n = len(x)
    x_mean, y_mean = float(x.mean()), float(y.mean())
    sxx = float(((x - x_mean) ** 2).sum())
    if sxx == 0:
        raise ValueError("all points share one timestamp")
    slope = float(((x - x_mean) * (y - y_mean)).sum() / sxx)
    intercept = y_mean - slope * x_mean
    resid = y - (intercept + slope * x)
    sse = float((resid**2).sum())
    sst = float(((y - y_mean) ** 2).sum())
    dof = n - 2
    return {
        "n": n,
        "slope": slope,
        "intercept": intercept,
        "x_mean": x_mean,
        "sxx": sxx,
        "dof": dof,
        "r_squared": None if sst == 0 else 1.0 - sse / sst,
        "residual_std_error": math.sqrt(sse / dof) if dof > 0 else None,
    }


def rack_forecast(df: pd.DataFrame, rack_id: str, cfg: AppConfig) -> dict[str, Any]:
    """Forecast one rack from its own observed history. Never fabricates points."""
    fc = cfg.forecast
    th = cfg.thresholds
    rack = df[df["rack_id"] == rack_id].sort_values("timestamp")
    if fc.max_points is not None:
        rack = rack.tail(fc.max_points)
    n = len(rack)
    base: dict[str, Any] = {
        "rack_id": rack_id,
        "model": fc.model,
        "available": False,
        "n_points": n,
        "min_points": fc.min_points,
        "forecasts": [],
        "explanation": [],
    }
    if n:
        base["current_temperature_c"] = float(rack["temperature_c"].iloc[-1])
        base["current_timestamp"] = rack["timestamp"].iloc[-1].to_pydatetime()
    if n < fc.min_points:
        base["reason"] = f"insufficient_data: {n} point(s), minimum is {fc.min_points}"
        return base
    interval_h, interval_reason = sampling_interval_hours(df)
    if interval_h is None:
        base["reason"] = interval_reason
        return base

    t0 = rack["timestamp"].iloc[0]
    x = ((rack["timestamp"] - t0).dt.total_seconds() / 3600.0).to_numpy(dtype=float)
    y = rack["temperature_c"].to_numpy(dtype=float)
    try:
        fit = fit_linear_trend(x, y)
    except ValueError as exc:
        base["reason"] = f"insufficient_data: {exc}"
        return base

    t_crit = (
        float(stats.t.ppf(1 - (1 - fc.confidence_level) / 2, fit["dof"]))
        if fit["dof"] > 0 and fit["residual_std_error"] is not None
        else None
    )
    last_x, last_ts = float(x[-1]), rack["timestamp"].iloc[-1]
    forecasts: list[dict[str, Any]] = []
    for h in fc.horizons_intervals:
        hours = h * interval_h
        x0 = last_x + hours
        pred = fit["intercept"] + fit["slope"] * x0
        item: dict[str, Any] = {
            "horizon_intervals": h,
            "horizon_hours": r(hours, 4),
            "target_timestamp": (last_ts + pd.Timedelta(hours=hours)).to_pydatetime(),
            "predicted_c": r(pred),
        }
        if t_crit is None:
            item["interval_reason"] = "insufficient_degrees_of_freedom: need at least 3 points for a prediction interval"
        else:
            half = t_crit * fit["residual_std_error"] * math.sqrt(1 + 1 / fit["n"] + (x0 - fit["x_mean"]) ** 2 / fit["sxx"])
            item["lower_c"], item["upper_c"] = r(pred - half), r(pred + half)
        forecasts.append(item)

    fleet = fleet_averages(df)
    latest = rack.iloc[-1]
    max_pred = max(f["predicted_c"] for f in forecasts)
    slope = fit["slope"]
    util, airflow = float(latest["server_utilization_pct"]), float(latest["airflow_m_s"])
    above_util = fleet["utilization_pct"] is not None and util > fleet["utilization_pct"]
    if max_pred >= th.critical_c:
        risk, why = "high", f"forecast reaches {max_pred:.2f} °C (≥ critical {th.critical_c} °C)"
    elif max_pred >= th.warning_c:
        risk, why = "elevated", f"forecast reaches {max_pred:.2f} °C (≥ warning {th.warning_c} °C)"
    elif slope > 0 or above_util:
        parts = []
        if slope > 0:
            parts.append(f"temperature trend is rising ({slope:+.2f} °C/h)")
        if above_util:
            parts.append(f"utilization {util:.0f}% is above fleet average {fleet['utilization_pct']:.1f}%")
        risk, why = "watch", "; ".join(parts)
    else:
        risk, why = "low", f"forecast stays at {max_pred:.2f} °C with a non-rising trend and utilization at or below fleet average"

    explanation = [
        f"Linear trend {slope:+.2f} °C/h fitted on {fit['n']} observed points spanning {last_x:.1f} h"
        + (f" (R² = {fit['r_squared']:.2f})." if fit["r_squared"] is not None else " (R² undefined: constant temperature)."),
    ]
    if fleet["utilization_pct"] is not None:
        explanation.append(
            f"Utilization {util:.0f}% vs fleet average {fleet['utilization_pct']:.1f}% at the latest timestamp."
        )
    if fleet["airflow_m_s"] is not None:
        explanation.append(f"Airflow {airflow:.2f} m/s vs fleet average {fleet['airflow_m_s']:.2f} m/s.")
    if fit["r_squared"] is not None and fit["r_squared"] < 0.5:
        explanation.append("Low R²: the linear trend explains little of the variation, treat the forecast as indicative only.")

    base.update(
        available=True,
        slope_c_per_h=r(slope, 4),
        intercept_c=r(fit["intercept"]),
        r_squared=r(fit["r_squared"], 4),
        residual_std_error=r(fit["residual_std_error"], 4),
        forecasts=forecasts,
        risk_level=risk,
        risk_reason=why,
        explanation=explanation,
    )
    return base


def all_forecasts(df: pd.DataFrame, cfg: AppConfig) -> dict[str, dict[str, Any]]:
    """Forecast for every rack present in the data, keyed by rack_id."""
    return {rack_id: rack_forecast(df, rack_id, cfg) for rack_id in sorted(df["rack_id"].unique())}


def max_predicted(forecast: dict[str, Any]) -> float | None:
    """Highest point forecast across horizons, or None when no forecast exists."""
    if not forecast.get("available") or not forecast["forecasts"]:
        return None
    return max(f["predicted_c"] for f in forecast["forecasts"])
