"""Ingestion validation, de-duplication, live refresh and SSE notification.

New readings are the real 13:00 rows of the CSV, held back from the initial load.
Invalid inputs are real rows with one field deliberately broken, to exercise validation.
"""

from __future__ import annotations

import asyncio
import io
import threading

import pandas as pd

LATEST = "2026-12-11T13:00"


def _split(real_df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    return real_df[real_df["timestamp"] < LATEST], real_df[real_df["timestamp"] == LATEST]


def _csv(df: pd.DataFrame) -> bytes:
    buf = io.StringIO()
    df.to_csv(buf, index=False)
    return buf.getvalue().encode()


def test_csv_ingest_appends_and_dedupes(make_client, real_df) -> None:
    initial, held_back = _split(real_df)
    client = make_client(initial)
    assert client.get("/api/v1/meta").json()["latest_timestamp"].startswith("2026-12-11T12:00")

    r = client.post("/api/v1/ingest/csv", files={"file": ("new.csv", _csv(held_back), "text/csv")})
    assert r.status_code == 200, r.text
    assert r.json()["accepted"] == 10 and r.json()["duplicates_skipped"] == 0

    meta = client.get("/api/v1/meta").json()
    assert meta["row_count"] == 50 and meta["ingested_row_count"] == 10
    assert client.get("/api/v1/overview").json()["as_of"].startswith(LATEST)

    again = client.post("/api/v1/ingest/csv", files={"file": ("new.csv", _csv(held_back), "text/csv")}).json()
    assert again["accepted"] == 0 and again["duplicates_skipped"] == 10
    assert client.get("/api/v1/meta").json()["row_count"] == 50


def test_json_ingest_and_conflict_is_not_overwritten(make_client, real_df) -> None:
    initial, held_back = _split(real_df)
    client = make_client(initial)
    rows = held_back.to_dict(orient="records")
    r = client.post("/api/v1/ingest/readings", json=rows)
    assert r.status_code == 200 and r.json()["accepted"] == 10

    changed = dict(rows[0], temperature_c=rows[0]["temperature_c"] + 1)
    body = client.post("/api/v1/ingest/readings", json=[changed]).json()
    assert body["accepted"] == 0 and len(body["conflicts"]) == 1
    rack = client.get(f"/api/v1/racks/{rows[0]['rack_id']}").json()
    assert rack["latest"]["temperature_c"] == rows[0]["temperature_c"]


def test_validation_rejects_whole_batch(make_client, real_df) -> None:
    initial, held_back = _split(real_df)
    client = make_client(initial)
    bad = held_back.copy().astype(object)
    bad.iloc[0, bad.columns.get_loc("temperature_c")] = "abc"
    bad.iloc[1, bad.columns.get_loc("server_utilization_pct")] = 150
    bad.iloc[2, bad.columns.get_loc("timestamp")] = "not-a-time"
    r = client.post("/api/v1/ingest/csv", files={"file": ("bad.csv", _csv(bad), "text/csv")})
    assert r.status_code == 422
    errs = r.json()["errors"]
    assert {(e["row"], e["column"]) for e in errs} == {
        (0, "temperature_c"), (1, "server_utilization_pct"), (2, "timestamp")
    }
    assert r.json()["accepted"] == 0
    assert client.get("/api/v1/meta").json()["row_count"] == 40


def test_missing_column_and_in_file_duplicates(make_client, real_df) -> None:
    initial, held_back = _split(real_df)
    client = make_client(initial)
    r = client.post("/api/v1/ingest/csv", files={"file": ("x.csv", _csv(held_back.drop(columns=["airflow_m_s"])), "text/csv")})
    assert r.status_code == 422 and "airflow_m_s" in r.json()["errors"][0]["message"]
    dup = pd.concat([held_back.iloc[[0]], held_back.iloc[[0]]])
    r = client.post("/api/v1/ingest/csv", files={"file": ("d.csv", _csv(dup), "text/csv")})
    assert r.status_code == 422 and all("duplicate" in e["message"] for e in r.json()["errors"])


def test_startup_reports_bad_rows_without_imputing(make_client, real_df) -> None:
    rows = real_df.copy().astype(object)
    rows.iloc[5, rows.columns.get_loc("cooling_power_w")] = ""
    meta = make_client(rows).get("/api/v1/meta").json()
    assert meta["row_count"] == 49
    assert meta["load_errors"][0]["row"] == 5 and meta["load_errors"][0]["column"] == "cooling_power_w"


def test_ingested_rows_persist_across_restart(make_client, real_df, tmp_path) -> None:
    initial, held_back = _split(real_df)
    client = make_client(initial)
    client.post("/api/v1/ingest/readings", json=held_back.to_dict(orient="records"))
    store = client.app.state.store
    from app.data_store import DataStore

    reloaded = DataStore(store.settings, store.config)
    reloaded.load()
    assert len(reloaded.df) == 50 and reloaded.ingested_row_count == 10


def test_sse_event_only_on_ingest(make_client, real_df) -> None:
    initial, held_back = _split(real_df)
    store = make_client(initial).app.state.store
    raw = held_back.astype(str)

    async def scenario() -> list[dict]:
        queue = store.subscribe()
        try:
            await asyncio.wait_for(queue.get(), timeout=0.5)
            raise AssertionError("no event expected before ingest")
        except asyncio.TimeoutError:
            pass
        threading.Thread(target=store.ingest, args=(raw, "test")).start()
        event = await asyncio.wait_for(queue.get(), timeout=5)
        threading.Thread(target=store.ingest, args=(raw, "test-dup")).start()  # duplicates -> no event
        try:
            extra = await asyncio.wait_for(queue.get(), timeout=0.5)
            return [event, extra]
        except asyncio.TimeoutError:
            return [event]

    events = asyncio.run(scenario())
    assert len(events) == 1
    assert events[0]["event"] == "data_ingested" and events[0]["accepted"] == 10
    assert events[0]["as_of"].startswith(LATEST)
