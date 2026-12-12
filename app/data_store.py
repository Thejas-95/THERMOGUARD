"""In-memory telemetry store backed by the CSV file plus SQLite for ingested rows and UI state.

The DataFrame is replaced (never mutated in place) on every successful ingest, so readers
holding a reference always see a consistent snapshot. `version` increments on every change
and is used to invalidate cached analytics and to notify SSE subscribers.
"""

from __future__ import annotations

import asyncio
import logging
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable, TypeVar

import numpy as np
import pandas as pd

from .config import NUMERIC_COLUMNS, OPTIONAL_NUMERIC_COLUMNS, REQUIRED_COLUMNS, AppConfig, Settings
from .ingest import read_csv_bytes, validate_frame

if TYPE_CHECKING:
    from .supabase_client import SupabaseStore

logger = logging.getLogger(__name__)
T = TypeVar("T")
_REMOTE_CACHE_TTL_S = 10.0

_SCHEMA = """
CREATE TABLE IF NOT EXISTS readings (
    timestamp TEXT NOT NULL,
    rack_id TEXT NOT NULL,
    temperature_c REAL NOT NULL,
    power_consumption_w REAL NOT NULL,
    airflow_m_s REAL NOT NULL,
    server_utilization_pct REAL NOT NULL,
    cooling_power_w REAL NOT NULL,
    source TEXT NOT NULL,
    ingested_at_utc TEXT NOT NULL,
    PRIMARY KEY (timestamp, rack_id)
);
CREATE TABLE IF NOT EXISTS recommendation_status (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    changed_at_utc TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS alert_read (
    id TEXT PRIMARY KEY,
    read_at_utc TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ingested_files (
    key TEXT PRIMARY KEY,
    ingested_at_utc TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ui_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    changed_at_utc TEXT NOT NULL
);
"""


def _utcnow() -> str:
    return datetime.now(timezone.utc).isoformat()


