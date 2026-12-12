"""Core, side-effect-free computations on the telemetry DataFrame.

"Now" is always the latest timestamp in the data. Time windows are measured backwards
from it and contain only timestamps that actually exist.
"""

from __future__ import annotations

import math
import re
from typing import Any

import numpy as np
import pandas as pd

from .config import AppConfig, Thresholds

RANGE_PATTERN = re.compile(r"^(all|\d+[hd])$")


def r(value: float | None, nd: int = 3) -> float | None:
    """Round for presentation; None and non-finite values become None."""
    if value is None:
        return None
    value = float(value)
    return round(value, nd) if math.isfinite(value) else None


# ---------------------------------------------------------------- banding
def temperature_band(temp_c: float, th: Thresholds) -> str:
    """cool < cool_below_c <= normal < warning_c <= elevated < critical_c <= critical."""
    if temp_c >= th.critical_c:
        return "critical"
    if temp_c >= th.warning_c:
        return "elevated"
    if temp_c >= th.cool_below_c:
        return "normal"
    return "cool"


def band_to_status(band: str) -> str:
    return {"critical": "critical", "elevated": "warning"}.get(band, "normal")


def temperature_status(temp_c: float, th: Thresholds) -> str:
    return band_to_status(temperature_band(temp_c, th))


def band_definitions(th: Thresholds) -> list[dict[str, Any]]:
    return [
        {"band": "cool", "status": "normal", "min_c": None, "max_c": th.cool_below_c},
        {"band": "normal", "status": "normal", "min_c": th.cool_below_c, "max_c": th.warning_c},
        {"band": "elevated", "status": "warning", "min_c": th.warning_c, "max_c": th.critical_c},
        {"band": "critical", "status": "critical", "min_c": th.critical_c, "max_c": None},
    ]


def worst_status(statuses: list[str]) -> str:
    if "critical" in statuses:
        return "critical"
    if "warning" in statuses:
        return "warning"
    return "normal"


def with_bands(df: pd.DataFrame, th: Thresholds) -> pd.DataFrame:
    out = df.copy()
    out["band"] = out["temperature_c"].map(lambda t: temperature_band(t, th))
    out["status"] = out["band"].map(band_to_status)
    return out


# ---------------------------------------------------------------- time
def parse_range(range_str: str) -> pd.Timedelta | None:
    """'1h', '6h', '24h', '7d' -> Timedelta; 'all' -> None. Raises ValueError otherwise."""
    if not RANGE_PATTERN.match(range_str):
        raise ValueError("range must be 'all' or a number followed by 'h' or 'd' (e.g. 1h, 6h, 24h, 7d)")
    if range_str == "all":
        return None
    return pd.Timedelta(hours=int(range_str[:-1])) if range_str.endswith("h") else pd.Timedelta(days=int(range_str[:-1]))


def window(df: pd.DataFrame, range_str: str) -> tuple[pd.DataFrame, pd.Timestamp | None]:
    """Rows with latest - range <= timestamp <= latest (start inclusive)."""
    if df.empty:
        return df, None
    delta = parse_range(range_str)
    if delta is None:
        return df, df["timestamp"].min()
    start = df["timestamp"].max() - delta
    return df[df["timestamp"] >= start], start


def sampling_interval_hours(df: pd.DataFrame) -> tuple[float | None, str | None]:
    """Median spacing between consecutive distinct timestamps, in hours."""
    ts = np.sort(df["timestamp"].unique())
    if len(ts) < 2:
        return None, "insufficient_data: fewer than two distinct timestamps"
    diffs = np.diff(ts).astype("timedelta64[s]").astype(float) / 3600.0
    return float(np.median(diffs)), None


def snapshot(df: pd.DataFrame, ts: pd.Timestamp | None = None) -> pd.DataFrame:
    """Readings at one timestamp (default: latest)."""
    if df.empty:
        return df
    ts = df["timestamp"].max() if ts is None else ts
    return df[df["timestamp"] == ts].sort_values("rack_id")


def latest_per_rack(df: pd.DataFrame) -> pd.DataFrame:
    """Each rack's own most recent reading."""
    if df.empty:
        return df
    idx = df.groupby("rack_id")["timestamp"].idxmax()
    return df.loc[idx].sort_values("rack_id")


def fleet_averages(df: pd.DataFrame) -> dict[str, float | None]:
    """Fleet means of utilization and airflow at the latest timestamp."""
    snap = snapshot(df)
    if snap.empty:
        return {"utilization_pct": None, "airflow_m_s": None}
    return {
        "utilization_pct": float(snap["server_utilization_pct"].mean()),
        "airflow_m_s": float(snap["airflow_m_s"].mean()),
    }


def partial_pue(it_w: float, cooling_w: float) -> float | None:
    """(IT + cooling) / IT. None when IT power is zero."""
    return None if it_w <= 0 else (it_w + cooling_w) / it_w


def reading_dict(row: Any, th: Thresholds) -> dict[str, Any]:
    band = temperature_band(float(row.temperature_c), th)
    return {
        "rack_id": row.rack_id,
        "timestamp": row.timestamp.to_pydatetime(),
        "temperature_c": float(row.temperature_c),
        "power_consumption_w": float(row.power_consumption_w),
        "airflow_m_s": float(row.airflow_m_s),
        "server_utilization_pct": float(row.server_utilization_pct),
        "cooling_power_w": float(row.cooling_power_w),
        "band": band,
        "status": band_to_status(band),
    }


def topology_for(rack_id: str, cfg: AppConfig) -> tuple[str | None, str | None]:
    entry = cfg.topology.get(rack_id)
    return (entry["row"], entry["zone"]) if entry else (None, None)


def overview_time_series(df: pd.DataFrame, th: Thresholds) -> list[dict[str, Any]]:
    """One point per existing timestamp: avg/max temperature, hottest rack, IT and cooling kW."""
    points: list[dict[str, Any]] = []
    for ts, g in df.groupby("timestamp", sort=True):
        hottest = g.loc[g["temperature_c"].idxmax()]
        points.append(
            {
                "timestamp": ts.to_pydatetime(),
                "rack_count": int(len(g)),
                "avg_temperature_c": r(g["temperature_c"].mean()),
                "max_temperature_c": float(hottest["temperature_c"]),
                "hottest_rack_id": str(hottest["rack_id"]),
                "warning_threshold_c": th.warning_c,
                "critical_threshold_c": th.critical_c,
                "it_power_kw": r(g["power_consumption_w"].sum() / 1000.0, 4),
                "cooling_power_kw": r(g["cooling_power_w"].sum() / 1000.0, 4),
            }
        )
    return points
