"""GET/POST /settings: dashboard refresh rate and auto-advance (UI preferences, not data).

Stored in Supabase when it is configured, otherwise in the local SQLite database.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from .. import services as svc
from ..data_store import DataStore
from ..models import UiSettingsResponse, UiSettingsUpdate
from ..security import require_operator

router = APIRouter(tags=["settings"])

ALLOWED_REFRESH_MS = [2000, 5000, 10000]
DEFAULTS = {"refresh_ms": 2000, "live_enabled": False}


def _supabase(request: Request):
    sb = getattr(request.app.state, "supabase", None)
    return sb if sb is not None and sb.configured else None


def _read(request: Request, store: DataStore) -> dict:
    sb = _supabase(request)
    if sb is not None:
        remote = sb.get_settings()
        if remote:
            refresh = remote["refreshMs"] if remote["refreshMs"] in ALLOWED_REFRESH_MS else DEFAULTS["refresh_ms"]
            return {"refresh_ms": refresh, "live_enabled": remote["liveEnabled"], "stored_in": "supabase"}
    refresh = store.get_ui_setting("refresh_ms")
    live = store.get_ui_setting("live_enabled")
    return {
        "refresh_ms": int(refresh) if refresh and int(refresh) in ALLOWED_REFRESH_MS else DEFAULTS["refresh_ms"],
        "live_enabled": DEFAULTS["live_enabled"] if live is None else live == "1",
        "stored_in": "sqlite",
    }


@router.get("/settings", response_model=UiSettingsResponse, summary="Dashboard refresh rate (2s, 5s or 10s; default 2s)")
def get_settings(request: Request, store: DataStore = Depends(svc.get_store)) -> UiSettingsResponse:
    return UiSettingsResponse(**_read(request, store), allowed_refresh_ms=ALLOWED_REFRESH_MS)


@router.post("/settings", response_model=UiSettingsResponse, summary="Change the refresh rate or pause auto-advance")
def update_settings(
    body: UiSettingsUpdate,
    request: Request,
    store: DataStore = Depends(svc.get_store),
    _operator: dict = Depends(require_operator),
) -> UiSettingsResponse:
    current = _read(request, store)
    refresh = body.refresh_ms if body.refresh_ms is not None else current["refresh_ms"]
    live = body.live_enabled if body.live_enabled is not None else current["live_enabled"]
    store.set_ui_setting("refresh_ms", str(refresh))
    store.set_ui_setting("live_enabled", "1" if live else "0")
    sb = _supabase(request)
    if sb is not None:
        th = store.config.thresholds
        sb.upsert_settings(warning_c=th.warning_c, critical_c=th.critical_c, live_enabled=live, refresh_ms=refresh)
    return UiSettingsResponse(**_read(request, store), allowed_refresh_ms=ALLOWED_REFRESH_MS)