class DataStore:
    """Holds the telemetry DataFrame and the SQLite connection."""

    def __init__(self, settings: Settings, config: AppConfig, supabase: SupabaseStore | None = None) -> None:
        self.settings = settings
        self.config = config
        self.supabase = supabase
        self._lock = threading.RLock()
        self._df: pd.DataFrame = pd.DataFrame(columns=REQUIRED_COLUMNS)
        self._version = 0
        self._cache: dict[str, Any] = {}
        self._cache_version = -1
        self._remote_decisions: tuple[float, dict[str, str]] | None = None
        self._remote_read_alerts: tuple[float, set[str]] | None = None
        self._subscribers: list[tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = []
        self.load_errors: list[dict[str, Any]] = []
        self.ingested_row_count = 0
        self._file_signature: tuple[int, int] | None = None
        settings.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(settings.db_path), check_same_thread=False)
        self._db.executescript(_SCHEMA)
        self._db.commit()

    # ------------------------------------------------------------------ loading
    def load(self) -> None:
        """Load the CSV file, then rows previously ingested and persisted in SQLite."""
        path: Path = self.settings.data_file
        if not path.exists():
            raise FileNotFoundError(f"data file not found: {path}")
        stat = path.stat()
        signature = (stat.st_mtime_ns, stat.st_size)
        raw = read_csv_bytes(path.read_bytes())
        valid, errors = validate_frame(raw, self.config.ranges)
        if errors:
            logger.warning("%d validation issue(s) in %s; affected rows were excluded", len(errors), path.name)
        self.load_errors = errors

        persisted = pd.read_sql_query(
            f"SELECT {', '.join(REQUIRED_COLUMNS)} FROM readings", self._db, dtype={"timestamp": str}
        )
        extra = pd.DataFrame(columns=REQUIRED_COLUMNS)
        if not persisted.empty:
            p_valid, p_errors = validate_frame(persisted, self.config.ranges)
            if p_errors:
                logger.warning("%d persisted row(s) failed validation and were excluded", len(p_errors))
            base_keys = set(zip(valid["timestamp"], valid["rack_id"]))
            mask = [k not in base_keys for k in zip(p_valid["timestamp"], p_valid["rack_id"])]
            extra = p_valid.loc[mask]
        with self._lock:
            self._df = self._sorted(pd.concat([valid, extra], ignore_index=True) if len(extra) else valid)
            self.ingested_row_count = len(extra)
            self._file_signature = signature
            self._version += 1
        logger.info(
            "Loaded %d rows from %s and %d persisted ingested rows (%d racks)",
            len(valid), path.name, len(extra), self._df["rack_id"].nunique(),
        )

    def reload_if_changed(self) -> bool:
        """Re-read DATA_FILE if it changed on disk. Returns True when the data was reloaded."""
        path: Path = self.settings.data_file
        if not path.exists():
            return False
        stat = path.stat()
        if (stat.st_mtime_ns, stat.st_size) == self._file_signature:
            return False
        before = len(self._df)
        self.load()
        after = len(self._df)
        logger.info("%s changed on disk: %d -> %d rows", path.name, before, after)
        self._notify(
            {
                "event": "data_ingested",
                "data_version": self._version,
                "as_of": None if self._df.empty else self.latest_timestamp().isoformat(),  # type: ignore[union-attr]
                "accepted": max(after - before, 0),
                "source": f"file:{path.name}",
            }
        )
        return True

    @staticmethod
    def _sorted(df: pd.DataFrame) -> pd.DataFrame:
        optional = [c for c in OPTIONAL_NUMERIC_COLUMNS if c in df.columns]
        out = df[REQUIRED_COLUMNS + optional].copy()
        out["timestamp"] = pd.to_datetime(out["timestamp"])
        for c in NUMERIC_COLUMNS + optional:
            out[c] = out[c].astype("float64")
        out["rack_id"] = out["rack_id"].astype(str)
        return out.sort_values(["timestamp", "rack_id"]).reset_index(drop=True)

    # ------------------------------------------------------------------ access
    @property
    def df(self) -> pd.DataFrame:
        """Current immutable snapshot of all readings."""
        return self._df

    @property
    def version(self) -> int:
        return self._version

    @property
    def data_source(self) -> str:
        return self.settings.data_source

    def latest_timestamp(self) -> pd.Timestamp | None:
        df = self._df
        return None if df.empty else df["timestamp"].max()

    def cached(self, key: str, fn: Callable[[], T]) -> T:
        """Memoise an analytics result until the data changes."""
        with self._lock:
            if self._cache_version != self._version:
                self._cache = {}
                self._cache_version = self._version
            if key not in self._cache:
                self._cache[key] = fn()
            return self._cache[key]

    # ------------------------------------------------------------------ ingestion
    def ingest(self, raw: pd.DataFrame, source: str) -> dict[str, Any]:
        """Validate and append readings. The batch is all-or-nothing on validation errors.

        Rows whose (timestamp, rack_id) already exists are never overwritten: identical rows
        are counted as duplicates, differing rows are reported as conflicts.
        """
        valid, errors = validate_frame(raw, self.config.ranges)
        result: dict[str, Any] = {
            "source": source,
            "received": int(len(raw)),
            "accepted": 0,
            "duplicates_skipped": 0,
            "conflicts": [],
            "errors": errors,
        }
        if errors:
            result["data_version"] = self._version
            return result

        with self._lock:
            current = self._df.set_index(["timestamp", "rack_id"])
            new_rows: list[int] = []
            for i, row in valid.iterrows():
                key = (row["timestamp"], row["rack_id"])
                if key in current.index:
                    existing = current.loc[key, NUMERIC_COLUMNS].to_numpy(dtype=float)
                    incoming = row[NUMERIC_COLUMNS].to_numpy(dtype=float)
                    if np.allclose(existing, incoming, rtol=0, atol=1e-9):
                        result["duplicates_skipped"] += 1
                    else:
                        result["conflicts"].append(
                            {
                                "timestamp": row["timestamp"].to_pydatetime(),
                                "rack_id": row["rack_id"],
                                "message": "a different reading already exists for this (timestamp, rack_id); kept the existing one",
                            }
                        )
                else:
                    new_rows.append(i)
            accepted = valid.loc[new_rows]
            if len(accepted):
                self._persist(accepted, source)
                self._df = self._sorted(pd.concat([self._df, accepted], ignore_index=True))
                self.ingested_row_count += len(accepted)
                self._version += 1
            result["accepted"] = int(len(accepted))
            result["data_version"] = self._version

        if result["accepted"]:
            logger.info("Ingested %d new row(s) from %s", result["accepted"], source)
            self._notify(
                {
                    "event": "data_ingested",
                    "data_version": self._version,
                    "as_of": self.latest_timestamp().isoformat(),  # type: ignore[union-attr]
                    "accepted": result["accepted"],
                    "source": source,
                }
            )
        return result

    def _persist(self, rows: pd.DataFrame, source: str) -> None:
        now = _utcnow()
        records = [
            (
                r.timestamp.isoformat(),
                r.rack_id,
                float(r.temperature_c),
                float(r.power_consumption_w),
                float(r.airflow_m_s),
                float(r.server_utilization_pct),
                float(r.cooling_power_w),
                source,
                now,
            )
            for r in rows.itertuples(index=False)
        ]
        self._db.executemany("INSERT OR IGNORE INTO readings VALUES (?,?,?,?,?,?,?,?,?)", records)
        self._db.commit()

    # ------------------------------------------------------------------ SSE subscribers
    def subscribe(self) -> asyncio.Queue:
        queue: asyncio.Queue = asyncio.Queue()
        with self._lock:
            self._subscribers.append((asyncio.get_running_loop(), queue))
        return queue

    def unsubscribe(self, queue: asyncio.Queue) -> None:
        with self._lock:
            self._subscribers = [(l, q) for (l, q) in self._subscribers if q is not queue]

    def _notify(self, event: dict[str, Any]) -> None:
        with self._lock:
            subs = list(self._subscribers)
        for loop, queue in subs:
            try:
                loop.call_soon_threadsafe(queue.put_nowait, event)
            except RuntimeError:  # loop closed
                self.unsubscribe(queue)

    # ------------------------------------------------------------------ UI state (SQLite + optional Supabase)
    def _fetch_remote_decisions(self) -> dict[str, str] | None:
        if not (self.supabase and self.supabase.configured):
            return None
        now = time.monotonic()
        with self._lock:
            cached = self._remote_decisions
        if cached and cached[0] > now:
            return cached[1]
        remote = self.supabase.get_decisions()
        if remote is not None:
            with self._lock:
                self._remote_decisions = (now + _REMOTE_CACHE_TTL_S, remote)
        return remote

    def _fetch_remote_read_alerts(self) -> set[str] | None:
        if not (self.supabase and self.supabase.configured):
            return None
        now = time.monotonic()
        with self._lock:
            cached = self._remote_read_alerts
        if cached and cached[0] > now:
            return cached[1]
        remote = self.supabase.get_read_alerts()
        if remote is not None:
            remote_set = set(remote)
            with self._lock:
                self._remote_read_alerts = (now + _REMOTE_CACHE_TTL_S, remote_set)
            return remote_set
        return None

    def recommendation_statuses(self) -> dict[str, tuple[str, str | None]]:
        with self._lock:
            rows = self._db.execute("SELECT id, status, changed_at_utc FROM recommendation_status").fetchall()
        merged: dict[str, tuple[str, str | None]] = {r[0]: (r[1], r[2]) for r in rows}
        remote = self._fetch_remote_decisions()
        if remote is not None:
            for rec_id, decision in remote.items():
                local = merged.get(rec_id)
                merged[rec_id] = (decision, local[1] if local and local[0] == decision else None)
        return merged

    def set_recommendation_status(self, rec_id: str, status: str) -> None:
        with self._lock:
            self._db.execute(
                "INSERT INTO recommendation_status VALUES (?,?,?) "
                "ON CONFLICT(id) DO UPDATE SET status=excluded.status, changed_at_utc=excluded.changed_at_utc",
                (rec_id, status, _utcnow()),
            )
            self._db.commit()
            if self._remote_decisions is not None:
                updated = dict(self._remote_decisions[1])
                updated[rec_id] = status
                self._remote_decisions = (time.monotonic() + _REMOTE_CACHE_TTL_S, updated)
        if self.supabase and self.supabase.configured:
            self.supabase.set_decision(rec_id, status)

    def read_alert_ids(self) -> set[str]:
        with self._lock:
            local = {r[0] for r in self._db.execute("SELECT id FROM alert_read").fetchall()}
        remote = self._fetch_remote_read_alerts()
        return local | remote if remote is not None else local

    def mark_alerts_read(self, ids: list[str]) -> int:
        unique = list(dict.fromkeys(ids))
        if not unique:
            return 0
        already = self.read_alert_ids()
        new_count = sum(1 for i in unique if i not in already)
        now = _utcnow()
        with self._lock:
            self._db.executemany("INSERT OR IGNORE INTO alert_read VALUES (?,?)", [(i, now) for i in unique])
            self._db.commit()
            if self._remote_read_alerts is not None:
                updated = set(self._remote_read_alerts[1]) | set(unique)
                self._remote_read_alerts = (time.monotonic() + _REMOTE_CACHE_TTL_S, updated)
        if self.supabase and self.supabase.configured:
            self.supabase.mark_alerts_read(unique)
        return new_count

    def get_ui_setting(self, key: str) -> str | None:
        with self._lock:
            row = self._db.execute("SELECT value FROM ui_settings WHERE key=?", (key,)).fetchone()
        return None if row is None else row[0]

    def set_ui_setting(self, key: str, value: str) -> None:
        with self._lock:
            self._db.execute(
                "INSERT INTO ui_settings VALUES (?,?,?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value, changed_at_utc=excluded.changed_at_utc",
                (key, value, _utcnow()),
            )
            self._db.commit()

    def file_already_ingested(self, key: str) -> bool:
        with self._lock:
            return self._db.execute("SELECT 1 FROM ingested_files WHERE key=?", (key,)).fetchone() is not None

    def mark_file_ingested(self, key: str) -> None:
        with self._lock:
            self._db.execute("INSERT OR IGNORE INTO ingested_files VALUES (?,?)", (key, _utcnow()))
            self._db.commit()

    def close(self) -> None:
        with self._lock:
            self._db.close()


class ReplayView:
    """Read-only view of the store as it stood at an earlier reading.

    Only readings with timestamp <= `at` are visible, so every analytic (forecasts, anomalies,
    alerts, energy) is computed exactly as it would have been when that reading was the newest.
    Nothing is interpolated or extrapolated. Writes (acknowledge, mark read, ingest) go to the
    underlying store.
    """

    def __init__(self, store: DataStore, at: pd.Timestamp) -> None:
        self._store = store
        self.replay_at = at
        full = store.df
        self._df = full[full["timestamp"] <= at]

    @property
    def df(self) -> pd.DataFrame:
        return self._df

    def latest_timestamp(self) -> pd.Timestamp | None:
        return None if self._df.empty else self._df["timestamp"].max()

    def cached(self, key: str, fn: Callable[[], T]) -> T:
        return self._store.cached(f"replay@{self.replay_at.isoformat()}|{key}", fn)

    def __getattr__(self, name: str) -> Any:
        return getattr(self._store, name)
