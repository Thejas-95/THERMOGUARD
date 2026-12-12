"""Tests for operator authentication."""

from __future__ import annotations


def test_login_success_and_failure(make_client) -> None:
    client = make_client()
    ok = client.post(
        "/api/v1/auth/login",
        json={"email": "maya.okafor@thermoguard.io", "password": "Thermo@2026"},
    )
    assert ok.status_code == 200
    body = ok.json()
    assert body["authenticated"] is True
    assert body["user"]["name"] == "Maya Okafor"
    assert body["user"]["initials"] == "MO"
    assert body["token"]

    bad = client.post(
        "/api/v1/auth/login",
        json={"email": "maya.okafor@thermoguard.io", "password": "wrong"},
    )
    assert bad.status_code == 401

