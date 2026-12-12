"""GET /racks and GET /racks/{rack_id}."""

from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from .. import analytics as an
from .. import services as svc
from ..data_store import DataStore
from ..models import RackDetailResponse, RackListResponse
from .overview import RANGE_QUERY

router = APIRouter(tags=["racks"])

SORT_COLUMNS = {
    "id": "rack_id",
    "temp": "temperature_c",
    "power": "power_consumption_w",
    "airflow": "airflow_m_s",
    "utilization": "server_utilization_pct",
    "cooling_power": "cooling_power_w",
    "status": "_status_rank",
}
STATUS_RANK = {"normal": 0, "warning": 1, "critical": 2}


@router.get("/racks", response_model=RackListResponse, summary="Each rack's latest reading, searchable and sortable")
def list_racks(
    search: Optional[str] = Query(None, description="Case-insensitive substring of rack_id"),
    status: Optional[Literal["normal", "warning", "critical"]] = None,
    sort: Literal["id", "temp", "power", "airflow", "utilization", "cooling_power", "status"] = "id",
    order: Literal["asc", "desc"] = "asc",
    spark: int = Query(0, ge=0, le=96, description="Include each rack's last N measured temperatures for sparklines"),
    store: DataStore = Depends(svc.get_store),
) -> RackListResponse:
    df = svc.require_data(store)
    cfg = store.config
    latest_ts = df["timestamp"].max()
    rows = an.with_bands(an.latest_per_rack(df), cfg.thresholds)
    if search:
        rows = rows[rows["rack_id"].str.contains(search, case=False, regex=False)]
    if status:
        rows = rows[rows["status"] == status]
    rows = rows.assign(_status_rank=rows["status"].map(STATUS_RANK))
    rows = rows.sort_values([SORT_COLUMNS[sort], "rack_id"], ascending=[order == "asc", True])

    recent: dict[str, list[float]] = {}
    if spark:
        for rid, g in df.sort_values("timestamp").groupby("rack_id"):
            recent[rid] = [float(t) for t in g["temperature_c"].tail(spark)]
    racks = []
    for row in rows.itertuples(index=False):
        topo_row, zone = an.topology_for(row.rack_id, cfg)
        racks.append({
            **an.reading_dict(row, cfg.thresholds),
            "row": topo_row,
            "zone": zone,
            "active": float(row.power_consumption_w) > cfg.thresholds.active_power_w,
            "reporting_at_latest": row.timestamp == latest_ts,
            "recent_temperatures_c": recent.get(row.rack_id) if spark else None,
        })
    return RackListResponse(**svc.envelope(store), count=len(racks), racks=racks)


@router.get("/racks/{rack_id}", response_model=RackDetailResponse, summary="Latest values, history, anomaly and forecast for one rack")
def rack_detail(rack_id: str, range: str = RANGE_QUERY, store: DataStore = Depends(svc.get_store)) -> RackDetailResponse:
    df = svc.require_data(store)
    cfg = store.config
    rack_all = df[df["rack_id"] == rack_id]
    if rack_all.empty:
        raise HTTPException(status_code=404, detail=f"unknown rack_id: {rack_id}")
    win, start = an.window(df, range)
    rack_win = win[win["rack_id"] == rack_id].sort_values("timestamp")
    latest = rack_all.sort_values("timestamp").iloc[-1]
    model = svc.anomaly_model(store)
    sc = svc.scored(store)
    latest_scored = sc[(sc["rack_id"] == rack_id) & (sc["timestamp"] == latest["timestamp"])]
    topo_row, zone = an.topology_for(rack_id, cfg)
    return RackDetailResponse(
        **svc.envelope(store),
        rack_id=rack_id,
        row=topo_row,
        zone=zone,
        range=range,
        window_start=None if start is None else start.to_pydatetime(),
        latest=an.reading_dict(latest, cfg.thresholds),
        history=[an.reading_dict(r, cfg.thresholds) for r in rack_win.itertuples(index=False)],
        anomaly=svc.scored_point(next(latest_scored.itertuples(index=False)), model) if len(latest_scored) else None,
        forecast=svc.forecasts(store)[rack_id],
    )
