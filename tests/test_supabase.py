"""Tests for Supabase PostgREST / Auth integration using an in-memory httpx mock transport."""

from __future__ import annotations

import json
from typing import Any

import httpx

from app.supabase_client import SupabaseStore, hash_operator_credentials
from app.telemetry_engine import TelemetryEngine


def _mock_supabase() -> tuple[SupabaseStore, dict[str, Any]]:
    state: dict[str, Any] = {
        "settings": {"id": 1, "warning_c": 26.5, "critical_c": 31.5, "live_enabled": True, "refresh_ms": 5000},
        "decisions": {"fan-CRAH-N1": "acknowledged"},
        "read_alerts": ["R-14-CRITICAL"],
        "snapshots": [],
        "operators": {
            "maya.okafor@thermoguard.io": {
                "email": "maya.okafor@thermoguard.io",
                "password_hash": hash_operator_credentials("maya.okafor@thermoguard.io", "Thermo@2026"),
                "name": "Maya Okafor",
                "initials": "MO",
                "role": "Facility Engineer",
                "facility": "DC-01",
            }
        },
    }

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/rest/v1/telemetry_settings":
            if request.method == "GET":
                return httpx.Response(200, json=[state["settings"]])
            body = json.loads(request.content.decode("utf-8"))
            state["settings"] = body
            return httpx.Response(204)

        if path == "/rest/v1/telemetry_rec_decisions":
            if request.method == "GET":
                return httpx.Response(200, json=[{"id": k, "decision": v} for k, v in state["decisions"].items()])
            if request.method == "POST":
                body = json.loads(request.content.decode("utf-8"))
                state["decisions"][body["id"]] = body["decision"]
                return httpx.Response(204)
            if request.method == "DELETE":
                id_param = request.url.params.get("id", "")
                if id_param.startswith("eq."):
                    state["decisions"].pop(id_param[3:], None)
                else:
                    state["decisions"].clear()
                return httpx.Response(204)

        if path == "/rest/v1/telemetry_read_alerts":
            if request.method == "GET":
                return httpx.Response(200, json=[{"id": aid} for aid in state["read_alerts"]])
            if request.method == "POST":
                rows = json.loads(request.content.decode("utf-8"))
                for r in rows:
                    if r["id"] not in state["read_alerts"]:
                        state["read_alerts"].append(r["id"])
                return httpx.Response(204)

        if path == "/rest/v1/telemetry_snapshots":
            rows = json.loads(request.content.decode("utf-8"))
            state["snapshots"].extend(rows)
            return httpx.Response(201)

        if path == "/rest/v1/operators":
            email_q = request.url.params.get("email", "")
            email = email_q[3:] if email_q.startswith("eq.") else ""
            op = state["operators"].get(email)
            return httpx.Response(200, json=[op] if op else [])

        return httpx.Response(404)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    store = SupabaseStore(
        url="https://kvzxjtjxicxpggemdfdf.supabase.co",
        service_role_key="test-service-key",
        anon_key="test-anon-key",
        client=client,
    )
    return store, state


def test_supabase_telemetry_sync_and_snapshots(tmp_path) -> None:
    store, remote = _mock_supabase()
    engine = TelemetryEngine(tmp_path / "test.db", supabase=store)

    # Pulls initial settings, decisions, and read alerts from Supabase
    st = engine.get_state(date_key="2026-12-12", today_key="2026-12-12", hour=12)
    assert st["supabaseConfigured"] is True
    assert st["thresholds"] == {"warning": 26.5, "critical": 31.5}
    assert st["refreshMs"] == 5000
    assert st["recommendationStatus"] == {"fan-CRAH-N1": "acknowledged"}
    assert st["readAlertIds"] == ["R-14-CRITICAL"]

    # Updates write through to Supabase
    engine.update_settings(refresh_ms=2000)
    assert remote["settings"]["refresh_ms"] == 2000

    engine.decide_recommendation("setpoint-North", "dismissed")
    assert remote["decisions"]["setpoint-North"] == "dismissed"

    engine.mark_alerts_read(alert_id="crah-s1-filter")
    assert "crah-s1-filter" in remote["read_alerts"]

    # First tick logs a 20-rack snapshot to Supabase
    engine.tick(date_key="2026-12-12", today_key="2026-12-12", hour=12)
    assert len(remote["snapshots"]) == 20


def test_supabase_operator_auth(make_client) -> None:
    store, _ = _mock_supabase()
    client = make_client(supabase=store)

    ok = client.post("/api/v1/auth/login", json={"email": "maya.okafor@thermoguard.io", "password": "Thermo@2026"})
    assert ok.status_code == 200
    assert ok.json()["provider"] == "supabase"
    assert ok.json()["user"]["name"] == "Maya Okafor"

    bad = client.post("/api/v1/auth/login", json={"email": "maya.okafor@thermoguard.io", "password": "wrong"})
    assert bad.status_code == 401


def test_supabase_auth_fallback_when_tables_absent(make_client) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/rest/v1/operators":
            return httpx.Response(404, json={"message": "relation does not exist"})
        if request.url.path == "/auth/v1/token":
            return httpx.Response(400, json={"error": "invalid_grant"})
        return httpx.Response(404)

    store = SupabaseStore(
        url="https://kvzxjtjxicxpggemdfdf.supabase.co",
        service_role_key="test-service-key",
        anon_key="test-anon-key",
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    client = make_client(supabase=store)
    ok = client.post("/api/v1/auth/login", json={"email": "maya.okafor@thermoguard.io", "password": "Thermo@2026"})
    assert ok.status_code == 200
    assert ok.json()["authenticated"] is True

