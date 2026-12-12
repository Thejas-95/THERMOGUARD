"""GET /airflow-loop: the rack's air loop built from the readings."""

from __future__ import annotations

from dataclasses import asdict
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from .. import analytics as an
from .. import services as svc
from ..airflow import LOOP_ORDER, facility_stages, rack_stages
from ..config import DISCLAIMER
from ..data_store import DataStore
from ..models import AirflowLoopResponse

router = APIRouter(tags=["airflow"])


@router.get("/airflow-loop", response_model=AirflowLoopResponse,
            summary="Cooling unit → server inlet → fan exhaust → cooling unit, per rack and for the facility")
def airflow_loop(
    rack_id: Optional[str] = Query(None, description="Rack to show; defaults to the hottest rack at the latest reading"),
    store: DataStore = Depends(svc.get_store),
) -> AirflowLoopResponse:
    df = svc.require_data(store)
    cfg = store.config
    latest_ts = df["timestamp"].max()
    latest = an.with_bands(an.latest_per_rack(df), cfg.thresholds)
    if rack_id is None:
        rack_id = str(latest.sort_values(["temperature_c", "rack_id"], ascending=[False, True]).iloc[0]["rack_id"])
    match = latest[latest["rack_id"] == rack_id]
    if match.empty:
        raise HTTPException(status_code=404, detail=f"unknown rack_id {rack_id!r}")
    row = next(match.itertuples(index=False))
    return AirflowLoopResponse(
        **svc.envelope(store),
        rack_ids=sorted(latest["rack_id"].tolist()),
        rack={
            "rack_id": rack_id,
            "timestamp": row.timestamp.to_pydatetime(),
            "status": row.status,
            "reporting_at_latest": row.timestamp == latest_ts,
            "stages": rack_stages(row, cfg),
        },
        facility=facility_stages(an.snapshot(df)),
        constants=asdict(cfg.airflow),
        loop=LOOP_ORDER,
        disclaimer=DISCLAIMER,
    )
