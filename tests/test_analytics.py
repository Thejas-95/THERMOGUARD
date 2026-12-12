"""Banding at exact thresholds and aggregations against manual pandas results."""

from __future__ import annotations

import pandas as pd
import pytest

from app.analytics import temperature_band, temperature_status
from app.config import Thresholds

TH = Thresholds(cool_below_c=20.0, warning_c=27.0, critical_c=32.0, active_power_w=500.0)


@pytest.mark.parametrize(
    "temp,band,status",
    [
        (19.99, "cool", "normal"),
        (20.0, "normal", "normal"),
        (26.99, "normal", "normal"),
        (27.0, "elevated", "warning"),
        (31.99, "elevated", "warning"),
        (32.0, "critical", "critical"),
        (33.5, "critical", "critical"),
    ],
)
def test_band_boundaries(temp: float, band: str, status: str) -> None:
    assert temperature_band(temp, TH) == band
    assert temperature_status(temp, TH) == status


def test_sums_at_0900_match_known_values(client) -> None:
    df = client.app.state.store.df
    at9 = df[df["timestamp"] == pd.Timestamp("2026-12-11T09:00")]
    assert at9["power_consumption_w"].sum() == pytest.approx(4831.2)
    assert at9["cooling_power_w"].sum() == pytest.approx(1086.8)


def test_energy_per_timestamp_matches_pandas(client, real_df) -> None:
    body = client.get("/api/v1/energy", params={"range": "all"}).json()
    manual = real_df.groupby("timestamp")[["power_consumption_w", "cooling_power_w"]].sum()
    point = next(p for p in body["per_timestamp"] if p["timestamp"].startswith("2026-12-11T09:00"))
    assert point["it_power_kw"] == pytest.approx(4.8312)
    assert point["cooling_power_kw"] == pytest.approx(1.0868)
    assert point["partial_pue"] == pytest.approx((4831.2 + 1086.8) / 4831.2, abs=1e-4)
    # Trapezoidal total over the real hourly samples.
    it = manual["power_consumption_w"].to_numpy()
    expected_kwh = sum((it[i] + it[i + 1]) / 2 for i in range(len(it) - 1)) / 1000
    assert body["totals"]["it_energy_kwh"] == pytest.approx(expected_kwh, abs=1e-4)
    assert body["integration_method"] == "trapezoidal"
    assert body["sampling_interval_hours"] == 1.0


def test_overview_matches_pandas_at_latest(client, real_df) -> None:
    body = client.get("/api/v1/overview").json()
    latest = real_df[real_df["timestamp"] == real_df["timestamp"].max()]
    it_w, cool_w = latest["power_consumption_w"].sum(), latest["cooling_power_w"].sum()
    assert body["as_of"].startswith("2026-12-11T13:00")
    assert body["data_source"] == "ecodc_sample_server_data.csv"
    assert body["it_power_kw"] == pytest.approx(it_w / 1000, abs=1e-4)
    assert body["cooling_power_kw"] == pytest.approx(cool_w / 1000, abs=1e-4)
    assert body["partial_pue"]["value"] == pytest.approx((it_w + cool_w) / it_w, abs=1e-4)
    assert body["temperature"]["average_c"] == pytest.approx(latest["temperature_c"].mean(), abs=1e-3)
    assert body["active_racks"] == int((latest["power_consumption_w"] > 500).sum())
    n_warn = int(((latest["temperature_c"] >= 27) & (latest["temperature_c"] < 32)).sum())
    assert body["alert_counts"] == {"critical": int((latest["temperature_c"] >= 32).sum()), "warning": n_warn}
    assert body["system_status"] == "warning"
    assert len(body["time_series"]) == 5


def test_range_is_measured_from_latest_data_timestamp(client) -> None:
    body = client.get("/api/v1/overview", params={"range": "1h"}).json()
    stamps = [p["timestamp"][:16] for p in body["time_series"]]
    assert stamps == ["2026-12-11T12:00", "2026-12-11T13:00"]


def test_meta(client) -> None:
    body = client.get("/api/v1/meta").json()
    assert body["row_count"] == 50
    assert body["rack_count"] == 10
    assert body["sampling_interval_hours"] == 1.0
    assert body["units"]["airflow_m_s"].startswith("m/s")
    assert body["load_errors"] == []
    assert body["topology_loaded"] is False
