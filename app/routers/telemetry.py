"""Live DC-01 telemetry endpoints matching the reference web application."""

from __future__ import annotations

import re
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from ..telemetry_engine import TelemetryEngine

router = APIRouter(prefix="/telemetry", tags=["telemetry"])

DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def get_telemetry(request: Request) -> TelemetryEngine:
    return request.app.state.telemetry


def _validate_date(value: Optional[str]) -> Optional[str]:
    if value is None or value == "":
        return None
    if not DATE_PATTERN.match(value):
        raise HTTPException(status_code=422, detail="date must be YYYY-MM-DD")
    return value


class TickRequest(BaseModel):
    date: Optional[str] = None
    today: Optional[str] = None
    hour: Optional[int] = Field(None, ge=0, le=23)


class SettingsUpdateRequest(BaseModel):
    warning: Optional[float] = Field(None, ge=20.0, le=35.0)
    critical: Optional[float] = Field(None, ge=22.0, le=40.0)
    liveEnabled: Optional[bool] = None
    refreshMs: Optional[Literal[2000, 5000, 10000]] = None
    date: Optional[str] = None
    today: Optional[str] = None
    hour: Optional[int] = Field(None, ge=0, le=23)


class RecommendationDecisionRequest(BaseModel):
    id: str = Field(min_length=1)
    decision: Literal["pending", "acknowledged", "dismissed"]


class AlertsReadRequest(BaseModel):
    id: Optional[str] = None
    ids: Optional[list[str]] = None
    all: bool = False


@router.get("/state", summary="Get full DC-01 telemetry state for a date")
def get_state(
    date: Optional[str] = Query(None, description="Selected date YYYY-MM-DD"),
    today: Optional[str] = Query(None, description="Client local today date YYYY-MM-DD"),
    hour: Optional[int] = Query(None, ge=0, le=23, description="Client local hour (0-23)"),
    engine: TelemetryEngine = Depends(get_telemetry),
):
    return engine.get_state(
        date_key=_validate_date(date),
        hour=hour,
        today_key=_validate_date(today),
    )


@router.post("/tick", summary="Advance live telemetry by one reading tick")
def tick_telemetry(
    body: TickRequest | None = None,
    engine: TelemetryEngine = Depends(get_telemetry),
):
    req = body or TickRequest()
    return engine.tick(
        date_key=_validate_date(req.date),
        hour=req.hour,
        today_key=_validate_date(req.today),
    )


@router.post("/settings", summary="Update thermal thresholds, live mode, or refresh interval (2s, 5s, 10s)")
def update_settings(
    body: SettingsUpdateRequest,
    engine: TelemetryEngine = Depends(get_telemetry),
):
    try:
        return engine.update_settings(
            warning=body.warning,
            critical=body.critical,
            live_enabled=body.liveEnabled,
            refresh_ms=body.refreshMs,
            date_key=_validate_date(body.date),
            hour=body.hour,
            today_key=_validate_date(body.today),
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/recommendations/decide", summary="Record an operator decision on a recommendation")
def decide_recommendation(
    body: RecommendationDecisionRequest,
    engine: TelemetryEngine = Depends(get_telemetry),
):
    decisions = engine.decide_recommendation(body.id, body.decision)
    return {"recommendationStatus": decisions}


@router.post("/recommendations/reset", summary="Reset all recommendation decisions")
def reset_recommendations(engine: TelemetryEngine = Depends(get_telemetry)):
    decisions = engine.reset_recommendations()
    return {"recommendationStatus": decisions}


@router.post("/alerts/read", summary="Mark one, several, or all alerts as read")
def mark_alerts_read(
    body: AlertsReadRequest,
    engine: TelemetryEngine = Depends(get_telemetry),
):
    read_ids = engine.mark_alerts_read(alert_id=body.id, mark_all=body.all, alert_ids=body.ids)
    return {"readAlertIds": read_ids}

