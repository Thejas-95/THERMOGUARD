"""GET /overview."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from .. import analytics as an
from .. import services as svc
from ..config import DISCLAIMER
from ..data_store import DataStore
from ..models import OverviewResponse

router = APIRouter(tags=["overview"])

RANGE_QUERY = Query("24h", pattern=r"^(all|\d+[hd])$", description="1h, 6h, 24h, 7d or all; measured back from the latest data timestamp")


@router.get("/overview", response_model=OverviewResponse, summary="Fleet KPIs at the latest timestamp plus time series")
def overview(range: str = RANGE_QUERY, store: DataStore = Depends(svc.get_store)) -> OverviewResponse:
    df = svc.require_data(store)
    cfg, th = store.config, store.config.thresholds
    snap = an.with_bands(an.snapshot(df), th)
    win, start = an.window(df, range)

    it_w = float(snap["power_consumption_w"].sum())
    cool_w = float(snap["cooling_power_w"].sum())
    pue = an.partial_pue(it_w, cool_w)
    hot = snap.loc[snap["temperature_c"].idxmax()]
    cold = snap.loc[snap["temperature_c"].idxmin()]
    status_counts = snap["status"].value_counts().to_dict()
    recs = svc.recommendations(store)

    return OverviewResponse(
        **svc.envelope(store),
        range=range,
        window_start=None if start is None else start.to_pydatetime(),
        system_status=an.worst_status(snap["status"].tolist()),
        total_racks=int(df["rack_id"].nunique()),
        racks_reporting_at_latest=int(len(snap)),
        active_racks=int((snap["power_consumption_w"] > th.active_power_w).sum()),
        active_power_threshold_w=th.active_power_w,
        temperature={
            "average_c": an.r(snap["temperature_c"].mean()),
            "min_c": float(cold["temperature_c"]),
            "min_rack_id": str(cold["rack_id"]),
            "max_c": float(hot["temperature_c"]),
            "max_rack_id": str(hot["rack_id"]),
        },
        alert_counts={"critical": int(status_counts.get("critical", 0)), "warning": int(status_counts.get("warning", 0))},
        it_power_kw=an.r(it_w / 1000.0, 4),
        cooling_power_kw=an.r(cool_w / 1000.0, 4),
        cooling_pct_of_it=an.r(100.0 * cool_w / it_w, 2) if it_w > 0 else None,
        partial_pue={"value": an.r(pue, 4), "reason": None if pue is not None else "IT power is zero"},
        time_series=an.overview_time_series(win, th),
        rack_status_summary={s: int(status_counts.get(s, 0)) for s in ("normal", "warning", "critical")},
        recent_alerts=svc.alerts(store)[: cfg.alerts_recent_n],
        top_recommendations=recs["recommendations"][: cfg.optimizer.top_n_overview],
        disclaimer=DISCLAIMER,
    )
