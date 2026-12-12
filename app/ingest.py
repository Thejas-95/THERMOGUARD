"""Schema validation for telemetry rows and the optional folder watcher.

Validation never fills, clips or imputes a value. A row is either valid as given or
reported with an explicit error.
"""

from __future__ import annotations

import io
import logging
import math
import threading
from pathlib import Path
from typing import TYPE_CHECKING, Any

import pandas as pd

from .config import NUMERIC_COLUMNS, OPTIONAL_NUMERIC_COLUMNS, REQUIRED_COLUMNS

if TYPE_CHECKING:
    from .data_store import DataStore

logger = logging.getLogger(__name__)


def _issue(row: int | None, column: str | None, value: Any, message: str) -> dict[str, Any]:
    return {
        "row": row,
        "column": column,
        "value": None if value is None else str(value),
        "message": message,
    }


def parse_timestamps(series: pd.Series) -> pd.Series:
    """Parse ISO-8601 strings. Timezone-aware values are converted to UTC and made naive."""
    parsed = pd.to_datetime(series.astype("string").str.strip(), format="ISO8601", errors="coerce", utc=False)
    if getattr(parsed.dt, "tz", None) is not None:
        parsed = parsed.dt.tz_convert("UTC").dt.tz_localize(None)
    return parsed


def validate_frame(
    raw: pd.DataFrame, ranges: dict[str, tuple[float, float]]
) -> tuple[pd.DataFrame, list[dict[str, Any]]]:
    """Validate a raw telemetry frame.

    Returns (valid_rows, errors). `valid_rows` has the canonical dtypes; rows with any
    problem are excluded and listed in `errors` with their 0-based input row index.
    Duplicate (timestamp, rack_id) pairs inside the same input are all rejected,
    because there is no way to know which of the readings is correct.
    """
    errors: list[dict[str, Any]] = []
    missing = [c for c in REQUIRED_COLUMNS if c not in raw.columns]
    if missing:
        errors.append(_issue(None, ",".join(missing), None, f"missing required column(s): {', '.join(missing)}"))
        return _empty_frame(), errors

    optional = [c for c in OPTIONAL_NUMERIC_COLUMNS if c in raw.columns]
    df = raw[REQUIRED_COLUMNS + optional].copy().reset_index(drop=True)
    bad = pd.Series(False, index=df.index)

    rack = df["rack_id"].astype("string").str.strip()
    rack_missing = rack.isna() | (rack == "")
    for i in df.index[rack_missing]:
        errors.append(_issue(int(i), "rack_id", raw.iloc[i]["rack_id"], "rack_id is empty"))
    bad |= rack_missing
    df["rack_id"] = rack

    ts = parse_timestamps(df["timestamp"])
    ts_bad = ts.isna()
    for i in df.index[ts_bad]:
        errors.append(_issue(int(i), "timestamp", df.at[i, "timestamp"], "timestamp is missing or not ISO-8601"))
    bad |= ts_bad
    df["timestamp"] = ts

    for col in NUMERIC_COLUMNS:
        original = df[col]
        num = pd.to_numeric(original, errors="coerce").astype("float64")
        not_num = num.isna() | ~num.map(lambda v: math.isfinite(v) if v == v else False)
        for i in df.index[not_num]:
            errors.append(_issue(int(i), col, original.iloc[i], "value is missing or not a finite number"))
        lo, hi = ranges.get(col, (-math.inf, math.inf))
        out_of_range = ~not_num & ((num < lo) | (num > hi))
        for i in df.index[out_of_range]:
            errors.append(_issue(int(i), col, original.iloc[i], f"value outside plausible range [{lo}, {hi}]"))
        bad |= not_num | out_of_range
        df[col] = num

    # Optional measured columns: a blank cell means "not measured" and stays NaN (never filled).
    for col in optional:
        original = df[col]
        blank = original.isna() | (original.astype("string").str.strip() == "")
        num = pd.to_numeric(original, errors="coerce").astype("float64")
        finite = num.map(lambda v: math.isfinite(v) if v == v else False)
        invalid = ~blank & ~finite
        for i in df.index[invalid]:
            errors.append(_issue(int(i), col, original.iloc[i], "value is not a finite number (leave blank if not measured)"))
        lo, hi = ranges.get(col, (-math.inf, math.inf))
        out_of_range = ~blank & finite & ((num < lo) | (num > hi))
        for i in df.index[out_of_range]:
            errors.append(_issue(int(i), col, original.iloc[i], f"value outside plausible range [{lo}, {hi}]"))
        bad |= invalid | out_of_range
        df[col] = num.where(~blank)

    key_ok = ~(ts_bad | rack_missing)
    dup = key_ok & df.duplicated(subset=["timestamp", "rack_id"], keep=False)
    for i in df.index[dup]:
        errors.append(
            _issue(
                int(i),
                "timestamp,rack_id",
                f"{df.at[i, 'timestamp']},{df.at[i, 'rack_id']}",
                "duplicate (timestamp, rack_id) pair within the same input",
            )
        )
    bad |= dup

    valid = df.loc[~bad].copy()
    valid["rack_id"] = valid["rack_id"].astype(str)
    errors.sort(key=lambda e: (e["row"] if e["row"] is not None else -1))
    return valid.reset_index(drop=True), errors


