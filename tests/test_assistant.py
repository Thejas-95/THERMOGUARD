"""Gemini key pool failover and the data-grounded assistant endpoint.

HTTP calls go to an in-process stub transport that answers per API key, so no network is used.
A controllable clock makes cooldown behaviour deterministic.
"""

from __future__ import annotations

import json

import httpx
import pytest

from app.llm import AssistantUnavailable, GeminiKeyPool, load_keys_from_env

OK_BODY = {"candidates": [{"content": {"parts": [{"text": "RACK-05 is the hottest at 31.7 °C."}]}}]}
RATE_LIMITED = {"error": {"code": 429, "status": "RESOURCE_EXHAUSTED", "message": "Quota exceeded for GenerateRequestsPerMinute",
                          "details": [{"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "30s"}]}}
DAILY = {"error": {"code": 429, "status": "RESOURCE_EXHAUSTED", "message": "Quota exceeded for metric GenerateRequestsPerDayPerProjectPerModel"}}
INVALID = {"error": {"code": 400, "status": "INVALID_ARGUMENT", "message": "API key not valid", "details": [{"reason": "API_KEY_INVALID"}]}}


class Clock:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t


class Stub:
    """Per-key scripted responses; records which keys were called and the last request body."""

    def __init__(self, behaviour: dict[str, list[tuple[int, dict]]]) -> None:
        self.behaviour = behaviour
        self.calls: list[str] = []
        self.last_body: dict | None = None

    def __call__(self, request: httpx.Request) -> httpx.Response:
        key = request.headers["x-goog-api-key"]
        self.calls.append(key)
        self.last_body = json.loads(request.content)
        script = self.behaviour[key]
        status, body = script.pop(0) if len(script) > 1 else script[0]
        return httpx.Response(status, json=body)


def pool(stub: Stub, keys: list[str], clock: Clock | None = None) -> GeminiKeyPool:
    return GeminiKeyPool(keys=keys, transport=httpx.MockTransport(stub), clock=clock or Clock())


def test_rate_limited_key_fails_over_to_next() -> None:
    stub = Stub({"k1": [(429, RATE_LIMITED)], "k2": [(200, OK_BODY)]})
    p = pool(stub, ["k1", "k2"])
    out = p.generate("sys", "q")
    assert out["key_slot"] == 2 and stub.calls == ["k1", "k2"]
    st = {s["slot"]: s for s in p.status()}
    assert st[1]["available"] is False and st[1]["cooldown_remaining_s"] == 30.0
    assert st[2]["active"] is True
    # Sticky: the next request starts with the working key, not the exhausted one.
    p.generate("sys", "q2")
    assert stub.calls[-1] == "k2" and stub.calls.count("k1") == 1


def test_walks_through_five_keys_and_recovers_after_cooldown() -> None:
    clock = Clock()
    stub = Stub({**{f"k{i}": [(429, RATE_LIMITED)] for i in range(1, 5)}, "k5": [(200, OK_BODY)]})
    p = pool(stub, [f"k{i}" for i in range(1, 6)], clock)
    assert p.generate("s", "q")["key_slot"] == 5
    assert stub.calls == ["k1", "k2", "k3", "k4", "k5"]
    # k5 now also hits its limit; every key is cooling down.
    stub.behaviour["k5"] = [(429, RATE_LIMITED)]
    with pytest.raises(AssistantUnavailable) as exc:
        p.generate("s", "q")
    assert exc.value.reason.startswith("all_keys_unavailable") and exc.value.retry_after_s == pytest.approx(30.0)
    # After the cooldown, keys are usable again.
    clock.t += 31
    stub.behaviour["k1"] = [(200, OK_BODY)]
    assert p.generate("s", "q")["key_slot"] == 1


def test_daily_quota_gets_long_cooldown_and_invalid_key_is_skipped() -> None:
    stub = Stub({"k1": [(429, DAILY)], "k2": [(400, INVALID)], "k3": [(200, OK_BODY)]})
    p = pool(stub, ["k1", "k2", "k3"])
    assert p.generate("s", "q")["key_slot"] == 3
    st = {s["slot"]: s for s in p.status()}
    assert st[1]["last_error"] == "daily quota exhausted" and st[1]["cooldown_remaining_s"] == 3600.0
    assert st[2]["last_error"].startswith("key rejected")


def test_malformed_request_does_not_burn_other_keys() -> None:
    stub = Stub({"k1": [(400, {"error": {"code": 400, "message": "Invalid JSON payload"}})], "k2": [(200, OK_BODY)]})
    p = pool(stub, ["k1", "k2"])
    with pytest.raises(AssistantUnavailable, match="gemini_bad_request"):
        p.generate("s", "q")
    assert stub.calls == ["k1"] and all(s["available"] for s in p.status())


def test_server_error_fails_over() -> None:
    stub = Stub({"k1": [(503, {"error": {"code": 503, "status": "UNAVAILABLE"}})], "k2": [(200, OK_BODY)]})
    assert pool(stub, ["k1", "k2"]).generate("s", "q")["key_slot"] == 2


def test_keys_loaded_from_env(monkeypatch) -> None:
    for k in list(__import__("os").environ):
        if k.startswith("GEMINI_API_KEY"):
            monkeypatch.delenv(k)
    monkeypatch.setenv("GEMINI_API_KEYS", "aaa, bbb ,")
    monkeypatch.setenv("GEMINI_API_KEY_2", "ddd")
    monkeypatch.setenv("GEMINI_API_KEY_1", "ccc")
    monkeypatch.setenv("GEMINI_API_KEY_3", "aaa")  # duplicate is dropped
    assert load_keys_from_env() == ["aaa", "bbb", "ccc", "ddd"]


def test_status_masks_keys(make_client) -> None:
    stub = Stub({"secret-key-number-one-WXYZ": [(200, OK_BODY)]})
    client = make_client(gemini=pool(stub, ["secret-key-number-one-WXYZ"]))
    body = client.get("/api/v1/assistant/status").json()
    assert body["configured"] is True and body["keys_total"] == 1
    assert body["keys"][0]["key"] == "…WXYZ"
    assert "secret-key" not in json.dumps(body)


def test_ask_not_configured_returns_503(client) -> None:
    r = client.post("/api/v1/assistant/ask", json={"question": "Which rack is hottest?"})
    assert r.status_code == 503 and "assistant_not_configured" in r.json()["detail"]


def test_ask_is_grounded_in_real_data(make_client) -> None:
    stub = Stub({"k1": [(429, RATE_LIMITED)], "k2": [(200, OK_BODY)]})
    client = make_client(gemini=pool(stub, ["k1", "k2"]))
    r = client.post("/api/v1/assistant/ask", json={"question": "Which rack is hottest?", "rack_id": "RACK-05"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["answer"].startswith("RACK-05") and body["key_slot"] == 2 and body["failover_attempts"] == 2
    assert body["as_of"].startswith("2026-12-11T13:00") and "AI-generated" in body["label"]
    prompt = stub.last_body["contents"][0]["parts"][0]["text"]
    snapshot = json.loads(prompt.split("DATA SNAPSHOT (JSON):\n", 1)[1].split("\n\nQUESTION:", 1)[0])
    assert snapshot["as_of"] == "2026-12-11T13:00:00"
    rack5 = next(r for r in snapshot["racks_now"] if r["rack_id"] == "RACK-05")
    assert rack5["temperature_c"] == 31.7 and rack5["power_consumption_w"] == 490.5
    assert len(snapshot["focus_rack_history"]) == 5
    assert "Answer ONLY from the JSON data snapshot" in stub.last_body["systemInstruction"]["parts"][0]["text"]


def test_ask_unknown_rack_404(make_client) -> None:
    client = make_client(gemini=pool(Stub({"k1": [(200, OK_BODY)]}), ["k1"]))
    assert client.post("/api/v1/assistant/ask", json={"question": "hi there", "rack_id": "RACK-99"}).status_code == 404
