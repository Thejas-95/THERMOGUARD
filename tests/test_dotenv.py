"""The .env loader must cope with files written by Windows editors and PowerShell."""
from __future__ import annotations

import os

import pytest

from app.config import _load_dotenv, _parse_dotenv_line
from app.llm import load_keys_from_env

BODY = (
    "# comment\n"
    "export TG_TEST_A=plain\n"
    'TG_TEST_B="quoted # not a comment"\n'
    "TG_TEST_C=value # trailing comment\n"
    "GEMINI_API_KEYS=key-one, key-two ,key-three\n"
    "GEMINI_API_KEY_4=key-four\n"
)


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch):
    for k in list(os.environ):
        if k.startswith(("TG_TEST_", "GEMINI_API_KEY")):
            monkeypatch.delenv(k, raising=False)
    yield
    for k in list(os.environ):
        if k.startswith(("TG_TEST_", "GEMINI_API_KEY")):
            monkeypatch.delenv(k, raising=False)


@pytest.mark.parametrize("encoding", ["utf-8", "utf-8-sig", "utf-16"])
def test_dotenv_encodings(tmp_path, encoding) -> None:
    path = tmp_path / ".env"
    path.write_text(BODY, encoding=encoding)
    _load_dotenv(path)
    assert os.environ["TG_TEST_A"] == "plain"
    assert os.environ["TG_TEST_B"] == "quoted # not a comment"
    assert os.environ["TG_TEST_C"] == "value"
    assert load_keys_from_env() == ["key-one", "key-two", "key-three", "key-four"]


def test_real_environment_wins_but_empty_is_filled(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("TG_TEST_A", "from-shell")
    monkeypatch.setenv("TG_TEST_C", "")
    path = tmp_path / ".env"
    path.write_text(BODY, encoding="utf-8")
    _load_dotenv(path)
    assert os.environ["TG_TEST_A"] == "from-shell"
    assert os.environ["TG_TEST_C"] == "value"


def test_parse_ignores_junk() -> None:
    assert _parse_dotenv_line("no equals sign") is None
    assert _parse_dotenv_line("   ") is None
    assert _parse_dotenv_line("=nokey") is None
    assert _parse_dotenv_line("URL=http://x/#frag") == ("URL", "http://x/#frag")
