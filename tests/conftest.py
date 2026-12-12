"""Test fixtures. Every test runs against the real CSV (or a subset of its real rows)."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path
from typing import Callable

import pandas as pd
import pytest
import yaml

ROOT = Path(__file__).resolve().parent.parent
REAL_CSV = ROOT / "ecodc_sample_server_data.csv"
CONFIG = ROOT / "config.yaml"

# Importing app.main builds a module-level app; keep its SQLite file out of the project.
os.environ.setdefault("DB_PATH", str(Path(tempfile.mkdtemp()) / "import.db"))
os.environ.setdefault("TOPOLOGY_FILE", str(Path(tempfile.mkdtemp()) / "absent-topology.json"))

from fastapi.testclient import TestClient  # noqa: E402

from app.config import Settings  # noqa: E402
from app.llm import GeminiKeyPool  # noqa: E402
from app.main import create_app  # noqa: E402
from app.security import mint_token  # noqa: E402
from app.supabase_client import SupabaseStore, hash_operator_credentials  # noqa: E402

TEST_OPERATOR_EMAIL = "operator@thermoguard.test"
TEST_OPERATOR_PASSWORD = "Test-Password-Only-1"
TEST_LOCAL_OPERATORS = {
    TEST_OPERATOR_EMAIL: {
        "email": TEST_OPERATOR_EMAIL,
        "password_hash": hash_operator_credentials(TEST_OPERATOR_EMAIL, TEST_OPERATOR_PASSWORD),
        "name": "Test Operator",
        "initials": "TO",
        "role": "Facility Engineer",
        "facility": "DC-01",
    }
}


@pytest.fixture()
def real_df() -> pd.DataFrame:
    return pd.read_csv(REAL_CSV)


@pytest.fixture()
def make_client(tmp_path: Path) -> Callable[..., TestClient]:
    """Build an app on the real CSV, or on a subset of its real rows, with optional config overrides."""

    def _make(
        rows: pd.DataFrame | None = None,
        overrides: dict | None = None,
        gemini: GeminiKeyPool | None = None,
        supabase: SupabaseStore | None = None,
        authenticated: bool = True,
        local_operators: dict | None = TEST_LOCAL_OPERATORS,
    ) -> TestClient:
        data_file = REAL_CSV
        if rows is not None:
            data_file = tmp_path / "ecodc_sample_server_data.csv"
            rows.to_csv(data_file, index=False)
        cfg_file = CONFIG
        if overrides:
            cfg = yaml.safe_load(CONFIG.read_text(encoding="utf-8"))
            for section, values in overrides.items():
                cfg[section].update(values)
            cfg_file = tmp_path / "config.yaml"
            cfg_file.write_text(yaml.safe_dump(cfg), encoding="utf-8")
        settings = Settings(
            data_file=data_file,
            config_file=cfg_file,
            topology_file=tmp_path / "no-topology.json",
            db_path=tmp_path / f"test-{len(list(tmp_path.glob('*.db')))}.db",
            cors_origins=["http://localhost:5173"],
        )
        # Never use real keys from .env in tests: default to an empty pool and local SQLite store.
        app = create_app(
            settings,
            gemini=gemini if gemini is not None else GeminiKeyPool(keys=[]),
            supabase=supabase if supabase is not None else SupabaseStore(),
            auth_secret="test-auth-secret-do-not-use-in-prod",
            local_operators=local_operators,
        )
        tc = TestClient(app)
        if authenticated:
            token = mint_token(
                {
                    "email": TEST_OPERATOR_EMAIL,
                    "name": "Test Operator",
                    "initials": "TO",
                    "role": "Facility Engineer",
                    "facility": "DC-01",
                },
                app.state.auth_secret,
                provider="local",
            )
            tc.headers["Authorization"] = f"Bearer {token}"
        return tc

    return _make


@pytest.fixture()
def client(make_client) -> TestClient:
    return make_client()
