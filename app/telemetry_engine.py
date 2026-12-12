"""DC-01 Hall 1 live telemetry engine matching the reference web application.

Provides deterministic initial states per date, live mean-reverting rack ticks,
threshold classification, 15/30/60-minute thermal forecasts, anomaly detection,
zone safety checks, cooling recommendations, alerts, and 24h/30d energy analytics.
"""

from __future__ import annotations

import math
import sqlite3
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Callable

from .supabase_client import SupabaseStore

DEFAULT_THRESHOLDS: dict[str, float] = {"warning": 27.0, "critical": 32.0}
DEFAULT_REFRESH_MS: int = 2000
ALLOWED_REFRESH_MS: tuple[int, ...] = (2000, 5000, 10000)

COOLING_RATIO: float = 0.38
BASELINE_COOLING_RATIO: float = 0.44
AUX_RATIO: float = 0.06
HORIZONS: list[int] = [15, 30, 60]

ZONES: list[dict[str, Any]] = [
    {
        "id": "North",
        "rows": ["A", "B"],
        "units": [
            {"id": "CRAH-N1", "supply": 18.0},
            {"id": "CRAH-N2", "supply": 18.2},
        ],
    },
    {
        "id": "South",
        "rows": ["C", "D"],
        "units": [
            {"id": "CRAH-S1", "supply": 17.4},
            {"id": "CRAH-S2", "supply": 17.6},
        ],
    },
]

ROW_ZONE: dict[str, str] = {"A": "North", "B": "North", "C": "South", "D": "South"}

# (row, base temperature °C, power kW, airflow m³/s, drift °C per 10 minutes)
RACK_PROFILES: list[tuple[str, float, float, float, float]] = [
    ("A", 21.4, 6.2, 0.78, 0.02),
    ("A", 22.1, 6.8, 0.82, -0.03),
    ("A", 23.0, 7.4, 0.88, 0.04),
    ("A", 22.6, 7.1, 0.85, 0.01),
    ("A", 21.8, 6.5, 0.8, -0.02),
    ("B", 23.4, 8.1, 0.95, 0.03),
    ("B", 24.1, 8.6, 0.98, 0.05),
    ("B", 24.6, 9.0, 1.02, 0.06),
    ("B", 24.9, 9.6, 1.05, 0.12),
    ("B", 23.6, 8.2, 0.96, 0.02),
    ("C", 25.4, 9.4, 1.08, 0.04),
    ("C", 27.6, 11.2, 1.12, 0.22),
    ("C", 28.4, 11.8, 1.1, 0.3),
    ("C", 33.1, 13.6, 0.94, 0.35),
    ("C", 26.8, 10.1, 1.14, 0.12),
    ("D", 22.9, 7.3, 0.9, 0.01),
    ("D", 23.5, 7.6, 0.92, -0.02),
    ("D", 24.8, 8.4, 0.98, 0.05),
    ("D", 29.2, 12.2, 1.06, 0.28),
    ("D", 23.1, 7.5, 0.91, 0.0),
]

_TELEMETRY_SCHEMA = """
CREATE TABLE IF NOT EXISTS telemetry_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    warning_c REAL NOT NULL,
    critical_c REAL NOT NULL,
    live_enabled INTEGER NOT NULL,
    refresh_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS telemetry_rec_decisions (
    id TEXT PRIMARY KEY,
    decision TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS telemetry_read_alerts (
    id TEXT PRIMARY KEY
);
"""


def _pad(n: int) -> str:
    return str(n).zfill(2)


def _round_num(value: float, decimals: int = 1) -> float:
    factor = 10 ** decimals
    return math.floor(value * factor + 0.5) / factor


def _imul(a: int, b: int) -> int:
    return ((a & 0xFFFFFFFF) * (b & 0xFFFFFFFF)) & 0xFFFFFFFF


def mulberry32(seed: int) -> Callable[[], float]:
    """Deterministic 32-bit PRNG matching JavaScript's mulberry32."""
    state = [seed & 0xFFFFFFFF]

    def next_val() -> float:
        a = (state[0] + 0x6D2B79F5) & 0xFFFFFFFF
        state[0] = a
        t = _imul(a ^ (a >> 15), 1 | a)
        t = (t + _imul(t ^ (t >> 7), 61 | t)) ^ t
        t &= 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

    return next_val


