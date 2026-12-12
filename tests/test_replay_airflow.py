"""Replay of real readings (X-Replay-At), timeline, UI settings, the airflow loop and CSV reloads."""

from __future__ import annotations

import time

import pandas as pd
import pytest

H = "X-Replay-At"


def test_timeline_lists_every_reading(client, real_df) -> None:
    body = client.get("/api/v1/timeline").json()
    expected = sorted(pd.to_datetime(real_df["timestamp"]).unique())
    assert [pd.Timestamp(t) for t in body["timestamps"]] == list(expected)
    assert body["replay_header"] == H
    # The timeline always describes the full data, even when a replay header is sent.
    assert client.get("/api/v1/timeline", headers={H: "2026-12-11T09:00"}).json()["timestamps"] == body["timestamps"]


@pytest.mark.parametrize("path", ["/api/v1/overview", "/api/v1/racks", "/api/v1/heatmap", "/api/v1/predictions",
                                  "/api/v1/alerts", "/api/v1/energy", "/api/v1/meta", "/api/v1/airflow-loop"])
def test_replay_header_moves_now_back(client, path) -> None:
    body = client.get(path, headers={H: "2026-12-11T11:00"}).json()
    assert body["as_of"].startswith("2026-12-11T11:00")


def test_replay_only_sees_readings_up_to_that_time(client, real_df) -> None:
    at = "2026-12-11T10:00"
    racks = client.get("/api/v1/racks", headers={H: at}).json()["racks"]
    truth = real_df[real_df["timestamp"] == at].set_index("rack_id")["temperature_c"]
    assert {r["rack_id"]: r["temperature_c"] for r in racks} == truth.to_dict()
    meta = client.get("/api/v1/meta", headers={H: at}).json()
    assert meta["row_count"] == int((pd.to_datetime(real_df["timestamp"]) <= pd.Timestamp(at)).sum())


def test_replay_snaps_to_the_reading_at_or_before(client) -> None:
    assert client.get("/api/v1/health", headers={H: "2026-12-11T10:59"}).json()["as_of"].startswith("2026-12-11T10:00")
    # At or after the latest reading the full data is used.
    assert client.get("/api/v1/health", headers={H: "2030-01-01T00:00"}).json()["as_of"].startswith("2026-12-11T13:00")


def test_replay_header_errors(client) -> None:
    assert client.get("/api/v1/health", headers={H: "not-a-time"}).status_code == 422
    assert client.get("/api/v1/health", headers={H: "2000-01-01T00:00"}).status_code == 422


def test_forecast_is_null_with_reason_early_in_replay(client) -> None:
    # Only 2 readings exist at 10:00; the trend needs min_points=4, so nothing is extrapolated.
    body = client.get("/api/v1/predictions", headers={H: "2026-12-11T10:00"}).json()
    for rack in body["racks"]:
        assert rack["available"] is False and rack["forecasts"] == []
        assert rack["reason"].startswith("insufficient_data")


def test_settings_default_and_validation(client) -> None:
    got = client.get("/api/v1/settings").json()
    assert got["refresh_ms"] == 2000 and got["live_enabled"] is True and got["stored_in"] == "sqlite"
    assert client.post("/api/v1/settings", json={"refresh_ms": 5000}).json()["refresh_ms"] == 5000
    assert client.get("/api/v1/settings").json()["refresh_ms"] == 5000
    assert client.post("/api/v1/settings", json={"refresh_ms": 3000}).status_code == 422
    assert client.post("/api/v1/settings", json={"live_enabled": False}).json()["live_enabled"] is False


def _stages(body):
    return {s["key"]: s for s in body["rack"]["stages"]}


