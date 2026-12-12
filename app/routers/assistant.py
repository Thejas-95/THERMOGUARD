"""POST /assistant/ask and GET /assistant/status: Gemini answers grounded only in the real data.

The model receives a JSON snapshot built from the same computations the dashboard uses, and is
instructed to answer only from it. Its reply is returned as narrative text, clearly labelled as
AI-generated; it never feeds back into any number the API serves.
"""

from __future__ import annotations

import json
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from .. import analytics as an
from .. import services as svc
from ..config import DISCLAIMER
from ..data_store import DataStore
from ..llm import AssistantUnavailable, GeminiKeyPool, RequestLimiter
from ..models import Envelope
from ..security import require_operator

router = APIRouter(prefix="/assistant", tags=["assistant"])

SYSTEM_PROMPT = """You are THERMOGUARD's data-centre thermal analyst.
Rules:
1. Answer ONLY from the JSON data snapshot provided. Never invent readings, racks, sensors, costs, savings, CRAH/CRAC units, fan speeds, setpoints, supply/return temperatures or facility loads that are not in it.
2. Quote exact values with units (°C, W, kW, m/s, %) and the timestamp they come from. Airflow is air velocity in m/s.
3. If the snapshot cannot answer the question, say so plainly and name what data would be needed.
4. "Now" means the snapshot's as_of timestamp, not today's date.
5. Partial PUE is (IT + cooling) / IT and is not a full PUE.
6. Forecasts are ordinary least squares linear trends on a few points; mention r_squared and the prediction interval when relevant. Never call them trained or deep-learning models.
7. THERMOGUARD is recommendation-only and controls no hardware. Never claim an action was or will be executed.
8. Be concise: short paragraphs or bullet points, at most about 200 words."""


class AskRequest(BaseModel):
    question: str = Field(min_length=2, max_length=1000)
    rack_id: Optional[str] = Field(None, description="Optional rack to focus on")


class KeySlotStatus(BaseModel):
    slot: int
    key: str
    available: bool
    cooldown_remaining_s: float
    requests: int
    failures: int
    last_error: Optional[str]
    active: bool


class AssistantStatus(Envelope):
    configured: bool
    model: str
    keys_total: int
    keys_available: int
    keys: list[KeySlotStatus]


class AskResponse(Envelope):
    answer: str
    model: str
    key_slot: int
    failover_attempts: int = Field(description="Keys tried before one succeeded (1 = first key worked).")
    grounded_on: list[str]
    label: str = "AI-generated narrative (Google Gemini) based only on the data snapshot listed in grounded_on. Verify figures against the dashboard."
    disclaimer: str = DISCLAIMER


def get_pool(request: Request) -> GeminiKeyPool:
    return request.app.state.gemini


