"""Tests for operator authentication and bearer-token enforcement."""

from __future__ import annotations

import pytest

from tests.conftest import TEST_OPERATOR_EMAIL, TEST_OPERATOR_PASSWORD


def test_login_success_and_failure(make_client) -> None:
    client = make_client(authenticated=False)
    ok = client.post(
        "/api/v1/auth/login",
        json={"email": TEST_OPERATOR_EMAIL, "password": TEST_OPERATOR_PASSWORD},
    )
    assert ok.status_code == 200
    body = ok.json()
    assert body["authenticated"] is True
    assert body["user"]["name"] == "Test Operator"
    assert body["user"]["initials"] == "TO"
    assert body["token"].startswith("tg1.")

    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {body['token']}"})
    assert me.status_code == 200
    assert me.json()["user"]["email"] == TEST_OPERATOR_EMAIL

    bad = client.post(
        "/api/v1/auth/login",
        json={"email": TEST_OPERATOR_EMAIL, "password": "wrong"},
    )
    assert bad.status_code == 401


def test_login_unconfigured_returns_503(make_client) -> None:
    client = make_client(authenticated=False, local_operators={})
    res = client.post("/api/v1/auth/login", json={"email": "nobody@example.com", "password": "pw"})
    assert res.status_code == 503


@pytest.mark.parametrize(
    ("method", "path", "kwargs"),
    [
        ("GET", "/api/v1/auth/me", {}),
        ("POST", "/api/v1/settings", {"json": {"refresh_ms": 5000}}),
        ("POST", "/api/v1/alerts/read", {"json": {}}),
        ("POST", "/api/v1/recommendations/ANY/acknowledge", {}),
        ("POST", "/api/v1/recommendations/ANY/dismiss", {}),
        ("POST", "/api/v1/ingest/readings", {"json": []}),
        ("POST", "/api/v1/ingest/csv", {"files": {"file": ("x.csv", b"a,b\n1,2\n", "text/csv")}}),
        ("GET", "/api/v1/assistant/status", {}),
        ("POST", "/api/v1/assistant/ask", {"json": {"question": "status?"}}),
    ],
)
def test_protected_endpoints_require_bearer_token(make_client, method, path, kwargs) -> None:
    anon = make_client(authenticated=False)
    assert anon.request(method, path, **kwargs).status_code == 401
    assert anon.request(method, path, headers={"Authorization": "Bearer forged.token.value"}, **kwargs).status_code == 401
