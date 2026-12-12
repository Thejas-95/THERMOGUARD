"""Rule-based cooling recommendations with hard safety guardrails.

Recommendation-only: nothing here, or anywhere in this backend, connects to or controls
cooling hardware. Acknowledge/dismiss only change a status row in SQLite.

Types (one rack can receive several):
    INSPECT   rack flagged anomalous by the regression model (ranked above everything else)
    INCREASE  rack is critical, or its trend forecast reaches the warning threshold
    REBALANCE critical/elevated rack with high utilization and a low-utilization, below-warning
              rack in the same row (fleet-wide if no topology is loaded)
    REDUCE    only for racks that pass every guardrail in `reduction_blockers`
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from .analytics import r, snapshot, temperature_status, topology_for, worst_status
from .config import AppConfig
from .forecast import max_predicted

TYPE_ORDER = {"INSPECT": 0, "INCREASE": 1, "REBALANCE": 2, "REDUCE": 3}


def guardrail_list(cfg: AppConfig) -> list[dict[str, str]]:
    th, op = cfg.thresholds, cfg.optimizer
    return [
        {"id": "G1", "rule": f"No reduction for any rack at or above the warning threshold ({th.warning_c} °C)."},
        {"id": "G2", "rule": f"No reduction unless every forecast horizon stays at least {op.reduce_headroom_c} °C "
                             f"below the warning threshold (≤ {th.warning_c - op.reduce_headroom_c} °C). "
                             "No forecast means no reduction."},
        {"id": "G3", "rule": "No reduction for a rack flagged anomalous, or when the anomaly model is unavailable."},
        {"id": "G4", "rule": "If any rack is critical, thermal safety is critical and reductions are blocked "
                             "everywhere except racks that individually pass G2."},
        {"id": "G5", "rule": "No specific CRAH fan speeds or setpoints are stated: the data contains none."},
    ]


def reduction_blockers(
    temperature_c: float,
    max_forecast_c: float | None,
    is_anomaly: bool | None,
    any_critical: bool,
    cfg: AppConfig,
) -> list[str]:
    """Return every guardrail that blocks a cooling reduction. Empty list = eligible."""
    th, op = cfg.thresholds, cfg.optimizer
    limit = th.warning_c - op.reduce_headroom_c
    reasons: list[str] = []
    if temperature_c >= th.warning_c:
        reasons.append(f"G1: temperature {temperature_c} °C is at or above warning threshold {th.warning_c} °C")
    headroom_ok = max_forecast_c is not None and max_forecast_c <= limit
    if max_forecast_c is None:
        reasons.append("G2: no forecast available, headroom cannot be verified")
    elif not headroom_ok:
        reasons.append(
            f"G2: forecast {max_forecast_c} °C leaves less than {op.reduce_headroom_c} °C headroom below {th.warning_c} °C"
        )
    if is_anomaly is None:
        reasons.append("G3: anomaly model unavailable, an anomaly cannot be ruled out")
    elif is_anomaly:
        reasons.append("G3: rack is flagged anomalous")
    if any_critical and not headroom_ok:
        reasons.append("G4: facility thermal safety is critical and this rack does not pass the headroom rule")
    return reasons


def cooling_effect_model(df: pd.DataFrame, cfg: AppConfig) -> dict[str, Any]:
    """Observed relationship temperature_c ~ 1 + cooling_power_w + power_consumption_w.

    The coefficient on cooling_power_w is used to estimate a cooling delta ONLY if it is
    negative (more cooling, lower temperature) and |t| ≥ cooling_effect_min_abs_t.
    """
    min_t = cfg.optimizer.cooling_effect_min_abs_t
    n = len(df)
    info: dict[str, Any] = {"available": False, "n_samples": n, "min_abs_t": min_t}
    p = 3
    if n < p + 2:
        info["reason"] = f"insufficient_data: {n} sample(s)"
        return info
    X = np.column_stack([np.ones(n), df["cooling_power_w"].to_numpy(float), df["power_consumption_w"].to_numpy(float)])
    y = df["temperature_c"].to_numpy(float)
    if np.linalg.matrix_rank(X) < p:
        info["reason"] = "insufficient_data: predictors are collinear or constant"
        return info
    beta, *_ = np.linalg.lstsq(X, y, rcond=None)
    resid = y - X @ beta
    s2 = float((resid**2).sum()) / (n - p)
    se = math.sqrt(s2 * float(np.linalg.inv(X.T @ X)[1, 1]))
    coef = float(beta[1])
    t_stat = coef / se if se > 0 else math.inf
    info.update(coefficient_c_per_w=r(coef, 6), t_statistic=r(t_stat, 3), _coef=coef)
    if coef >= 0:
        info["reason"] = (
            "observed_relationship_not_usable: in this data cooling power rises with temperature "
            f"(+{coef:.4f} °C per W) because both follow IT load; the effect of a cooling change "
            "on temperature cannot be derived"
        )
    elif abs(t_stat) < min_t:
        info["reason"] = f"observed_relationship_not_significant: |t| = {abs(t_stat):.2f} < {min_t}"
    else:
        info["available"] = True
    return info


def _cooling_delta(model: dict[str, Any], from_c: float, to_c: float) -> tuple[float | None, str | None]:
    """ΔP_cooling (kW) = (to_c − from_c) / coefficient_c_per_w / 1000."""
    if not model["available"]:
        return None, model["reason"]
    return r((to_c - from_c) / model["_coef"] / 1000.0, 4), None


def build_recommendations(
    df: pd.DataFrame,
    cfg: AppConfig,
    forecasts: dict[str, dict[str, Any]],
    scored_latest: dict[str, dict[str, Any]],
    cooling_model: dict[str, Any],
) -> dict[str, Any]:
    """Generate recommendations from the latest snapshot. Returns recommendations + eligibility."""
    th, op = cfg.thresholds, cfg.optimizer
    snap = snapshot(df)
    if snap.empty:
        return {"recommendations": [], "thermal_safety_status": "normal", "eligible": [], "blocked": []}
    ts = snap["timestamp"].iloc[0]
    ts_key = ts.strftime("%Y%m%dT%H%M")
    statuses = {row.rack_id: temperature_status(row.temperature_c, th) for row in snap.itertuples()}
    any_critical = "critical" in statuses.values()
    safety = worst_status(list(statuses.values()))

    recs: list[dict[str, Any]] = []
    eligible: list[str] = []
    blocked: list[dict[str, Any]] = []

    for row in snap.itertuples(index=False):
        rid, temp = row.rack_id, float(row.temperature_c)
        fc = forecasts.get(rid, {"available": False})
        max_fc = max_predicted(fc)
        an = scored_latest.get(rid, {})
        is_anom = an.get("is_anomaly")
        evidence: dict[str, Any] = {
            "timestamp": ts.isoformat(),
            "temperature_c": temp,
            "status": statuses[rid],
            "power_consumption_w": float(row.power_consumption_w),
            "airflow_m_s": float(row.airflow_m_s),
            "server_utilization_pct": float(row.server_utilization_pct),
            "cooling_power_w": float(row.cooling_power_w),
            "max_forecast_c": max_fc,
            "forecast_slope_c_per_h": fc.get("slope_c_per_h"),
            "forecast_r_squared": fc.get("r_squared"),
            "forecast_reason": fc.get("reason"),
            "expected_c": an.get("expected_c"),
            "residual_c": an.get("residual_c"),
            "anomaly_threshold_c": an.get("threshold_c"),
        }

        if is_anom:
            recs.append(_rec(
                "INSPECT", rid, ts_key, evidence,
                title=f"Inspect {rid} for an airflow problem",
                action=f"Physically inspect {rid}: check for blanking-panel gaps, blocked perforated tiles, "
                       "cable obstructions, hot-air recirculation or bypass airflow.",
                rationale=f"Measured {temp} °C is {an['residual_c']} °C above the model expectation "
                          f"{an['expected_c']} °C (threshold {an['threshold_c']} °C). Resolve this before "
                          "changing cooling for this rack.",
                delta=(None, "inspection is not a cooling change"),
            ))

        if statuses[rid] == "critical" or (max_fc is not None and max_fc >= th.warning_c):
            trigger = (
                f"temperature {temp} °C is at or above critical threshold {th.critical_c} °C"
                if statuses[rid] == "critical"
                else f"trend forecast reaches {max_fc} °C (≥ warning {th.warning_c} °C)"
            )
            note = " Inspect first: the anomaly flag suggests extra cooling alone may not fix it." if is_anom else ""
            recs.append(_rec(
                "INCREASE", rid, ts_key, evidence,
                title=f"Increase cooling capacity for {rid}",
                action=f"Increase cooling capacity delivered to {rid}.",
                rationale=f"{rid}: {trigger}.{note}",
                delta=_cooling_delta(cooling_model, max(temp, max_fc or temp), th.warning_c),
            ))

        blockers = reduction_blockers(temp, max_fc, is_anom, any_critical, cfg)
        if blockers:
            blocked.append({"rack_id": rid, "reasons": blockers})
        else:
            eligible.append(rid)
            target = th.warning_c - op.reduce_headroom_c
            recs.append(_rec(
                "REDUCE", rid, ts_key, evidence,
                title=f"Cooling for {rid} can be reduced",
                action=f"Cooling capacity delivered to {rid} may be reduced while monitoring its temperature.",
                rationale=f"{rid} is at {temp} °C and its forecast peaks at {max_fc} °C, at least "
                          f"{op.reduce_headroom_c} °C below the warning threshold; it is not anomalous.",
                delta=_cooling_delta(cooling_model, max_fc, target),  # type: ignore[arg-type]
            ))

    recs.extend(_rebalance(snap, cfg, statuses, ts_key))
    recs.sort(key=lambda x: (TYPE_ORDER[x["type"]], -x["evidence"]["temperature_c"], x["rack_id"]))
    for i, rec in enumerate(recs, start=1):
        rec["priority"] = i
    return {"recommendations": recs, "thermal_safety_status": safety, "eligible": eligible, "blocked": blocked}


def _rebalance(snap: pd.DataFrame, cfg: AppConfig, statuses: dict[str, str], ts_key: str) -> list[dict[str, Any]]:
    th, op = cfg.thresholds, cfg.optimizer
    out: list[dict[str, Any]] = []
    rows = {row.rack_id: row for row in snap.itertuples(index=False)}
    for rid, src in rows.items():
        if statuses[rid] not in ("critical", "warning") or src.server_utilization_pct < op.rebalance_high_utilization_pct:
            continue
        src_row, _ = topology_for(rid, cfg)
        candidates = [
            d for did, d in rows.items()
            if did != rid
            and d.server_utilization_pct <= op.rebalance_low_utilization_pct
            and d.temperature_c < th.warning_c
            and (src_row is None or topology_for(did, cfg)[0] == src_row)
        ]
        if not candidates:
            continue
        donor = min(candidates, key=lambda d: (d.server_utilization_pct, d.temperature_c, d.rack_id))
        shift_pct = (src.server_utilization_pct - donor.server_utilization_pct) / 2.0
        w_per_pct = src.power_consumption_w / src.server_utilization_pct
        shift_w = shift_pct * w_per_pct
        scope = f"row {src_row}" if src_row is not None else "the fleet (no topology loaded)"
        evidence = {
            "timestamp": src.timestamp.isoformat(),
            "temperature_c": float(src.temperature_c),
            "status": statuses[rid],
            "server_utilization_pct": float(src.server_utilization_pct),
            "power_consumption_w": float(src.power_consumption_w),
            "target_rack_id": donor.rack_id,
            "target_temperature_c": float(donor.temperature_c),
            "target_utilization_pct": float(donor.server_utilization_pct),
            "target_power_consumption_w": float(donor.power_consumption_w),
            "suggested_shift_utilization_pct": r(shift_pct, 2),
            "source_w_per_utilization_pct": r(w_per_pct, 3),
            "estimated_it_power_shift_w": r(shift_w, 1),
            "shift_formula": "shift_pct = (source_util − target_util) / 2; shift_w = shift_pct × source_power / source_util",
            "search_scope": scope,
        }
        rec = _rec(
            "REBALANCE", rid, ts_key, evidence,
            title=f"Move workload from {rid} to {donor.rack_id}",
            action=f"Move about {shift_pct:.1f} utilization points (≈ {shift_w:.0f} W of IT load at {rid}'s observed "
                   f"W per % ratio) from {rid} to {donor.rack_id}.",
            rationale=f"{rid} is {statuses[rid]} at {src.temperature_c} °C with {src.server_utilization_pct:.0f}% "
                      f"utilization; {donor.rack_id} in {scope} is at {donor.temperature_c} °C with "
                      f"{donor.server_utilization_pct:.0f}% utilization.",
            delta=(None, "workload move, not a cooling change"),
        )
        rec["target_rack_id"] = donor.rack_id
        rec["id"] += f"-TO-{donor.rack_id}"
        out.append(rec)
    return out


def _rec(
    rtype: str, rack_id: str, ts_key: str, evidence: dict[str, Any], *,
    title: str, action: str, rationale: str, delta: tuple[float | None, str | None],
) -> dict[str, Any]:
    return {
        "id": f"{rtype}-{rack_id}-{ts_key}",
        "type": rtype,
        "rack_id": rack_id,
        "target_rack_id": None,
        "priority": 0,
        "title": title,
        "action": action,
        "rationale": rationale,
        "evidence": dict(evidence),
        "estimated_cooling_kw_delta": delta[0],
        "estimated_cooling_kw_delta_reason": delta[1],
    }
