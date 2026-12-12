"""Thermal anomaly detection from a regression fitted on the real data.

Model (pooled over all racks and timestamps):
    temperature_c = β0 + β1·power_consumption_w + β2·airflow_m_s + β3·server_utilization_pct + ε
Residual = measured − expected. A reading is flagged when
    residual > k · residual_std,   residual_std = sqrt(SSE / (n − p)),  k from config.
Only positive residuals (hotter than predicted) are flagged.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from .analytics import r
from .config import AppConfig

FEATURES = ["power_consumption_w", "airflow_m_s", "server_utilization_pct"]


def fit_anomaly_model(df: pd.DataFrame, cfg: AppConfig) -> dict[str, Any]:
    """Fit the pooled OLS model. Returns model info (available=False with a reason if not fittable)."""
    a = cfg.anomaly
    n, p = len(df), len(FEATURES) + 1
    info: dict[str, Any] = {
        "available": False,
        "n_samples": n,
        "min_samples": a.min_samples,
        "residual_std_multiplier": a.residual_std_multiplier,
    }
    if n < max(a.min_samples, p + 1):
        info["reason"] = f"insufficient_data: {n} sample(s), minimum is {max(a.min_samples, p + 1)}"
        return info
    X = np.column_stack([np.ones(n), df[FEATURES].to_numpy(dtype=float)])
    y = df["temperature_c"].to_numpy(dtype=float)
    if np.linalg.matrix_rank(X) < p:
        info["reason"] = "insufficient_data: predictors are collinear or constant, the model cannot be identified"
        return info
    beta, *_ = np.linalg.lstsq(X, y, rcond=None)
    resid = y - X @ beta
    sse = float((resid**2).sum())
    sst = float(((y - y.mean()) ** 2).sum())
    residual_std = math.sqrt(sse / (n - p))
    info.update(
        available=True,
        r_squared=r(1 - sse / sst, 4) if sst > 0 else None,
        residual_std=r(residual_std, 4),
        threshold_c=r(a.residual_std_multiplier * residual_std, 4),
        coefficients={"intercept": r(beta[0], 6), **{f: r(b, 6) for f, b in zip(FEATURES, beta[1:])}},
        _beta=beta,
        _threshold=a.residual_std_multiplier * residual_std,
    )
    return info


def public_model_info(model: dict[str, Any]) -> dict[str, Any]:
    """Strip private fields before returning the model through the API."""
    return {k: v for k, v in model.items() if not k.startswith("_")}


def anomaly_message(residual_c: float) -> str:
    return (
        f"Temperature is {residual_c:.2f} °C above what power, airflow and utilization predict. "
        "Possible airflow obstruction, recirculation or bypass."
    )


def score_rows(rows: pd.DataFrame, model: dict[str, Any]) -> list[dict[str, Any]]:
    """Expected temperature, residual and anomaly flag for each row."""
    out: list[dict[str, Any]] = []
    for row in rows.itertuples(index=False):
        item: dict[str, Any] = {
            "rack_id": row.rack_id,
            "timestamp": row.timestamp.to_pydatetime(),
            "measured_c": float(row.temperature_c),
        }
        if not model["available"]:
            item["reason"] = model["reason"]
        else:
            beta = model["_beta"]
            expected = float(beta[0] + sum(b * float(getattr(row, f)) for b, f in zip(beta[1:], FEATURES)))
            residual = float(row.temperature_c) - expected
            flag = residual > model["_threshold"]
            item.update(
                expected_c=r(expected),
                residual_c=r(residual),
                threshold_c=r(model["_threshold"]),
                is_anomaly=bool(flag),
                message=anomaly_message(residual) if flag else None,
            )
        out.append(item)
    return out


def scored_frame(df: pd.DataFrame, model: dict[str, Any]) -> pd.DataFrame:
    """The full data with expected_c / residual_c / is_anomaly columns (NaN/None when unavailable)."""
    out = df.copy()
    if not model["available"]:
        out["expected_c"] = np.nan
        out["residual_c"] = np.nan
        out["is_anomaly"] = None
        return out
    beta = model["_beta"]
    X = np.column_stack([np.ones(len(out)), out[FEATURES].to_numpy(dtype=float)])
    out["expected_c"] = X @ beta
    out["residual_c"] = out["temperature_c"] - out["expected_c"]
    out["is_anomaly"] = out["residual_c"] > model["_threshold"]
    return out