def _empty_frame() -> pd.DataFrame:
    df = pd.DataFrame({c: pd.Series(dtype="float64") for c in REQUIRED_COLUMNS})
    df["timestamp"] = pd.Series(dtype="datetime64[ns]")
    df["rack_id"] = pd.Series(dtype="object")
    return df


def read_csv_bytes(content: bytes) -> pd.DataFrame:
    """Read CSV bytes as strings so validation sees the values exactly as written."""
    return pd.read_csv(io.BytesIO(content), dtype=str, keep_default_na=False, na_values=[""])


class FolderWatcher:
    """Polls a directory for new *.csv files and ingests each one once.

    A file is identified by (name, size, mtime); processed files are recorded in SQLite
    and are never moved or modified.
    """

    def __init__(self, store: "DataStore", directory: Path, interval_s: float) -> None:
        self.store = store
        self.directory = directory
        self.interval_s = interval_s
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name="csv-folder-watcher", daemon=True)

    def start(self) -> None:
        self.directory.mkdir(parents=True, exist_ok=True)
        logger.info("Watching %s for new CSV files every %.1fs", self.directory, self.interval_s)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def scan_once(self) -> int:
        """Ingest every unseen CSV in the folder; returns the number of files processed."""
        processed = 0
        for path in sorted(self.directory.glob("*.csv")):
            stat = path.stat()
            key = f"{path.name}|{stat.st_size}|{int(stat.st_mtime)}"
            if self.store.file_already_ingested(key):
                continue
            try:
                raw = read_csv_bytes(path.read_bytes())
                result = self.store.ingest(raw, source=f"watch:{path.name}")
                logger.info(
                    "Watcher ingested %s: accepted=%d duplicates=%d errors=%d",
                    path.name, result["accepted"], result["duplicates_skipped"], len(result["errors"]),
                )
            except Exception:  # noqa: BLE001 - a bad file must not stop the watcher
                logger.exception("Watcher failed to read %s", path)
            self.store.mark_file_ingested(key)
            processed += 1
        return processed

    def _run(self) -> None:
        while not self._stop.is_set():
            try:
                self.scan_once()
            except Exception:  # noqa: BLE001
                logger.exception("Folder watcher scan failed")
            self._stop.wait(self.interval_s)


class DataFileWatcher:
    """Re-reads DATA_FILE when its modification time or size changes, so rows added to the CSV
    appear without a restart. The file is only read, never written."""

    def __init__(self, store: "DataStore", interval_s: float) -> None:
        self.store = store
        self.interval_s = interval_s
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name="data-file-watcher", daemon=True)

    def start(self) -> None:
        logger.info("Checking %s for changes every %.1fs", self.store.settings.data_file.name, self.interval_s)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def _run(self) -> None:
        while not self._stop.wait(self.interval_s):
            try:
                self.store.reload_if_changed()
            except Exception:  # noqa: BLE001 - a bad edit must not stop the watcher
                logger.exception("Re-reading %s failed; keeping the previous data", self.store.settings.data_file)