def hash_string(value: str) -> int:
    """FNV-1a 32-bit hash matching JavaScript's hashString."""
    h = 2166136261
    for ch in value:
        h ^= ord(ch)
        h = _imul(h, 16777619)
    return h & 0xFFFFFFFF


def classify(temp: float, thresholds: dict[str, float]) -> str:
    if temp >= thresholds["critical"]:
        return "CRITICAL"
    if temp >= thresholds["warning"]:
        return "WARNING"
    return "NORMAL"


def sanitize_thresholds(warning: float, critical: float) -> dict[str, float]:
    w = min(30.0, max(22.0, float(warning)))
    c = min(38.0, max(w + 2.0, float(critical)))
    return {"warning": _round_num(w, 1), "critical": _round_num(c, 1)}


def _diurnal_phase(hour: int) -> float:
    return math.sin(((hour - 9) / 24.0) * math.pi * 2.0)


def _build_history(current: float, drift: float, rand: Callable[[], float], end_hour: int) -> list[dict[str, Any]]:
    points: list[dict[str, Any]] = []
    for i in range(24):
        hours_ago = 23 - i
        hour = (end_hour - hours_ago + 24) % 24
        diurnal = 0.7 * (_diurnal_phase(hour) - _diurnal_phase(end_hour))
        rise = drift * 6.0 * min(hours_ago, 6) * 0.35
        noise = 0.0 if hours_ago == 0 else (rand() - 0.5) * 0.5
        points.append({"label": f"{_pad(hour)}:00", "temp": _round_num(current + diurnal - rise + noise, 1)})
    return points


def create_initial_racks(date_key: str, end_hour: int) -> list[dict[str, Any]]:
    rand = mulberry32(hash_string(date_key))
    day_offset = (rand() - 0.5) * 0.6
    racks: list[dict[str, Any]] = []
    for i, (row, base, power, airflow, drift) in enumerate(RACK_PROFILES):
        rack_base = _round_num(base + day_offset + (rand() - 0.5) * 0.3, 1)
        racks.append(
            {
                "id": f"R-{_pad(i + 1)}",
                "row": row,
                "zone": ROW_ZONE[row],
                "position": (i % 5) + 1,
                "base": rack_base,
                "temp": rack_base,
                "basePower": power,
                "power": power,
                "baseAirflow": airflow,
                "airflow": airflow,
                "drift": drift,
                "history": _build_history(rack_base, drift, rand, end_hour),
            }
        )
    return racks


def tick_racks(racks: list[dict[str, Any]], rand: Callable[[], float]) -> list[dict[str, Any]]:
    updated: list[dict[str, Any]] = []
    for rack in racks:
        temp = _round_num(rack["temp"] + (rack["base"] - rack["temp"]) * 0.18 + (rand() - 0.5) * 0.32, 1)
        history = [dict(pt) for pt in rack["history"]]
        history[-1] = {**history[-1], "temp": temp}
        updated.append(
            {
                **rack,
                "temp": temp,
                "power": _round_num(rack["basePower"] * (1.0 + (rand() - 0.5) * 0.03), 1),
                "airflow": _round_num(rack["baseAirflow"] * (1.0 + (rand() - 0.5) * 0.02), 2),
                "history": history,
            }
        )
    return updated


def _median(values: list[float]) -> float:
    sorted_vals = sorted(values)
    mid = len(sorted_vals) // 2
    if len(sorted_vals) % 2:
        return sorted_vals[mid]
    return (sorted_vals[mid - 1] + sorted_vals[mid]) / 2.0


def predict_at(rack: dict[str, Any], minutes: int) -> float:
    return _round_num(rack["temp"] + rack["drift"] * (minutes / 10.0), 1)


