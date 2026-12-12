"""Cached, data-version-aware accessors that combine the analytics modules.

Each result is memoised in the DataStore until new data is ingested.
"""

from __future__ import annotations

from typing import Any

import pandas as pd
from fastapi import HTTPException, Request

from . import analytics
from .alerts import derive_alerts
from .anomaly import fit_anomaly_model, public_model_info, scored_frame
from .data_store import DataStore, ReplayView
from .forecast import all_forecasts
from .optimizer import build_recommendations, cooling_effect_model


REPLAY_HEADER = "X-Replay-At"


def get_store(request: Request) -> DataStore:
    """The data store, or a replay view when the request carries `X-Replay-At: <ISO timestamp>`.

    The view shows the data as it stood at the latest reading at or before that time, so the
    dashboard can step through the real readings. Without the header, "now" is the latest reading.
    """
    store: DataStore = request.app.state.store
    raw = request.headers.get(REPLAY_HEADER)
    if not raw:
        return store
    try:
        at = pd.Timestamp(raw)
    except (ValueError, TypeError):
        raise HTTPException(status_code=422, detail=f"{REPLAY_HEADER} must be an ISO-8601 timestamp")
    if at.tzinfo is not None:
        at = at.tz_convert("UTC").tz_localize(None)
    df = store.df
    if df.empty:
        return store
    stamps = df["timestamp"]
    if at >= stamps.max():
        return store
    earlier = stamps[stamps <= at]
    if earlier.empty:
        raise HTTPException(status_code=422, detail=f"{REPLAY_HEADER} is before the first reading ({stamps.min().isoformat()})")
    return ReplayView(store, earlier.max())  # type: ignore[return-value]


def envelope(store: DataStore) -> dict[str, Any]:
    latest = store.latest_timestamp()
    return {"as_of": None if latest is None else latest.to_pydatetime(), "data_source": store.data_source}


def require_data(store: DataStore) -> pd.DataFrame:
    df = store.df
    if df.empty:
        raise HTTPException(status_code=503, detail="no valid readings loaded")
    return df


def anomaly_model(store: DataStore) -> dict[str, Any]:
    return store.cached("anomaly_model", lambda: fit_anomaly_model(store.df, store.config))


def anomaly_model_public(store: DataStore) -> dict[str, Any]:
    return public_model_info(anomaly_model(store))


def scored(store: DataStore) -> pd.DataFrame:
    return store.cached("scored", lambda: scored_frame(store.df, anomaly_model(store)))


def scored_point(row: Any, model: dict[str, Any]) -> dict[str, Any]:
    """AnomalyPoint dict for one row of the scored frame."""
    item: dict[str, Any] = {
        "rack_id": row.rack_id,
        "timestamp": row.timestamp.to_pydatetime(),
        "measured_c": float(row.temperature_c),
    }
    if not model["available"]:
        item["reason"] = model["reason"]
        return item
    flag = bool(row.is_anomaly)
    from .anomaly import anomaly_message

    item.update(
        expected_c=analytics.r(row.expected_c),
        residual_c=analytics.r(row.residual_c),
        threshold_c=analytics.r(model["_threshold"]),
        is_anomaly=flag,
        message=anomaly_message(float(row.residual_c)) if flag else None,
    )
    return item


def scored_latest(store: DataStore) -> dict[str, dict[str, Any]]:
    """Anomaly scoring of each rack at the latest timestamp."""
    def build() -> dict[str, dict[str, Any]]:
        model = anomaly_model(store)
        snap = analytics.snapshot(scored(store))
        return {row.rack_id: scored_point(row, model) for row in snap.itertuples(index=False)}

    return store.cached("scored_latest", build)


def forecasts(store: DataStore) -> dict[str, dict[str, Any]]:
    return store.cached("forecasts", lambda: all_forecasts(store.df, store.config))


def cooling_model(store: DataStore) -> dict[str, Any]:
    return store.cached("cooling_model", lambda: cooling_effect_model(store.df, store.config))


def recommendations(store: DataStore) -> dict[str, Any]:
    """Recommendations with acknowledge/dismiss status merged in from SQLite."""
    base = store.cached(
        "recommendations",
        lambda: build_recommendations(store.df, store.config, forecasts(store), scored_latest(store), cooling_model(store)),
    )
    statuses = store.recommendation_statuses()
    recs = []
    for rec in base["recommendations"]:
        status, changed = statuses.get(rec["id"], ("open", None))
        recs.append({**rec, "status": status, "status_changed_at_utc": changed})
    return {**base, "recommendations": recs}


def alerts(store: DataStore) -> list[dict[str, Any]]:
    """All derived alerts with read/unread state merged in from SQLite."""
    base = store.cached("alerts", lambda: derive_alerts(scored(store), store.config))
    read = store.read_alert_ids()
    return [{**a, "read": a["id"] in read} for a in base]
