"""Tests for the live DC-01 telemetry backend matching the reference application."""

from __future__ import annotations


def test_telemetry_state_defaults(make_client) -> None:
    client = make_client()
    r = client.get("/api/v1/telemetry/state", params={"date": "2026-12-12", "today": "2026-12-12", "hour": 11})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["facility"] == "DC-01"
    assert body["hall"] == "Hall 1"
    assert body["refreshMs"] == 2000
    assert body["liveEnabled"] is True
    assert body["isToday"] is True
    assert body["isLive"] is True
    assert body["thresholds"] == {"warning": 27.0, "critical": 32.0}
    assert len(body["racks"]) == 20
    assert body["racks"][0]["id"] == "R-01"
    assert body["racks"][-1]["id"] == "R-20"
    assert len(body["racks"][0]["history"]) == 24
    assert len(body["zoneSafety"]) == 2
    assert len(body["energy"]["hourly"]) == 24
    assert len(body["energy"]["daily"]) == 30
    assert len(body["facilityHistory"]) == 24
    assert len(body["alerts"]) >= 3
    assert len(body["recommendations"]) >= 1


def test_telemetry_tick_updates_temperatures(make_client) -> None:
    client = make_client()
    first = client.get("/api/v1/telemetry/state", params={"date": "2026-12-12", "today": "2026-12-12", "hour": 11}).json()
    tick1 = client.post("/api/v1/telemetry/tick", json={"date": "2026-12-12", "today": "2026-12-12", "hour": 11}).json()
    assert tick1["tickCount"] == 1
    assert tick1["lastUpdated"] >= first["lastUpdated"]
    # At least one rack reading changes across ticks
    diffs = [
        (a["temp"] != b["temp"] or a["power"] != b["power"] or a["airflow"] != b["airflow"])
        for a, b in zip(first["racks"], tick1["racks"])
    ]
    assert any(diffs)


def test_telemetry_settings_refresh_and_thresholds(make_client) -> None:
    client = make_client()
    for ms in (2000, 5000, 10000):
        res = client.post("/api/v1/telemetry/settings", json={"refreshMs": ms})
        assert res.status_code == 200
        assert res.json()["refreshMs"] == ms

    invalid = client.post("/api/v1/telemetry/settings", json={"refreshMs": 4000})
    assert invalid.status_code == 422

    # Update thresholds and pause live monitoring
    updated = client.post(
        "/api/v1/telemetry/settings",
        json={"warning": 25.0, "critical": 29.0, "liveEnabled": False, "date": "2026-12-12", "today": "2026-12-12"},
    ).json()
    assert updated["thresholds"] == {"warning": 25.0, "critical": 29.0}
    assert updated["liveEnabled"] is False
    assert updated["isLive"] is False

    # Tick should not advance when liveEnabled is False
    before_count = updated["tickCount"]
    paused_tick = client.post("/api/v1/telemetry/tick", json={"date": "2026-12-12", "today": "2026-12-12"}).json()
    assert paused_tick["tickCount"] == before_count


def test_telemetry_historical_date_pauses_live(make_client) -> None:
    client = make_client()
    hist = client.get("/api/v1/telemetry/state", params={"date": "2026-12-10", "today": "2026-12-12", "hour": 11}).json()
    assert hist["isToday"] is False
    assert hist["isLive"] is False
    tick = client.post("/api/v1/telemetry/tick", json={"date": "2026-12-10", "today": "2026-12-12", "hour": 11}).json()
    assert tick["tickCount"] == 0


def test_telemetry_recommendations_and_alerts(make_client) -> None:
    client = make_client()
    state = client.get("/api/v1/telemetry/state", params={"date": "2026-12-12", "today": "2026-12-12"}).json()
    actionable = next(r for r in state["recommendations"] if r["kind"] != "hold")
    dec = client.post("/api/v1/telemetry/recommendations/decide", json={"id": actionable["id"], "decision": "acknowledged"})
    assert dec.status_code == 200
    assert dec.json()["recommendationStatus"][actionable["id"]] == "acknowledged"

    reset = client.post("/api/v1/telemetry/recommendations/reset")
    assert reset.status_code == 200
    assert reset.json()["recommendationStatus"] == {}

    alert_id = state["alerts"][0]["id"]
    read_one = client.post("/api/v1/telemetry/alerts/read", json={"id": alert_id})
    assert read_one.status_code == 200
    assert alert_id in read_one.json()["readAlertIds"]

    read_all = client.post("/api/v1/telemetry/alerts/read", json={"all": True})
    assert read_all.status_code == 200
    assert len(read_all.json()["readAlertIds"]) >= len(state["alerts"])