def derive_racks(racks: list[dict[str, Any]], thresholds: dict[str, float]) -> list[dict[str, Any]]:
    expected_ratio = _median([r["airflow"] / r["power"] for r in racks])
    row_stats: dict[str, dict[str, float]] = {}
    for r in racks:
        st = row_stats.setdefault(r["row"], {"temp": 0.0, "power": 0.0, "count": 0.0})
        st["temp"] += r["temp"]
        st["power"] += r["power"]
        st["count"] += 1.0

    derived: list[dict[str, Any]] = []
    for r in racks:
        stats = row_stats[r["row"]]
        row_temp = stats["temp"] / stats["count"]
        row_power = stats["power"] / stats["count"]
        expected_airflow = r["power"] * expected_ratio
        pred15 = predict_at(r, 15)
        pred30 = predict_at(r, 30)
        pred60 = predict_at(r, 60)
        derived.append(
            {
                **r,
                "status": classify(r["temp"], thresholds),
                "pred15": pred15,
                "pred30": pred30,
                "pred60": pred60,
                "risk": classify(pred60, thresholds),
                "riseRate": _round_num(r["drift"] * 6.0, 2),
                "expectedAirflow": _round_num(expected_airflow, 2),
                "airflowDeviation": (r["airflow"] - expected_airflow) / expected_airflow,
                "rowDelta": _round_num(r["temp"] - row_temp, 1),
                "powerDelta": (r["power"] - row_power) / row_power,
            }
        )
    return derived


def build_zone_safety(racks: list[dict[str, Any]], thresholds: dict[str, float]) -> list[dict[str, Any]]:
    zones_out: list[dict[str, Any]] = []
    for zone in ZONES:
        zone_racks = [r for r in racks if r["zone"] == zone["id"]]
        max_temp = max(r["temp"] for r in zone_racks)
        max_pred60 = max(r["pred60"] for r in zone_racks)
        warning = sum(1 for r in zone_racks if r["status"] == "WARNING")
        critical = sum(1 for r in zone_racks if r["status"] == "CRITICAL")
        at_risk = sum(1 for r in zone_racks if r["status"] == "NORMAL" and r["risk"] != "NORMAL")
        margin = _round_num(thresholds["warning"] - max_pred60, 1)
        reduction_allowed = warning == 0 and critical == 0 and at_risk == 0 and margin >= 0.8
        zones_out.append(
            {
                **zone,
                "racks": zone_racks,
                "maxTemp": _round_num(max_temp, 1),
                "maxPred60": _round_num(max_pred60, 1),
                "warning": warning,
                "critical": critical,
                "atRisk": at_risk,
                "margin": margin,
                "reductionAllowed": reduction_allowed,
                "coolingKw": _round_num(sum(r["power"] for r in zone_racks) * COOLING_RATIO, 1),
            }
        )
    return zones_out


