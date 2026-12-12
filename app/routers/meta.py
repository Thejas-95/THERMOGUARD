"""GET /meta and GET /health."""

from __future__ import annotations

from dataclasses import asdict

from fastapi import APIRouter, Depends, Request

from ..analytics import sampling_interval_hours
from ..config import COLUMN_UNITS
from ..data_store import DataStore
from ..models import HealthResponse, MetaResponse, TimelineResponse
from ..services import REPLAY_HEADER, envelope, get_store

router = APIRouter(tags=["meta"])


@router.get("/meta", response_model=MetaResponse, summary="Dataset metadata, units and validation report")
def meta(store: DataStore = Depends(get_store)) -> MetaResponse:
    df = store.df
    interval, reason = sampling_interval_hours(df) if not df.empty else (None, "insufficient_data: no rows")
    return MetaResponse(
        **envelope(store),
        row_count=len(df),
        rack_count=int(df["rack_id"].nunique()) if not df.empty else 0,
        rack_ids=sorted(df["rack_id"].unique().tolist()) if not df.empty else [],
        timestamp_count=int(df["timestamp"].nunique()) if not df.empty else 0,
        first_timestamp=None if df.empty else df["timestamp"].min().to_pydatetime(),
        latest_timestamp=None if df.empty else df["timestamp"].max().to_pydatetime(),
        sampling_interval_hours=interval,
        sampling_interval_reason=reason,
        units=COLUMN_UNITS,
        ingested_row_count=store.ingested_row_count,
        load_errors=store.load_errors,
        topology_loaded=bool(store.config.topology),
        thresholds=asdict(store.config.thresholds),
        data_version=store.version,
    )


@router.get("/health", response_model=HealthResponse, summary="Liveness and data status")
def health(store: DataStore = Depends(get_store)) -> HealthResponse:
    return HealthResponse(
        **envelope(store),
        status="ok" if not store.df.empty else "no_data",
        row_count=len(store.df),
        data_version=store.version,
    )


@router.get("/timeline", response_model=TimelineResponse, summary="Every reading time, for stepping through the data")
def timeline(request: Request) -> TimelineResponse:
    store: DataStore = request.app.state.store  # always the full data, never a replay view
    df = store.df
    stamps = [] if df.empty else [t.to_pydatetime() for t in sorted(df["timestamp"].unique())]
    return TimelineResponse(**envelope(store), timestamps=stamps, replay_header=REPLAY_HEADER)
