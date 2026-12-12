"""Every reduction guardrail, plus recommendation behaviour on the real data."""

from __future__ import annotations

import pytest

from app.config import AppConfig
from app.optimizer import reduction_blockers

from .conftest import CONFIG


@pytest.fixture()
def cfg() -> AppConfig:
    return AppConfig.load(CONFIG)


def ids(reasons: list[str]) -> set[str]:
    return {r.split(":")[0] for r in reasons}


def test_g1_no_reduction_at_or_above_warning(cfg) -> None:
    assert "G1" in ids(reduction_blockers(27.0, 20.0, False, False, cfg))
    assert "G1" in ids(reduction_blockers(29.5, 20.0, False, False, cfg))
    assert "G1" not in ids(reduction_blockers(26.99, 20.0, False, False, cfg))


def test_g2_headroom_from_forecast(cfg) -> None:
    assert reduction_blockers(22.0, 24.0, False, False, cfg) == []  # exactly 3 °C below 27
    assert "G2" in ids(reduction_blockers(22.0, 24.01, False, False, cfg))
    assert "G2" in ids(reduction_blockers(22.0, None, False, False, cfg))  # no forecast -> no reduction


def test_g3_anomalous_or_unknown_blocks(cfg) -> None:
    assert "G3" in ids(reduction_blockers(22.0, 23.0, True, False, cfg))
    assert "G3" in ids(reduction_blockers(22.0, 23.0, None, False, cfg))


def test_g4_critical_facility_blocks_unless_headroom(cfg) -> None:
    assert reduction_blockers(22.0, 23.0, False, True, cfg) == []
    assert "G4" in ids(reduction_blockers(22.0, 25.0, False, True, cfg))


def test_no_reduce_for_any_real_reading_at_or_above_warning(cfg, real_df) -> None:
    for temp in real_df["temperature_c"]:
        if temp >= cfg.thresholds.warning_c:
            assert reduction_blockers(float(temp), 0.0, False, False, cfg), temp


def _recs(client) -> list[dict]:
    return client.get("/api/v1/recommendations").json()["recommendations"]


def test_real_data_reduce_only_for_racks_below_warning(client) -> None:
    summary = client.get("/api/v1/optimization/summary").json()
    racks = {r["rack_id"]: r for r in client.get("/api/v1/racks").json()["racks"]}
    for rec in _recs(client):
        if rec["type"] == "REDUCE":
            assert racks[rec["rack_id"]]["temperature_c"] < 27.0
            assert rec["evidence"]["max_forecast_c"] <= 24.0
            assert rec["rack_id"] in summary["eligible_for_reduction"]
    assert summary["eligible_for_reduction"] == ["RACK-01"]
    assert summary["disclaimer"].startswith("Recommendation-only")


def test_critical_snapshot_blocks_and_inspect_first(make_client, real_df) -> None:
    """Data up to 11:00 (real rows): RACK-03 33.5 °C and RACK-06 32.7 °C are critical."""
    client = make_client(real_df[real_df["timestamp"] <= "2026-12-11T11:00"],
                         overrides={"forecast": {"min_points": 3}, "anomaly": {"min_samples": 20}})
    body = client.get("/api/v1/recommendations").json()
    assert body["thermal_safety_status"] == "critical"
    recs = body["recommendations"]
    increase = {r["rack_id"] for r in recs if r["type"] == "INCREASE"}
    assert {"RACK-03", "RACK-06"} <= increase
    for r in recs:
        if r["type"] == "REDUCE":
            assert r["evidence"]["temperature_c"] < 27.0 and r["evidence"]["max_forecast_c"] <= 24.0
    # INSPECT outranks every cooling change.
    types = [r["type"] for r in recs]
    if "INSPECT" in types:
        assert types.index("INSPECT") == 0
        assert max(i for i, t in enumerate(types) if t == "INSPECT") < min(i for i, t in enumerate(types) if t != "INSPECT")


def test_evidence_and_no_setpoints(client) -> None:
    for rec in _recs(client):
        assert rec["evidence"]["timestamp"].startswith("2026-12-11T13:00")
        text = (rec["action"] + rec["rationale"]).lower()
        assert "fan speed" not in text and "setpoint" not in text and "crah" not in text


def test_cooling_delta_null_with_reason_on_this_data(client) -> None:
    for rec in _recs(client):
        assert rec["estimated_cooling_kw_delta"] is None
        assert rec["estimated_cooling_kw_delta_reason"]


def test_acknowledge_and_dismiss_only_change_status(client) -> None:
    rec = _recs(client)[0]
    r = client.post(f"/api/v1/recommendations/{rec['id']}/acknowledge")
    assert r.status_code == 200 and r.json()["status"] == "acknowledged"
    assert next(x for x in _recs(client) if x["id"] == rec["id"])["status"] == "acknowledged"
    client.post(f"/api/v1/recommendations/{rec['id']}/dismiss")
    assert next(x for x in _recs(client) if x["id"] == rec["id"])["status"] == "dismissed"
    assert client.post("/api/v1/recommendations/NOPE/dismiss").status_code == 404


def test_rebalance_uses_real_values(client, real_df) -> None:
    latest = real_df[real_df["timestamp"] == "2026-12-11T13:00"].set_index("rack_id")
    for rec in _recs(client):
        if rec["type"] != "REBALANCE":
            continue
        src, dst = latest.loc[rec["rack_id"]], latest.loc[rec["target_rack_id"]]
        assert src["server_utilization_pct"] >= 75 and dst["server_utilization_pct"] <= 60
        assert dst["temperature_c"] < 27
        shift = (src["server_utilization_pct"] - dst["server_utilization_pct"]) / 2
        assert rec["evidence"]["suggested_shift_utilization_pct"] == pytest.approx(shift, abs=0.01)
        assert rec["evidence"]["estimated_it_power_shift_w"] == pytest.approx(
            shift * src["power_consumption_w"] / src["server_utilization_pct"], abs=0.1
        )