def build_recommendations(racks: list[dict[str, Any]], thresholds: dict[str, float]) -> list[dict[str, Any]]:
    recs: list[dict[str, Any]] = []
    zones = build_zone_safety(racks, thresholds)

    for r in racks:
        if r["status"] == "CRITICAL":
            recs.append(
                {
                    "id": f"airflow-{r['id']}",
                    "kind": "increase",
                    "action": f"Increase targeted airflow to {r['id']} and inspect containment",
                    "target": f"{r['id']} · Row {r['row']} · Zone {r['zone']}",
                    "reason": (
                        f"{r['temp']:.1f}°C exceeds the {thresholds['critical']}°C critical threshold. "
                        f"Airflow is {round(abs(min(0.0, r['airflowDeviation'])) * 100)}% below expected "
                        f"for its {r['power']:.1f} kW load."
                    ),
                    "impactKw": _round_num(r["power"] * 0.15, 1),
                    "safety": {
                        "level": "priority",
                        "label": "Safety priority",
                        "text": (
                            f"Additional cooling is required. {r['id']} is "
                            f"{(r['temp'] - thresholds['critical']):.1f}°C above the critical threshold."
                        ),
                    },
                }
            )

    rising = [r for r in racks if r["status"] != "CRITICAL" and (r["status"] == "WARNING" or r["risk"] != "NORMAL")]
    if rising:
        ids = [r["id"] for r in rising]
        rows_unique = list(dict.fromkeys(r["row"] for r in rising))
        recs.append(
            {
                "id": f"rebalance-{'-'.join(ids)}",
                "kind": "increase",
                "action": f"Rebalance perforated floor tiles toward {', '.join(ids)}",
                "target": f"Rows {', '.join(rows_unique)}",
                "reason": (
                    f"{len(rising)} rack{'s are' if len(rising) > 1 else ' is'} in or projected to enter "
                    f"the warning band within 60 minutes. Highest projection: "
                    f"{max(r['pred60'] for r in rising):.1f}°C."
                ),
                "impactKw": _round_num(len(rising) * 0.4, 1),
                "safety": {
                    "level": "required",
                    "label": "Required for safety",
                    "text": "Redirecting cold-aisle supply keeps projected temperatures below the critical threshold.",
                },
            }
        )

    for zone in zones:
        if zone["reductionAllowed"]:
            unit_ids = ", ".join(u["id"] for u in zone["units"])
            recs.append(
                {
                    "id": f"setpoint-{zone['id']}",
                    "kind": "reduce",
                    "action": f"Raise CRAH supply air setpoint in Zone {zone['id']} by 1°C",
                    "target": f"Zone {zone['id']} · {unit_ids}",
                    "reason": (
                        f"All {len(zone['racks'])} racks are NORMAL. The highest 60-minute projection is "
                        f"{zone['maxPred60']:.1f}°C, {zone['margin']:.1f}°C below the warning threshold."
                    ),
                    "impactKw": -_round_num(zone["coolingKw"] * 0.06, 1),
                    "safety": {
                        "level": "safe",
                        "label": "Within safe margin",
                        "text": (
                            f"A {zone['margin']:.1f}°C margin to the warning threshold is maintained. "
                            f"Re-evaluate if any rack exceeds {(thresholds['warning'] - 1):.1f}°C."
                        ),
                    },
                }
            )
            for idx, row in enumerate(zone["rows"]):
                row_racks = [r for r in zone["racks"] if r["row"] == row]
                row_max = max(r["pred60"] for r in row_racks)
                if row_max <= thresholds["warning"] - 3.0:
                    unit = zone["units"][idx]
                    recs.append(
                        {
                            "id": f"fan-{unit['id']}",
                            "kind": "reduce",
                            "action": f"Reduce fan speed on {unit['id']} by 10%",
                            "target": f"Row {row} · {unit['id']}",
                            "reason": (
                                f"Row {row} is over-cooled. Every rack is at least "
                                f"{(thresholds['warning'] - row_max):.1f}°C below the warning threshold "
                                "at the 60-minute horizon."
                            ),
                            "impactKw": -_round_num(
                                sum(r["power"] for r in row_racks) * COOLING_RATIO * 0.09,
                                1,
                            ),
                            "safety": {
                                "level": "safe",
                                "label": "Within safe margin",
                                "text": "Fan reduction stays within design airflow for current IT load.",
                            },
                        }
                    )
        else:
            parts: list[str] = []
            if zone["critical"]:
                parts.append(f"{zone['critical']} critical")
            if zone["warning"]:
                parts.append(f"{zone['warning']} warning")
            if zone["atRisk"]:
                parts.append(f"{zone['atRisk']} projected at risk")
            unit_ids = ", ".join(u["id"] for u in zone["units"])
            recs.append(
                {
                    "id": f"hold-{zone['id']}",
                    "kind": "hold",
                    "action": f"Hold current cooling in Zone {zone['id']}",
                    "target": f"Zone {zone['id']} · {unit_ids}",
                    "reason": (
                        f"{', '.join(parts) if parts else 'Insufficient thermal margin'} — "
                        "cooling reduction is blocked while unsafe or rising conditions are present."
                    ),
                    "impactKw": 0,
                    "safety": {
                        "level": "hold",
                        "label": "Reduction blocked",
                        "text": "Equipment safety takes precedence over energy savings.",
                    },
                }
            )
    return recs


