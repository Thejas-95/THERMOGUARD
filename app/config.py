"""Runtime settings (.env) and analytics configuration (config.yaml)."""

from __future__ import annotations

import json
import logging
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parent.parent

DISCLAIMER = "Recommendation-only. This system does not connect to or control any cooling hardware."

COLUMN_UNITS: dict[str, str] = {
    "timestamp": "ISO 8601",
    "rack_id": "identifier",
    "temperature_c": "°C (rack inlet temperature)",
    "power_consumption_w": "W (rack IT power)",
    "airflow_m_s": "m/s (air velocity)",
    "server_utilization_pct": "%",
    "cooling_power_w": "W (cooling power attributed to the rack)",
    "supply_air_temp_c": "°C (optional: cooled supply air leaving the cooling unit; blank = not measured)",
}

NUMERIC_COLUMNS: list[str] = [
    "temperature_c",
    "power_consumption_w",
    "airflow_m_s",
    "server_utilization_pct",
    "cooling_power_w",
]
REQUIRED_COLUMNS: list[str] = ["timestamp", "rack_id", *NUMERIC_COLUMNS]
# Optional measured columns: kept when present in the CSV, blank cells mean "not measured".
OPTIONAL_NUMERIC_COLUMNS: list[str] = ["supply_air_temp_c"]


def _read_text_any_encoding(path: Path) -> str:
    """Read a text file written by any common Windows/Unix editor (UTF-8, UTF-8 BOM, UTF-16 LE/BE)."""
    data = path.read_bytes()
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16")
    return data.decode("utf-8-sig")


def _parse_dotenv_line(raw: str) -> tuple[str, str] | None:
    """KEY=VALUE, optional `export `, optional quotes, `# comment` after an unquoted value."""
    line = raw.strip()
    if not line or line.startswith("#") or "=" not in line:
        return None
    if line.startswith("export "):
        line = line[len("export "):].lstrip()
    key, value = line.split("=", 1)
    key, value = key.strip(), value.strip()
    if not key:
        return None
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
        value = value[1:-1]
    else:
        hash_at = next((i for i, ch in enumerate(value) if ch == "#" and (i == 0 or value[i - 1].isspace())), None)
        if hash_at is not None:
            value = value[:hash_at].rstrip()
    return key, value


def _load_dotenv(path: Path) -> None:
    """Read KEY=VALUE lines from a .env file into os.environ.

    A variable already set (non-empty) in the real environment wins, so hosting platforms such as
    Render keep control; an empty one is filled from .env.
    """
    if not path.is_file():
        return
    for raw in _read_text_any_encoding(path).splitlines():
        parsed = _parse_dotenv_line(raw)
        if parsed is None:
            continue
        key, value = parsed
        if not os.environ.get(key):
            os.environ[key] = value


def _resolve(path_str: str | None) -> Path | None:
    if not path_str:
        return None
    p = Path(path_str)
    return p if p.is_absolute() else (PROJECT_ROOT / p)


