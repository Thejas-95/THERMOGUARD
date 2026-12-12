"""Alerts derived only from real readings.

Per rack, readings are walked in time order:
  * a threshold alert ("warning" / "critical") is raised when the rack's status changes into
    that level; consecutive readings at the same level do not raise it again;
  * an "anomaly" alert is raised when the anomaly flag turns on (not on every flagged reading).
Each alert carries the timestamp of the reading that caused it. Relative times are left to
the frontend, which should measure them from `as_of` (the latest data timestamp).
"""

from __future__ import annotations

from typing import Any

import pandas as pd

from .analytics import r, temperature_status
from .anomaly import anomaly_message
from .config import AppConfig

SEVERITY = {"critical": 0, "anomaly": 1, "warning": 2}


def derive_alerts(scored: pd.DataFrame, cfg: AppConfig) -> list[dict[str, Any]]:
    """Return alerts newest first. `scored` must contain residual_c / is_anomaly columns."""
    th = cfg.thresholds
    alerts: list[dict[str, Any]] = []
    for rack_id, g in scored.sort_values("timestamp").groupby("rack_id", sort=True):
        prev_status: str | None = None
        prev_anomaly = False
        for row in g.itertuples(index=False):
            status = temperature_status(row.temperature_c, th)
            ts_key = row.timestamp.strftime("%Y%m%dT%H%M")
            if status in ("warning", "critical") and status != prev_status:
                threshold = th.critical_c if status == "critical" else th.warning_c
                label = "critical" if status == "critical" else "warning"
                alerts.append({
                    "id": f"{rack_id}-{status.upper()}-{ts_key}",
                    "rack_id": rack_id,
                    "type": status,
                    "timestamp": row.timestamp.to_pydatetime(),
                    "message": f"{rack_id} at {row.temperature_c} °C, at or above the {label} threshold of {threshold} °C.",
                    "temperature_c": float(row.temperature_c),
                    "threshold_c": threshold,
                    "residual_c": None,
                })
            prev_status = status
            flagged = bool(row.is_anomaly) if row.is_anomaly is not None and row.is_anomaly == row.is_anomaly else False
            if flagged and not prev_anomaly:
                alerts.append({
                    "id": f"{rack_id}-ANOMALY-{ts_key}",
                    "rack_id": rack_id,
                    "type": "anomaly",
                    "timestamp": row.timestamp.to_pydatetime(),
                    "message": f"{rack_id}: {anomaly_message(float(row.residual_c))}",
                    "temperature_c": float(row.temperature_c),
                    "threshold_c": None,
                    "residual_c": r(row.residual_c),
                })
            prev_anomaly = flagged
    alerts.sort(key=lambda a: (-a["timestamp"].timestamp(), SEVERITY[a["type"]], a["rack_id"]))
    return alerts
