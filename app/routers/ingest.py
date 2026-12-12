"""POST /ingest/csv and POST /ingest/readings.

A batch with any validation error is rejected as a whole (HTTP 422) and nothing is stored.
"""

from __future__ import annotations

import pandas as pd
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import JSONResponse

from .. import services as svc
from ..data_store import DataStore
from ..ingest import read_csv_bytes
from ..models import IngestResponse, ReadingIn
from ..security import require_operator

router = APIRouter(prefix="/ingest", tags=["ingest"])


def _respond(store: DataStore, result: dict) -> IngestResponse | JSONResponse:
    body = IngestResponse(**svc.envelope(store), **result)
    if result["errors"]:
        return JSONResponse(status_code=422, content=body.model_dump(mode="json"))
    return body


@router.post("/csv", response_model=IngestResponse, summary="Append readings from an uploaded CSV file",
             responses={422: {"model": IngestResponse}})
async def ingest_csv(
    file: UploadFile = File(...),
    store: DataStore = Depends(svc.get_store),
    _operator: dict = Depends(require_operator),
):
    content = await file.read()
    try:
        raw = read_csv_bytes(content)
    except Exception as exc:  # noqa: BLE001 - malformed CSV
        raise HTTPException(status_code=400, detail=f"could not parse CSV: {exc}") from exc
    return _respond(store, store.ingest(raw, source=f"upload:{file.filename}"))


@router.post("/readings", response_model=IngestResponse, summary="Append readings from a JSON array",
             responses={422: {"model": IngestResponse}})
def ingest_readings(
    readings: list[ReadingIn],
    store: DataStore = Depends(svc.get_store),
    _operator: dict = Depends(require_operator),
):
    if not readings:
        raise HTTPException(status_code=400, detail="empty readings array")
    raw = pd.DataFrame([r.model_dump() for r in readings])
    return _respond(store, store.ingest(raw, source="api:readings"))