def compute_metrics(racks: list[dict[str, Any]]) -> dict[str, Any]:
    it_kw = sum(r["power"] for r in racks)
    cooling_kw = it_kw * COOLING_RATIO
    aux_kw = it_kw * AUX_RATIO
    baseline_cooling_kw = it_kw * BASELINE_COOLING_RATIO
    hottest = max(racks, key=lambda r: r["temp"])
    coolest = min(racks, key=lambda r: r["temp"])
    warning_count = sum(1 for r in racks if r["status"] == "WARNING")
    critical_count = sum(1 for r in racks if r["status"] == "CRITICAL")
    return {
        "totalRacks": len(racks),
        "activeRacks": sum(1 for r in racks if r["power"] > 0.5),
        "avgTemp": _round_num(sum(r["temp"] for r in racks) / len(racks), 1),
        "hottest": hottest,
        "coolest": coolest,
        "itKw": _round_num(it_kw, 1),
        "coolingKw": _round_num(cooling_kw, 1),
        "auxKw": _round_num(aux_kw, 1),
        "baselineCoolingKw": _round_num(baseline_cooling_kw, 1),
        "pue": _round_num((it_kw + cooling_kw + aux_kw) / it_kw, 2),
        "efficiency": _round_num(((baseline_cooling_kw - cooling_kw) / baseline_cooling_kw) * 100.0, 1),
        "warningCount": warning_count,
        "criticalCount": critical_count,
        "normalCount": len(racks) - warning_count - critical_count,
        "alertCount": warning_count + critical_count,
        "totalAirflow": _round_num(sum(r["airflow"] for r in racks), 2),
    }


