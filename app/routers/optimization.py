"""Cooling recommendations, acknowledge/dismiss, and the optimization summary.

Acknowledge and dismiss only write a status row to SQLite. Nothing is actuated.
"""

from __future__ import annotations

from collections import Counter
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException

from .. import analytics as an
from .. import services as svc
from ..anomaly import public_model_info
from ..config import DISCLAIMER
from ..data_store import DataStore
from ..models import OptimizationSummary, RecommendationsResponse, RecommendationStatusResponse
from ..optimizer import guardrail_list
from ..security import require_operator

router = APIRouter(tags=["optimization"])


@router.get("/recommendations", response_model=RecommendationsResponse, summary="Rule-based cooling recommendations")
def list_recommendations(
    type: Optional[Literal["INSPECT", "INCREASE", "REBALANCE", "REDUCE"]] = None,
    status: Optional[Literal["open", "acknowledged", "dismissed"]] = None,
    store: DataStore = Depends(svc.get_store),
) -> RecommendationsResponse:
    svc.require_data(store)
    data = svc.recommendations(store)
    recs = [r for r in data["recommendations"] if (type is None or r["type"] == type) and (status is None or r["status"] == status)]
    return RecommendationsResponse(
        **svc.envelope(store),
        thermal_safety_status=data["thermal_safety_status"],
        disclaimer=DISCLAIMER,
        count=len(recs),
        recommendations=recs,
    )


def _set_status(rec_id: str, status: str, store: DataStore) -> RecommendationStatusResponse:
    svc.require_data(store)
    ids = {r["id"] for r in svc.recommendations(store)["recommendations"]}
    if rec_id not in ids:
        raise HTTPException(status_code=404, detail=f"no current recommendation with id {rec_id}")
    store.set_recommendation_status(rec_id, status)
    return RecommendationStatusResponse(**svc.envelope(store), id=rec_id, status=status, disclaimer=DISCLAIMER)


@router.post("/recommendations/{rec_id}/acknowledge", response_model=RecommendationStatusResponse,
             summary="Mark a recommendation acknowledged (status change only)")
def acknowledge(
    rec_id: str,
    store: DataStore = Depends(svc.get_store),
    _operator: dict = Depends(require_operator),
) -> RecommendationStatusResponse:
    return _set_status(rec_id, "acknowledged", store)


@router.post("/recommendations/{rec_id}/dismiss", response_model=RecommendationStatusResponse,
             summary="Mark a recommendation dismissed (status change only)")
def dismiss(
    rec_id: str,
    store: DataStore = Depends(svc.get_store),
    _operator: dict = Depends(require_operator),
) -> RecommendationStatusResponse:
    return _set_status(rec_id, "dismissed", store)


@router.get("/optimization/summary", response_model=OptimizationSummary, summary="Cooling state, guardrails and reduction eligibility")
def summary(store: DataStore = Depends(svc.get_store)) -> OptimizationSummary:
    df = svc.require_data(store)
    snap = an.snapshot(df)
    data = svc.recommendations(store)
    counts = Counter(r["type"] for r in data["recommendations"])
    return OptimizationSummary(
        **svc.envelope(store),
        current_cooling_kw=an.r(snap["cooling_power_w"].sum() / 1000.0, 4),
        current_it_kw=an.r(snap["power_consumption_w"].sum() / 1000.0, 4),
        thermal_safety_status=data["thermal_safety_status"],
        guardrails=guardrail_list(store.config),
        eligible_for_reduction=data["eligible"],
        blocked_from_reduction=data["blocked"],
        recommendation_counts={t: counts.get(t, 0) for t in ("INSPECT", "INCREASE", "REBALANCE", "REDUCE")},
        cooling_effect_model=public_model_info(svc.cooling_model(store)),
        disclaimer=DISCLAIMER,
    )
