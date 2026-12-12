"""GET /predictions and GET /predictions/{rack_id}."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from .. import analytics as an
from .. import services as svc
from ..data_store import DataStore
from ..models import PredictionsResponse, RackPredictionResponse

router = APIRouter(tags=["predictions"])

NOTE = (
    "Forecasts are per-rack ordinary least squares linear trends on the observed temperatures. "
    "With only a few points per rack they are indicative extrapolations, not a trained model; "
    "check n_points, r_squared and the prediction interval before acting."
)


@router.get("/predictions", response_model=PredictionsResponse, summary="Trend forecasts and anomalies for all racks")
def predictions(store: DataStore = Depends(svc.get_store)) -> PredictionsResponse:
    df = svc.require_data(store)
    cfg = store.config
    fleet = an.fleet_averages(df)
    interval, _ = an.sampling_interval_hours(df)
    latest = svc.scored_latest(store)
    return PredictionsResponse(
        **svc.envelope(store),
        model=cfg.forecast.model,
        note=NOTE,
        sampling_interval_hours=interval,
        horizons_intervals=cfg.forecast.horizons_intervals,
        confidence_level=cfg.forecast.confidence_level,
        min_points=cfg.forecast.min_points,
        fleet_avg_utilization_pct=an.r(fleet["utilization_pct"]),
        fleet_avg_airflow_m_s=an.r(fleet["airflow_m_s"]),
        racks=list(svc.forecasts(store).values()),
        anomaly_model=svc.anomaly_model_public(store),
        anomalies_at_latest=[p for p in latest.values() if p.get("is_anomaly")],
    )


@router.get("/predictions/{rack_id}", response_model=RackPredictionResponse, summary="Forecast and anomaly history for one rack")
def rack_prediction(rack_id: str, store: DataStore = Depends(svc.get_store)) -> RackPredictionResponse:
    df = svc.require_data(store)
    fcs = svc.forecasts(store)
    if rack_id not in fcs:
        raise HTTPException(status_code=404, detail=f"unknown rack_id: {rack_id}")
    model = svc.anomaly_model(store)
    sc = svc.scored(store)
    rows = sc[sc["rack_id"] == rack_id].sort_values("timestamp")
    interval, _ = an.sampling_interval_hours(df)
    return RackPredictionResponse(
        **svc.envelope(store),
        model=store.config.forecast.model,
        sampling_interval_hours=interval,
        forecast=fcs[rack_id],
        anomaly_model=svc.anomaly_model_public(store),
        anomaly_history=[svc.scored_point(r, model) for r in rows.itertuples(index=False)],
    )