def build_facility_history(racks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    history: list[dict[str, Any]] = []
    for i, point in enumerate(racks[0]["history"]):
        temps = [r["history"][i]["temp"] for r in racks]
        history.append(
            {
                "label": point["label"],
                "avg": _round_num(sum(temps) / len(temps), 1),
                "max": _round_num(max(temps), 1),
            }
        )
    return history


def build_energy(date_key: str, it_kw: float, end_hour: int) -> dict[str, list[dict[str, Any]]]:
    rand = mulberry32(hash_string(f"energy-{date_key}"))
    hourly: list[dict[str, Any]] = []
    for i in range(24):
        hour = (end_hour - (23 - i) + 24) % 24
        load = 0.93 + 0.05 * math.sin(((hour - 8) / 24.0) * math.pi * 2.0) + (rand() - 0.5) * 0.02
        it = it_kw * load
        ambient = 1.0 + 0.1 * math.sin(((hour - 9) / 24.0) * math.pi * 2.0)
        baseline = it * BASELINE_COOLING_RATIO * ambient
        cooling = it * COOLING_RATIO * ambient * (1.0 + (rand() - 0.5) * 0.02)
        aux = it * AUX_RATIO
        hourly.append(
            {
                "label": f"{_pad(hour)}:00",
                "it": _round_num(it, 1),
                "cooling": _round_num(cooling, 1),
                "baseline": _round_num(baseline, 1),
                "aux": _round_num(aux, 1),
                "pue": _round_num((it + cooling + aux) / it, 3),
            }
        )

    end_dt = datetime.strptime(date_key, "%Y-%m-%d")
    daily: list[dict[str, Any]] = []
    for i in range(30):
        dt = end_dt - timedelta(days=29 - i)
        load = 0.95 + rand() * 0.06
        it = (it_kw * 24.0 * load) / 1000.0
        ambient = 1.0 + 0.08 * math.sin(i / 4.5)
        baseline = it * BASELINE_COOLING_RATIO * ambient
        cooling = it * COOLING_RATIO * ambient * (0.98 + rand() * 0.04)
        aux = it * AUX_RATIO
        daily.append(
            {
                "label": dt.strftime("%d %b"),
                "it": _round_num(it, 2),
                "cooling": _round_num(cooling, 2),
                "baseline": _round_num(baseline, 2),
                "aux": _round_num(aux, 2),
                "pue": _round_num((it + cooling + aux) / it, 3),
            }
        )
    return {"hourly": hourly, "daily": daily}


def build_alerts(racks: list[dict[str, Any]], reference_ms: int) -> list[dict[str, Any]]:
    non_normal = sorted(
        [r for r in racks if r["status"] != "NORMAL"],
        key=lambda r: r["temp"],
        reverse=True,
    )
    live = [
        {
            "id": f"{r['id']}-{r['status']}",
            "severity": r["status"],
            "rackId": r["id"],
            "title": (
                f"{r['id']} above critical threshold"
                if r["status"] == "CRITICAL"
                else f"{r['id']} temperature elevated"
            ),
            "detail": f"{r['temp']:.1f}°C · {r['power']:.1f} kW · Row {r['row']}",
            "time": reference_ms - (i * 6 + 2) * 60000,
        }
        for i, r in enumerate(non_normal)
    ]

    log = [
        {
            "id": "crah-s1-filter",
            "severity": "WARNING",
            "title": "CRAH-S1 filter pressure elevated",
            "detail": "Differential pressure 182 Pa · limit 200 Pa",
            "time": reference_ms - 38 * 60000,
        },
        {
            "id": "row-c-airflow",
            "severity": "WARNING",
            "rackId": "R-14",
            "title": "Airflow deficit detected on Row C",
            "detail": "Perforated tile output 18% below design",
            "time": reference_ms - 52 * 60000,
        },
        {
            "id": "r07-normal",
            "severity": "NORMAL",
            "rackId": "R-07",
            "title": "R-07 returned to normal range",
            "detail": "Stabilised after workload migration",
            "time": reference_ms - 71 * 60000,
        },
    ]
    return sorted([*live, *log], key=lambda a: a["time"], reverse=True)


class TelemetryEngine:
    """Stateful DC-01 telemetry service with Supabase + SQLite persistence."""

    SNAPSHOT_INTERVAL_TICKS = 15

    def __init__(self, db_path: Path, supabase: SupabaseStore | None = None) -> None:
        self._lock = threading.RLock()
        self._supabase = supabase or SupabaseStore()
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(db_path), check_same_thread=False)
        self._db.executescript(_TELEMETRY_SCHEMA)
        self._db.execute(
            "INSERT OR IGNORE INTO telemetry_settings (id, warning_c, critical_c, live_enabled, refresh_ms) VALUES (1, ?, ?, 1, ?)",
            (DEFAULT_THRESHOLDS["warning"], DEFAULT_THRESHOLDS["critical"], DEFAULT_REFRESH_MS),
        )
        self._db.commit()
        self._sessions: dict[str, dict[str, Any]] = {}
        self._tick_counter = 0
        self._sync_from_supabase()

    def _sync_from_supabase(self) -> None:
        """Pull persisted settings, decisions, and read alerts from Supabase into local SQLite."""
        if not self._supabase.configured:
            return
        remote_settings = self._supabase.get_settings()
        if remote_settings:
            th = sanitize_thresholds(remote_settings["thresholds"]["warning"], remote_settings["thresholds"]["critical"])
            refresh = remote_settings["refreshMs"] if remote_settings["refreshMs"] in ALLOWED_REFRESH_MS else DEFAULT_REFRESH_MS
            self._db.execute(
                "UPDATE telemetry_settings SET warning_c = ?, critical_c = ?, live_enabled = ?, refresh_ms = ? WHERE id = 1",
                (th["warning"], th["critical"], 1 if remote_settings["liveEnabled"] else 0, refresh),
            )
        remote_decisions = self._supabase.get_decisions()
        if remote_decisions is not None:
            self._db.execute("DELETE FROM telemetry_rec_decisions")
            if remote_decisions:
                self._db.executemany(
                    "INSERT INTO telemetry_rec_decisions (id, decision) VALUES (?, ?)",
                    list(remote_decisions.items()),
                )
        remote_reads = self._supabase.get_read_alerts()
        if remote_reads is not None:
            self._db.executemany(
                "INSERT OR IGNORE INTO telemetry_read_alerts (id) VALUES (?)",
                [(aid,) for aid in remote_reads],
            )
        self._db.commit()

    def _today_key(self) -> str:
        return datetime.now().strftime("%Y-%m-%d")

    def _get_settings(self) -> dict[str, Any]:
        row = self._db.execute(
            "SELECT warning_c, critical_c, live_enabled, refresh_ms FROM telemetry_settings WHERE id = 1"
        ).fetchone()
        assert row is not None
        return {
            "thresholds": {"warning": float(row[0]), "critical": float(row[1])},
            "liveEnabled": bool(row[2]),
            "refreshMs": int(row[3]),
        }

    def _get_decisions(self) -> dict[str, str]:
        rows = self._db.execute("SELECT id, decision FROM telemetry_rec_decisions").fetchall()
        return {r[0]: r[1] for r in rows}

    def _get_read_alerts(self) -> list[str]:
        rows = self._db.execute("SELECT id FROM telemetry_read_alerts").fetchall()
        return sorted(r[0] for r in rows)

    def _ensure_session(self, date_key: str, end_hour: int, today_key: str) -> dict[str, Any]:
        session = self._sessions.get(date_key)
        if session is None:
            now_ms = int(time.time() * 1000)
            session = {
                "dateKey": date_key,
                "endHour": end_hour,
                "rawRacks": create_initial_racks(date_key, end_hour),
                "sessionStartMs": now_ms,
                "lastUpdatedMs": now_ms,
            }
            self._sessions[date_key] = session
        elif date_key != today_key and session["endHour"] != 23:
            session["endHour"] = 23
            session["rawRacks"] = create_initial_racks(date_key, 23)
        return session

    def _build_payload(self, date_key: str, end_hour: int, today_key: str) -> dict[str, Any]:
        settings = self._get_settings()
        thresholds = settings["thresholds"]
        is_today = date_key == today_key
        session = self._ensure_session(date_key, end_hour if is_today else 23, today_key)
        raw_racks = session["rawRacks"]

        racks = derive_racks(raw_racks, thresholds)
        metrics = compute_metrics(racks)
        facility_history = build_facility_history(racks)
        base_it_kw = sum(r["basePower"] for r in raw_racks)
        energy = build_energy(date_key, base_it_kw, session["endHour"])

        if is_today:
            alert_ref = session["sessionStartMs"]
        else:
            dt = datetime.strptime(f"{date_key} 11:00:00", "%Y-%m-%d %H:%M:%S")
            alert_ref = int(dt.timestamp() * 1000)

        alerts = build_alerts(racks, alert_ref)
        zone_safety = build_zone_safety(racks, thresholds)
        decisions = self._get_decisions()
        recommendations = [
            {**rec, "decision": decisions.get(rec["id"], "pending")}
            for rec in build_recommendations(racks, thresholds)
        ]

        return {
            "facility": "DC-01",
            "hall": "Hall 1",
            "selectedDate": date_key,
            "todayKey": today_key,
            "isToday": is_today,
            "liveEnabled": settings["liveEnabled"],
            "isLive": settings["liveEnabled"] and is_today,
            "refreshMs": settings["refreshMs"],
            "thresholds": thresholds,
            "lastUpdated": session["lastUpdatedMs"],
            "tickCount": self._tick_counter,
            "racks": racks,
            "metrics": metrics,
            "facilityHistory": facility_history,
            "energy": energy,
            "alerts": alerts,
            "zoneSafety": zone_safety,
            "recommendations": recommendations,
            "readAlertIds": self._get_read_alerts(),
            "recommendationStatus": decisions,
            "supabaseConfigured": self._supabase.configured,
        }

    def get_state(self, date_key: str | None = None, hour: int | None = None, today_key: str | None = None) -> dict[str, Any]:
        with self._lock:
            self._sync_from_supabase()
            resolved_today = today_key or self._today_key()
            resolved_date = date_key or resolved_today
            if resolved_date > resolved_today:
                resolved_date = resolved_today
            resolved_hour = datetime.now().hour if hour is None else max(0, min(23, int(hour)))
            return self._build_payload(resolved_date, resolved_hour, resolved_today)

    def tick(self, date_key: str | None = None, hour: int | None = None, today_key: str | None = None) -> dict[str, Any]:
        with self._lock:
            resolved_today = today_key or self._today_key()
            resolved_date = date_key or resolved_today
            if resolved_date > resolved_today:
                resolved_date = resolved_today
            resolved_hour = datetime.now().hour if hour is None else max(0, min(23, int(hour)))
            settings = self._get_settings()
            session = self._ensure_session(resolved_date, resolved_hour if resolved_date == resolved_today else 23, resolved_today)
            if settings["liveEnabled"] and resolved_date == resolved_today:
                self._tick_counter += 1
                now_ms = int(time.time() * 1000)
                seed = (now_ms ^ (self._tick_counter * 2654435761)) & 0xFFFFFFFF
                session["rawRacks"] = tick_racks(session["rawRacks"], mulberry32(seed))
                session["lastUpdatedMs"] = now_ms
            payload = self._build_payload(resolved_date, resolved_hour, resolved_today)
            if (
                self._supabase.configured
                and settings["liveEnabled"]
                and resolved_date == resolved_today
                and self._tick_counter % self.SNAPSHOT_INTERVAL_TICKS == 1
            ):
                self._supabase.insert_snapshots(resolved_date, payload["racks"])
            return payload

    def update_settings(
        self,
        warning: float | None = None,
        critical: float | None = None,
        live_enabled: bool | None = None,
        refresh_ms: int | None = None,
        date_key: str | None = None,
        hour: int | None = None,
        today_key: str | None = None,
    ) -> dict[str, Any]:
        with self._lock:
            current = self._get_settings()
            next_th = sanitize_thresholds(
                current["thresholds"]["warning"] if warning is None else warning,
                current["thresholds"]["critical"] if critical is None else critical,
            )
            next_live = current["liveEnabled"] if live_enabled is None else bool(live_enabled)
            if refresh_ms is not None:
                if int(refresh_ms) not in ALLOWED_REFRESH_MS:
                    raise ValueError(f"refreshMs must be one of {ALLOWED_REFRESH_MS}")
                next_refresh = int(refresh_ms)
            else:
                next_refresh = current["refreshMs"]

            self._db.execute(
                "UPDATE telemetry_settings SET warning_c = ?, critical_c = ?, live_enabled = ?, refresh_ms = ? WHERE id = 1",
                (next_th["warning"], next_th["critical"], 1 if next_live else 0, next_refresh),
            )
            self._db.commit()
            self._supabase.upsert_settings(next_th["warning"], next_th["critical"], next_live, next_refresh)
            return self.get_state(date_key=date_key, hour=hour, today_key=today_key)

    def decide_recommendation(self, rec_id: str, decision: str) -> dict[str, str]:
        if decision not in ("pending", "acknowledged", "dismissed"):
            raise ValueError("decision must be pending, acknowledged, or dismissed")
        with self._lock:
            if decision == "pending":
                self._db.execute("DELETE FROM telemetry_rec_decisions WHERE id = ?", (rec_id,))
            else:
                self._db.execute(
                    "INSERT INTO telemetry_rec_decisions (id, decision) VALUES (?, ?) "
                    "ON CONFLICT(id) DO UPDATE SET decision = excluded.decision",
                    (rec_id, decision),
                )
            self._db.commit()
            self._supabase.set_decision(rec_id, decision)
            return self._get_decisions()

    def reset_recommendations(self) -> dict[str, str]:
        with self._lock:
            self._db.execute("DELETE FROM telemetry_rec_decisions")
            self._db.commit()
            self._supabase.clear_decisions()
            return {}

    def mark_alerts_read(self, alert_id: str | None = None, mark_all: bool = False, alert_ids: list[str] | None = None) -> list[str]:
        with self._lock:
            ids_to_mark: list[str] = []
            if alert_id:
                ids_to_mark.append(alert_id)
            if alert_ids:
                ids_to_mark.extend(alert_ids)
            if mark_all and not ids_to_mark:
                state = self.get_state()
                ids_to_mark.extend(a["id"] for a in state["alerts"])
            if ids_to_mark:
                self._db.executemany(
                    "INSERT OR IGNORE INTO telemetry_read_alerts (id) VALUES (?)",
                    [(aid,) for aid in ids_to_mark],
                )
                self._db.commit()
                self._supabase.mark_alerts_read(ids_to_mark)
            return self._get_read_alerts()

    def close(self) -> None:
        with self._lock:
            self._db.close()

