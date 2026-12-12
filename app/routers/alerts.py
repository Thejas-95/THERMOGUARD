"""GET /alerts, GET /alerts/unread-count, POST /alerts/read."""

from __future__ import annotations

from typing import Optional

import pandas as pd
from fastapi import APIRouter, Body, Depends, HTTPException, Query

from .. import services as svc
from ..data_store import DataStore
from ..ingest import parse_timestamps
from ..models import AlertsResponse, MarkReadResponse, UnreadCountResponse
from ..security import require_operator

router = APIRouter(tags=["alerts"])


@router.get("/alerts", response_model=AlertsResponse, summary="Alerts derived from real readings, newest first")
def list_alerts(
    limit: int = Query(50, ge=1, le=1000),
    since: Optional[str] = Query(None, description="ISO timestamp; only alerts from readings at or after it"),
    unread_only: bool = False,
    store: DataStore = Depends(svc.get_store),
) -> AlertsResponse:
    svc.require_data(store)
    items = svc.alerts(store)
    if since is not None:
        ts = parse_timestamps(pd.Series([since])).iloc[0]
        if pd.isna(ts):
            raise HTTPException(status_code=422, detail="since is not ISO-8601")
        items = [a for a in items if pd.Timestamp(a["timestamp"]) >= ts]
    if unread_only:
        items = [a for a in items if not a["read"]]
    unread = sum(1 for a in svc.alerts(store) if not a["read"])
    return AlertsResponse(**svc.envelope(store), count=len(items[:limit]), unread_count=unread, alerts=items[:limit])


@router.get("/alerts/unread-count", response_model=UnreadCountResponse, summary="Number of unread alerts")
def unread_count(store: DataStore = Depends(svc.get_store)) -> UnreadCountResponse:
    items = svc.alerts(store) if not store.df.empty else []
    return UnreadCountResponse(**svc.envelope(store), unread_count=sum(1 for a in items if not a["read"]), total=len(items))


@router.post("/alerts/read", response_model=MarkReadResponse, summary="Mark alerts read (all when ids is omitted)")
def mark_read(
    ids: Optional[list[str]] = Body(None, embed=True),
    store: DataStore = Depends(svc.get_store),
    _operator: dict = Depends(require_operator),
) -> MarkReadResponse:
    known = {a["id"] for a in svc.alerts(store)} if not store.df.empty else set()
    targets = list(known) if ids is None else [i for i in ids if i in known]
    unknown = [] if ids is None else [i for i in ids if i not in known]
    if unknown:
        raise HTTPException(status_code=404, detail={"unknown_alert_ids": unknown})
    marked = store.mark_alerts_read(targets)
    return MarkReadResponse(**svc.envelope(store), marked=marked)