def test_airflow_loop_from_real_readings(make_client, real_df) -> None:
    client_no_area = make_client(overrides={"airflow": {"rack_inlet_area_m2": None}})
    body = client_no_area.get("/api/v1/airflow-loop", params={"rack_id": "RACK-01"}).json()
    row = real_df[(real_df["timestamp"] == "2026-12-11T13:00") & (real_df["rack_id"] == "RACK-01")].iloc[0]
    st = _stages(body)
    assert st["inlet_air_c"]["value"] == row["temperature_c"] and st["inlet_air_c"]["provenance"] == "measured"
    assert st["heat_added_w"]["value"] == row["power_consumption_w"]
    assert st["airflow_m_s"]["value"] == row["airflow_m_s"]
    assert st["cooling_power_w"]["value"] == row["cooling_power_w"]
    assert st["heat_per_cooling_w"]["value"] == pytest.approx(row["power_consumption_w"] / row["cooling_power_w"], abs=1e-3)
    # No supply column in the CSV: cooled air is calculated from the inlet, and says so.
    assert st["supply_air_c"]["provenance"] == "calculated" and st["supply_air_c"]["value"] == row["temperature_c"]
    assert st["supply_air_c"]["assumption"]
    # No rack area configured: exhaust stays null with a reason, never guessed.
    assert st["exhaust_air_c"]["value"] is None and "rack_inlet_area_m2" in st["exhaust_air_c"]["reason"]
    assert body["loop"] == ["supply_air_c", "inlet_air_c", "heat_added_w", "exhaust_air_c", "cooling_power_w"]


def test_airflow_default_rack_is_hottest_and_unknown_404(client) -> None:
    assert client.get("/api/v1/airflow-loop").json()["rack"]["rack_id"] == "RACK-05"
    assert client.get("/api/v1/airflow-loop", params={"rack_id": "RACK-99"}).status_code == 404


def test_airflow_exhaust_when_area_configured(make_client, real_df) -> None:
    client = make_client(overrides={"airflow": {"rack_inlet_area_m2": 0.5}})
    st = _stages(client.get("/api/v1/airflow-loop", params={"rack_id": "RACK-01"}).json())
    row = real_df[(real_df["timestamp"] == "2026-12-11T13:00") & (real_df["rack_id"] == "RACK-01")].iloc[0]
    rise = row["power_consumption_w"] / (1.2 * row["airflow_m_s"] * 0.5 * 1006.0)
    assert st["temperature_rise_c"]["value"] == pytest.approx(rise, abs=1e-3)
    assert st["exhaust_air_c"]["value"] == pytest.approx(row["temperature_c"] + rise, abs=1e-3)


def test_measured_supply_column_is_used_and_blanks_stay_unmeasured(make_client, real_df) -> None:
    rows = real_df.copy()
    rows["supply_air_temp_c"] = ""
    mask = (rows["timestamp"] == "2026-12-11T13:00") & (rows["rack_id"] == "RACK-01")
    rows.loc[mask, "supply_air_temp_c"] = "18.5"
    client = make_client(rows=rows)
    st1 = _stages(client.get("/api/v1/airflow-loop", params={"rack_id": "RACK-01"}).json())
    assert st1["supply_air_c"] == {**st1["supply_air_c"], "value": 18.5, "provenance": "measured"}
    st2 = _stages(client.get("/api/v1/airflow-loop", params={"rack_id": "RACK-02"}).json())
    assert st2["supply_air_c"]["provenance"] == "calculated"


def test_invalid_supply_value_is_reported(make_client, real_df) -> None:
    rows = real_df.copy()
    rows["supply_air_temp_c"] = ""
    rows.loc[0, "supply_air_temp_c"] = "cold"
    meta = make_client(rows=rows).get("/api/v1/meta").json()
    assert any(e["column"] == "supply_air_temp_c" for e in meta["load_errors"])


def test_csv_edit_is_picked_up_without_restart(make_client, real_df, tmp_path) -> None:
    rows = real_df[real_df["timestamp"] != "2026-12-11T13:00"]
    client = make_client(rows=rows)
    assert client.get("/api/v1/health").json()["as_of"].startswith("2026-12-11T12:00")
    store = client.app.state.store
    time.sleep(0.01)
    real_df.to_csv(store.settings.data_file, index=False)  # the real 13:00 rows are added back
    assert store.reload_if_changed() is True
    assert client.get("/api/v1/health").json()["as_of"].startswith("2026-12-11T13:00")
    assert store.reload_if_changed() is False