def build_context(store: DataStore, rack_id: str | None) -> tuple[dict[str, Any], list[str]]:
    """Compact JSON snapshot of real data, computed by the same functions the dashboard uses."""
    df = svc.require_data(store)
    cfg = store.config
    th = cfg.thresholds
    snap = an.with_bands(an.snapshot(df), th)
    it_w, cool_w = float(snap["power_consumption_w"].sum()), float(snap["cooling_power_w"].sum())
    interval, _ = an.sampling_interval_hours(df)
    fcs = svc.forecasts(store)
    recs = svc.recommendations(store)
    model = svc.anomaly_model_public(store)
    latest_scored = svc.scored_latest(store)
    ctx: dict[str, Any] = {
        "as_of": snap["timestamp"].iloc[0].isoformat(),
        "data_source": store.data_source,
        "dataset": {
            "rows": len(df), "racks": int(df["rack_id"].nunique()), "timestamps": int(df["timestamp"].nunique()),
            "first": df["timestamp"].min().isoformat(), "sampling_interval_hours": interval,
            "units": {"temperature_c": "°C inlet", "power_consumption_w": "W IT", "airflow_m_s": "m/s air velocity",
                      "server_utilization_pct": "%", "cooling_power_w": "W"},
        },
        "thresholds_c": {"cool_below": th.cool_below_c, "warning": th.warning_c, "critical": th.critical_c},
        "fleet_now": {
            "it_power_kw": an.r(it_w / 1000, 4), "cooling_power_kw": an.r(cool_w / 1000, 4),
            "partial_pue": an.r(an.partial_pue(it_w, cool_w), 4),
            "avg_temperature_c": an.r(snap["temperature_c"].mean()),
            "status_counts": snap["status"].value_counts().to_dict(),
            "thermal_safety_status": recs["thermal_safety_status"],
        },
        "racks_now": [
            {k: v for k, v in an.reading_dict(r, th).items() if k != "timestamp"}
            | {"residual_c": latest_scored.get(r.rack_id, {}).get("residual_c"),
               "is_anomaly": latest_scored.get(r.rack_id, {}).get("is_anomaly")}
            for r in snap.itertuples(index=False)
        ],
        "forecasts": [
            {"rack_id": f["rack_id"], "available": f["available"], "reason": f.get("reason"),
             "slope_c_per_h": f.get("slope_c_per_h"), "r_squared": f.get("r_squared"), "n_points": f["n_points"],
             "risk_level": f.get("risk_level"),
             "horizons": [{"hours": h["horizon_hours"], "predicted_c": h["predicted_c"], "lower_c": h.get("lower_c"), "upper_c": h.get("upper_c")} for h in f["forecasts"]]}
            for f in fcs.values()
        ],
        "anomaly_model": {k: model.get(k) for k in ("available", "reason", "n_samples", "r_squared", "residual_std", "threshold_c")},
        "recommendations": [
            {"type": r["type"], "rack_id": r["rack_id"], "target_rack_id": r["target_rack_id"], "title": r["title"],
             "rationale": r["rationale"], "status": r["status"]}
            for r in recs["recommendations"]
        ],
        "recent_alerts": [
            {"timestamp": a["timestamp"].isoformat(), "rack_id": a["rack_id"], "type": a["type"], "message": a["message"]}
            for a in svc.alerts(store)[:15]
        ],
    }
    grounded = ["dataset", "fleet_now", "racks_now", "forecasts", "anomaly_model", "recommendations", "recent_alerts"]
    if rack_id:
        rack = df[df["rack_id"] == rack_id].sort_values("timestamp")
        if rack.empty:
            raise HTTPException(status_code=404, detail=f"unknown rack_id: {rack_id}")
        ctx["focus_rack_history"] = [
            {k: (v.isoformat() if k == "timestamp" else v) for k, v in an.reading_dict(r, th).items()}
            for r in rack.itertuples(index=False)
        ]
        grounded.append(f"focus_rack_history:{rack_id}")
    return ctx, grounded


@router.get("/status", response_model=AssistantStatus, summary="Gemini key pool status (keys are masked)")
def status(
    store: DataStore = Depends(svc.get_store),
    pool: GeminiKeyPool = Depends(get_pool),
    _operator: dict = Depends(require_operator),
) -> AssistantStatus:
    keys = pool.status()
    return AssistantStatus(
        **svc.envelope(store), configured=pool.configured, model=pool.model,
        keys_total=len(keys), keys_available=sum(1 for k in keys if k["available"]), keys=keys,
    )


@router.post("/ask", response_model=AskResponse, summary="Ask a question answered from the real data by Gemini")
def ask(
    body: AskRequest,
    request: Request,
    store: DataStore = Depends(svc.get_store),
    pool: GeminiKeyPool = Depends(get_pool),
    _operator: dict = Depends(require_operator),
) -> AskResponse:
    if not pool.configured:
        raise HTTPException(status_code=503, detail="assistant_not_configured: set GEMINI_API_KEYS on the server")
    limiter: RequestLimiter = request.app.state.assistant_limiter
    if not limiter.allow():
        raise HTTPException(status_code=429, detail="assistant_busy: too many questions this minute, try again shortly")
    context, grounded = build_context(store, body.rack_id)
    prompt = f"DATA SNAPSHOT (JSON):\n{json.dumps(context, default=str, ensure_ascii=False)}\n\nQUESTION:\n{body.question}"
    try:
        result = pool.generate(SYSTEM_PROMPT, prompt)
    except AssistantUnavailable as exc:
        headers = {"Retry-After": str(int(exc.retry_after_s) + 1)} if exc.retry_after_s else None
        raise HTTPException(status_code=503, detail=exc.reason, headers=headers) from exc
    return AskResponse(
        **svc.envelope(store),
        answer=result["text"],
        model=result["model"],
        key_slot=result["key_slot"],
        failover_attempts=len(result["attempts"]),
        grounded_on=grounded,
    )
