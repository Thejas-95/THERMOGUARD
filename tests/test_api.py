"""Endpoint contract tests, alert behaviour, and the no-randomness / wording scans."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

GET_ENDPOINTS = [
    "/api/v1/health", "/api/v1/meta", "/api/v1/overview", "/api/v1/racks", "/api/v1/racks/RACK-01",
    "/api/v1/heatmap", "/api/v1/predictions", "/api/v1/predictions/RACK-01", "/api/v1/recommendations",
    "/api/v1/optimization/summary", "/api/v1/energy", "/api/v1/alerts", "/api/v1/alerts/unread-count",
]


@pytest.mark.parametrize("path", GET_ENDPOINTS)
def test_every_endpoint_has_envelope_and_no_forbidden_words(client, path: str) -> None:
    r = client.get(path)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["data_source"] == "ecodc_sample_server_data.csv"
    assert body["as_of"].startswith("2026-12-11T13:00")
    text = r.text.lower()
    for word in ("mock", "simulated", "live demo"):
        assert word not in text, f"{word!r} found in {path}"


def test_unknown_rack_404(client) -> None:
    assert client.get("/api/v1/racks/RACK-99").status_code == 404
    assert client.get("/api/v1/predictions/RACK-99").status_code == 404


def test_rack_filters_and_sort(client) -> None:
    body = client.get("/api/v1/racks", params={"sort": "temp", "order": "desc"}).json()
    temps = [r["temperature_c"] for r in body["racks"]]
    assert temps == sorted(temps, reverse=True) and body["racks"][0]["rack_id"] == "RACK-05"
    warn = client.get("/api/v1/racks", params={"status": "warning"}).json()
    assert warn["count"] == 7 and all(r["status"] == "warning" for r in warn["racks"])
    assert client.get("/api/v1/racks", params={"search": "rack-1"}).json()["racks"][0]["rack_id"] == "RACK-10"


def test_rack_detail_history_range(client) -> None:
    body = client.get("/api/v1/racks/RACK-03", params={"range": "6h"}).json()
    assert len(body["history"]) == 5
    body = client.get("/api/v1/racks/RACK-03", params={"range": "1h"}).json()
    assert [h["timestamp"][:16] for h in body["history"]] == ["2026-12-11T12:00", "2026-12-11T13:00"]
    assert client.get("/api/v1/racks/RACK-03", params={"range": "bogus"}).status_code == 422


def test_heatmap_timestamps(client) -> None:
    body = client.get("/api/v1/heatmap").json()
    assert len(body["available_timestamps"]) == 5 and body["layout"] == "grid"
    assert len(body["cells"]) == 10 and all(c["zone"] is None for c in body["cells"])
    assert client.get("/api/v1/heatmap", params={"timestamp": "2026-12-11T09:30"}).status_code == 404


def test_alerts_dedup_and_read_state(client, real_df) -> None:
    alerts = client.get("/api/v1/alerts", params={"limit": 1000}).json()["alerts"]
    # No two consecutive readings of a rack produce the same threshold alert.
    by_rack: dict[str, list[dict]] = {}
    for a in sorted(alerts, key=lambda a: a["timestamp"]):
        if a["type"] != "anomaly":
            by_rack.setdefault(a["rack_id"], []).append(a)
    for rack_id, items in by_rack.items():
        rack = real_df[real_df["rack_id"] == rack_id].sort_values("timestamp")
        levels = ["critical" if t >= 32 else "warning" if t >= 27 else "normal" for t in rack["temperature_c"]]
        transitions = sum(1 for i, lv in enumerate(levels) if lv != "normal" and (i == 0 or levels[i - 1] != lv))
        assert len(items) == transitions
    # RACK-03 was 29.8, 29.3 (warning) then 33.5 (critical): one warning at 09:00, not 10:00.
    r3 = [a for a in alerts if a["rack_id"] == "RACK-03" and a["type"] == "warning"]
    assert sorted(a["timestamp"][:16] for a in r3) == ["2026-12-11T09:00", "2026-12-11T13:00"]
    assert any(a["type"] == "anomaly" for a in alerts)

    before = client.get("/api/v1/alerts/unread-count").json()
    assert before["unread_count"] == before["total"] == len(alerts)
    client.post("/api/v1/alerts/read", json={"ids": [alerts[0]["id"]]})
    assert client.get("/api/v1/alerts/unread-count").json()["unread_count"] == len(alerts) - 1
    since = client.get("/api/v1/alerts", params={"since": "2026-12-11T13:00"}).json()["alerts"]
    assert since and all(a["timestamp"] >= "2026-12-11T13:00" for a in since)


def test_energy_has_no_savings_fields(client) -> None:
    text = client.get("/api/v1/energy").text.lower()
    assert "saving" not in text.replace("not a projected saving", "").replace("no savings", "")
    assert "baseline" not in text


def test_codebase_imports_no_randomness() -> None:
    """Fail if any Python file imports random, faker or uses numpy's random module."""
    forbidden = [
        re.compile(r"^\s*(import|from)\s+" + "ran" + r"dom\b", re.M),
        re.compile(r"^\s*(import|from)\s+" + "fak" + r"er\b", re.M),
        re.compile(r"\b(np|numpy)\." + "ran" + r"dom\b"),
        re.compile(r"from\s+numpy\s+import\s+.*\b" + "ran" + r"dom\b"),
        re.compile(r"\bsecrets\.|\buuid4\b"),
    ]
    offenders = []
    for path in ROOT.rglob("*.py"):
        if any(part in {".venv", "venv", "site-packages", "__pycache__"} for part in path.parts):
            continue
        src = path.read_text(encoding="utf-8")
        offenders += [f"{path.relative_to(ROOT)}: {p.pattern}" for p in forbidden if p.search(src)]
    assert not offenders, offenders


def test_no_hardware_control_code() -> None:
    """The backend must not ship protocol clients that could actuate cooling hardware."""
    pattern = re.compile(r"^\s*(import|from)\s+(pymodbus|pysnmp|BAC0|bacpypes|paho)\b", re.M)
    for path in (ROOT / "app").rglob("*.py"):
        assert not pattern.search(path.read_text(encoding="utf-8")), path


def test_rack_sparkline_history(client, real_df) -> None:
    body = client.get("/api/v1/racks", params={"spark": 3}).json()
    r1 = next(r for r in body["racks"] if r["rack_id"] == "RACK-01")
    expected = real_df[real_df["rack_id"] == "RACK-01"].sort_values("timestamp")["temperature_c"].tail(3).tolist()
    assert r1["recent_temperatures_c"] == expected
    assert client.get("/api/v1/racks").json()["racks"][0]["recent_temperatures_c"] is None