@dataclass
class Settings:
    """Process-level settings, read from environment variables / .env."""

    data_file: Path
    config_file: Path
    topology_file: Path
    db_path: Path
    cors_origins: list[str]
    watch_dir: Path | None = None
    watch_interval_s: float = 10.0
    log_level: str = "INFO"
    # Seconds between checks of DATA_FILE for edits (0 disables). New rows appear without a restart.
    data_file_poll_s: float = 2.0

    @property
    def data_source(self) -> str:
        """The name reported as `data_source` in every response."""
        return self.data_file.name

    @classmethod
    def from_env(cls) -> "Settings":
        _load_dotenv(PROJECT_ROOT / ".env")
        origins = os.environ.get("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
        return cls(
            data_file=_resolve(os.environ.get("DATA_FILE", "ecodc_sample_server_data.csv")),  # type: ignore[arg-type]
            config_file=_resolve(os.environ.get("CONFIG_FILE", "config.yaml")),  # type: ignore[arg-type]
            topology_file=_resolve(os.environ.get("TOPOLOGY_FILE", "config/topology.json")),  # type: ignore[arg-type]
            db_path=_resolve(os.environ.get("DB_PATH", "thermoguard.db")),  # type: ignore[arg-type]
            cors_origins=[o.strip() for o in origins.split(",") if o.strip()],
            watch_dir=_resolve(os.environ.get("WATCH_DIR") or None),
            watch_interval_s=float(os.environ.get("WATCH_INTERVAL_S", "10")),
            log_level=os.environ.get("LOG_LEVEL", "INFO"),
            data_file_poll_s=float(os.environ.get("DATA_FILE_POLL_S", "2")),
        )


@dataclass
class Thresholds:
    cool_below_c: float
    warning_c: float
    critical_c: float
    active_power_w: float


@dataclass
class ForecastCfg:
    model: str
    horizons_intervals: list[int]
    min_points: int
    max_points: int | None
    confidence_level: float


@dataclass
class AnomalyCfg:
    min_samples: int
    residual_std_multiplier: float


@dataclass
class OptimizerCfg:
    reduce_headroom_c: float
    rebalance_high_utilization_pct: float
    rebalance_low_utilization_pct: float
    cooling_effect_min_abs_t: float
    top_n_overview: int


@dataclass
class EnergyCfg:
    integration_method: str
    max_gap_intervals: float


@dataclass
class AirflowCfg:
    """Physical constants and optional rack geometry for the airflow loop (not data)."""

    rack_inlet_area_m2: float | None
    air_density_kg_m3: float
    air_specific_heat_j_kg_k: float


@dataclass
class AppConfig:
    """Analytics policy loaded from config.yaml."""

    thresholds: Thresholds
    ranges: dict[str, tuple[float, float]]
    forecast: ForecastCfg
    anomaly: AnomalyCfg
    optimizer: OptimizerCfg
    energy: EnergyCfg
    alerts_recent_n: int
    stream_keepalive_s: float
    airflow: AirflowCfg = field(default_factory=lambda: AirflowCfg(None, 1.2, 1006.0))
    topology: dict[str, dict[str, str | None]] = field(default_factory=dict)

    @classmethod
    def load(cls, path: Path, topology_path: Path | None = None) -> "AppConfig":
        raw: dict[str, Any] = yaml.safe_load(path.read_text(encoding="utf-8"))
        th = raw["thresholds"]
        thresholds = Thresholds(
            cool_below_c=float(th["cool_below_c"]),
            warning_c=float(th["warning_c"]),
            critical_c=float(th["critical_c"]),
            active_power_w=float(th["active_power_w"]),
        )
        if not thresholds.cool_below_c < thresholds.warning_c < thresholds.critical_c:
            raise ValueError("config: require cool_below_c < warning_c < critical_c")
        ranges = {k: (float(v[0]), float(v[1])) for k, v in raw["validation"]["ranges"].items()}
        fc = raw["forecast"]
        energy = raw["energy"]
        if energy["integration_method"] not in ("trapezoidal", "rectangular"):
            raise ValueError("config: energy.integration_method must be trapezoidal or rectangular")
        cfg = cls(
            thresholds=thresholds,
            ranges=ranges,
            forecast=ForecastCfg(
                model=str(fc["model"]),
                horizons_intervals=[int(h) for h in fc["horizons_intervals"]],
                min_points=int(fc["min_points"]),
                max_points=None if fc.get("max_points") is None else int(fc["max_points"]),
                confidence_level=float(fc["confidence_level"]),
            ),
            anomaly=AnomalyCfg(
                min_samples=int(raw["anomaly"]["min_samples"]),
                residual_std_multiplier=float(raw["anomaly"]["residual_std_multiplier"]),
            ),
            optimizer=OptimizerCfg(**{k: (int(v) if k == "top_n_overview" else float(v)) for k, v in raw["optimizer"].items()}),
            energy=EnergyCfg(
                integration_method=str(energy["integration_method"]),
                max_gap_intervals=float(energy["max_gap_intervals"]),
            ),
            alerts_recent_n=int(raw["alerts"]["recent_n_overview"]),
            stream_keepalive_s=float(raw["stream"]["keepalive_seconds"]),
        )
        af = raw.get("airflow") or {}
        area = af.get("rack_inlet_area_m2")
        if area is not None and float(area) <= 0:
            raise ValueError("config: airflow.rack_inlet_area_m2 must be positive or null")
        cfg.airflow = AirflowCfg(
            rack_inlet_area_m2=None if area is None else float(area),
            air_density_kg_m3=float(af.get("air_density_kg_m3", 1.2)),
            air_specific_heat_j_kg_k=float(af.get("air_specific_heat_j_kg_k", 1006.0)),
        )
        if topology_path is not None and topology_path.exists():
            cfg.topology = load_topology(topology_path)
            logger.info("Loaded topology for %d racks from %s", len(cfg.topology), topology_path)
        else:
            logger.info("No topology file; heatmap uses a plain grid and zone features are disabled")
        return cfg


def load_topology(path: Path) -> dict[str, dict[str, str | None]]:
    """Load an operator-provided topology: {"RACK-01": {"row": "A", "zone": "Z1"}, ...}."""
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("topology.json must be an object mapping rack_id -> {row, zone}")
    out: dict[str, dict[str, str | None]] = {}
    for rack_id, entry in data.items():
        entry = entry or {}
        out[str(rack_id)] = {
            "row": None if entry.get("row") is None else str(entry["row"]),
            "zone": None if entry.get("zone") is None else str(entry["zone"]),
        }
    return out
