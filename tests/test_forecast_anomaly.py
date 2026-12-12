"""Forecast slope against an independent fit, insufficient-data handling and the anomaly model."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest


def test_forecast_slope_matches_independent_fit(client, real_df) -> None:
    for rack_id in ("RACK-05", "RACK-01"):
        rack = real_df[real_df["rack_id"] == rack_id].sort_values("timestamp")
        hours = (pd.to_datetime(rack["timestamp"]) - pd.to_datetime(rack["timestamp"]).iloc[0]).dt.total_seconds() / 3600
        slope, intercept = np.polyfit(hours, rack["temperature_c"], 1)
        body = client.get(f"/api/v1/predictions/{rack_id}").json()
        fc = body["forecast"]
        assert fc["available"] is True
        assert fc["n_points"] == 5
        assert fc["slope_c_per_h"] == pytest.approx(slope, abs=1e-4)
        assert fc["model"] == "ordinary least squares linear trend"
        # +1 interval = +1 h after the last point (x = 5 h)
        first = fc["forecasts"][0]
        assert first["horizon_hours"] == 1.0
        assert first["target_timestamp"].startswith("2026-12-11T14:00")
        assert first["predicted_c"] == pytest.approx(intercept + slope * 5, abs=1e-3)
        widths = [f["upper_c"] - f["lower_c"] for f in fc["forecasts"]]
        assert widths == sorted(widths), "prediction interval must widen with horizon"


def test_rack05_known_rising_slope_is_high_risk(client) -> None:
    fc = client.get("/api/v1/predictions/RACK-05").json()["forecast"]
    # RACK-05 observed 28.0, 26.9, 30.4, 30.2, 31.7 -> OLS slope +1.07 °C/h
    assert fc["slope_c_per_h"] == pytest.approx(1.07, abs=1e-6)
    assert fc["risk_level"] == "high"
    assert any("+1.07 °C/h" in line for line in fc["explanation"])


def test_insufficient_data_when_below_min_points(make_client, real_df) -> None:
    first_three = real_df[real_df["timestamp"] <= "2026-12-11T11:00"]
    body = make_client(first_three).get("/api/v1/predictions").json()
    for rack in body["racks"]:
        assert rack["available"] is False
        assert rack["reason"].startswith("insufficient_data")
        assert rack["forecasts"] == []
        assert rack["slope_c_per_h"] is None


def test_min_points_is_configurable(make_client) -> None:
    body = make_client(overrides={"forecast": {"min_points": 6}}).get("/api/v1/predictions").json()
    assert all(r["reason"] == "insufficient_data: 5 point(s), minimum is 6" for r in body["racks"])


def test_anomaly_model_fit_and_flags(client, real_df) -> None:
    X = np.column_stack([np.ones(len(real_df)), real_df[["power_consumption_w", "airflow_m_s", "server_utilization_pct"]]])
    y = real_df["temperature_c"].to_numpy()
    beta, *_ = np.linalg.lstsq(X, y, rcond=None)
    resid = y - X @ beta
    std = np.sqrt((resid**2).sum() / (len(y) - 4))
    model = client.get("/api/v1/predictions").json()["anomaly_model"]
    assert model["available"] is True
    assert model["n_samples"] == 50
    assert model["residual_std"] == pytest.approx(std, abs=1e-4)
    assert model["threshold_c"] == pytest.approx(2 * std, abs=1e-4)

    expected_flags = {
        (real_df.iloc[i]["timestamp"], real_df.iloc[i]["rack_id"]) for i in np.where(resid > 2 * std)[0]
    }
    heat = client.get("/api/v1/heatmap", params={"timestamp": "2026-12-11T11:00"}).json()
    flagged = {("2026-12-11T11:00", c["rack_id"]) for c in heat["cells"] if c["is_anomaly"]}
    assert flagged == {k for k in expected_flags if k[0] == "2026-12-11T11:00"}
    for c in heat["cells"]:
        assert c["residual_c"] == pytest.approx(c["temperature_c"] - c["model_expectation_c"], abs=2e-3)


def test_anomaly_model_null_with_too_few_samples(make_client, real_df) -> None:
    one_ts = real_df[real_df["timestamp"] == "2026-12-11T13:00"]
    body = make_client(one_ts).get("/api/v1/heatmap").json()
    assert body["anomaly_model"]["available"] is False
    assert body["anomaly_model"]["reason"].startswith("insufficient_data")
    assert all(c["model_expectation_c"] is None and c["anomaly_reason"] for c in body["cells"])
