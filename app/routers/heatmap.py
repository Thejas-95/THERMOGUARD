"""GET /heatmap."""

from __future__ import annotations

import math
from typing import Optional

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query

from .. import analytics as an
from .. import services as svc
from ..data_store import DataStore
from ..ingest import parse_timestamps
from ..models import HeatmapResponse

router = APIRouter(tags=["heatmap"])


@router.get("/heatmap", response_model=HeatmapResponse, summary="Per-rack thermal snapshot at one timestamp")
def heatmap(
    timestamp: Optional[str] = Query(None, description="ISO timestamp present in the data; default = latest"),
    store: DataStore = Depends(svc.get_store),
) -> HeatmapResponse:
    df = svc.require_data(store)
    cfg = store.config
    available = sorted(df["timestamp"].unique())
    if timestamp is None:
        ts = pd.Timestamp(available[-1])
    else:
        parsed = parse_timestamps(pd.Series([timestamp])).iloc[0]
        if pd.isna(parsed):
            raise HTTPException(status_code=422, detail="timestamp is not ISO-8601")
        ts = pd.Timestamp(parsed)
        if ts not in set(pd.to_datetime(available)):
            raise HTTPException(status_code=404, detail=f"no readings at {ts.isoformat()}; see available_timestamps via GET /heatmap")

    model = svc.anomaly_model(store)
    sc = svc.scored(store)
    snap = sc[sc["timestamp"] == ts].sort_values("rack_id")
    topology_loaded = bool(cfg.topology)
    if topology_loaded:
        snap = snap.assign(
            _row=snap["rack_id"].map(lambda r: an.topology_for(r, cfg)[0] or ""),
        ).sort_values(["_row", "rack_id"])
    n = len(snap)

    cells = []
    for pos, row in enumerate(snap.itertuples(index=False)):
        reading = an.reading_dict(row, cfg.thresholds)
        topo_row, zone = an.topology_for(row.rack_id, cfg)
        cell = {
            **{k: v for k, v in reading.items() if k != "timestamp"},
            "grid_position": pos,
            "row": topo_row,
            "zone": zone,
        }
        if model["available"]:
            cell.update(
                model_expectation_c=an.r(row.expected_c),
                residual_c=an.r(row.residual_c),
                is_anomaly=bool(row.is_anomaly),
            )
        else:
            cell["anomaly_reason"] = model["reason"]
        cells.append(cell)

    return HeatmapResponse(
        **svc.envelope(store),
        timestamp=ts.to_pydatetime(),
        available_timestamps=[pd.Timestamp(t).to_pydatetime() for t in available],
        layout="topology" if topology_loaded else "grid",
        grid_columns=max(1, math.ceil(math.sqrt(n))) if n else 1,
        topology_loaded=topology_loaded,
        bands=an.band_definitions(cfg.thresholds),
        anomaly_model=svc.anomaly_model_public(store),
        cells=cells,
    )
