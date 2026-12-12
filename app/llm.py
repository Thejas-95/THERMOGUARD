"""Gemini client with a pool of API keys and automatic failover.

Keys come from the environment only (never from the frontend or git):
    GEMINI_API_KEYS=key1,key2,key3,key4,key5        (comma-separated), and/or
    GEMINI_API_KEY_1 ... GEMINI_API_KEY_N           (numbered)

The pool keeps using the current key until it fails. When a key hits its rate limit or quota
(HTTP 429 / RESOURCE_EXHAUSTED), is rejected (400 API_KEY_INVALID, 401, 403), or the service
returns 5xx, that key is put on cooldown and the same request is retried with the next key.
Only when every key is cooling down does the call fail, with the time the earliest key frees up.
Key order is deterministic (round-robin); keys are never logged, only a masked suffix.
"""

from __future__ import annotations

import logging
import os
import re
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Any, Callable

import httpx

logger = logging.getLogger(__name__)

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


def load_keys_from_env() -> list[str]:
    """Collect keys from GEMINI_API_KEYS and GEMINI_API_KEY_<n>, de-duplicated, order preserved."""
    keys: list[str] = []
    raw = os.environ.get("GEMINI_API_KEYS", "")
    keys += [k.strip() for k in raw.split(",") if k.strip()]
    numbered = sorted(
        ((int(m.group(1)), v.strip()) for k, v in os.environ.items() if (m := re.fullmatch(r"GEMINI_API_KEY_(\d+)", k)) and v.strip()),
    )
    keys += [v for _, v in numbered]
    single = os.environ.get("GEMINI_API_KEY", "").strip()
    if single:
        keys.append(single)
    seen: set[str] = set()
    return [k for k in keys if not (k in seen or seen.add(k))]


def mask(key: str) -> str:
    return f"…{key[-4:]}" if len(key) >= 8 else "…"


class AssistantUnavailable(Exception):
    """No key could serve the request."""

    def __init__(self, reason: str, retry_after_s: float | None = None) -> None:
        super().__init__(reason)
        self.reason = reason
        self.retry_after_s = retry_after_s


@dataclass
class KeyState:
    key: str
    slot: int
    cooldown_until: float = 0.0
    last_error: str | None = None
    requests: int = 0
    failures: int = 0

    def available(self, now: float) -> bool:
        return now >= self.cooldown_until


@dataclass
class GeminiKeyPool:
    """Thread-safe pool of Gemini keys with failover and per-key cooldown."""

    keys: list[str]
    model: str = "gemini-2.5-flash"
    rate_limit_cooldown_s: float = 60.0
    daily_quota_cooldown_s: float = 3600.0
    invalid_key_cooldown_s: float = 6 * 3600.0
    server_error_cooldown_s: float = 15.0
    timeout_s: float = 45.0
    transport: httpx.BaseTransport | None = None
    clock: Callable[[], float] = time.monotonic
    _states: list[KeyState] = field(init=False)
    _current: int = field(init=False, default=0)
    _lock: threading.Lock = field(init=False, default_factory=threading.Lock)

    def __post_init__(self) -> None:
        self._states = [KeyState(key=k, slot=i + 1) for i, k in enumerate(self.keys)]

    @classmethod
    def from_env(cls) -> "GeminiKeyPool":
        return cls(
            keys=load_keys_from_env(),
            model=os.environ.get("GEMINI_MODEL", "gemini-2.5-flash"),
            rate_limit_cooldown_s=float(os.environ.get("GEMINI_RATE_LIMIT_COOLDOWN_S", "60")),
            daily_quota_cooldown_s=float(os.environ.get("GEMINI_DAILY_QUOTA_COOLDOWN_S", "3600")),
        )

    @property
    def configured(self) -> bool:
        return bool(self._states)

    def status(self) -> list[dict[str, Any]]:
        now = self.clock()
        with self._lock:
            return [
                {
                    "slot": s.slot,
                    "key": mask(s.key),
                    "available": s.available(now),
                    "cooldown_remaining_s": max(0.0, round(s.cooldown_until - now, 1)),
                    "requests": s.requests,
                    "failures": s.failures,
                    "last_error": s.last_error,
                    "active": i == self._current,
                }
                for i, s in enumerate(self._states)
            ]

    def _order(self, now: float) -> list[KeyState]:
        """Current key first, then the rest in round-robin order; only keys not cooling down."""
        n = len(self._states)
        ordered = [self._states[(self._current + i) % n] for i in range(n)]
        return [s for s in ordered if s.available(now)]

    def _cooldown_for(self, status: int, body: dict[str, Any] | str) -> tuple[float, str]:
        text = body if isinstance(body, str) else str(body)
        if status == 429 or "RESOURCE_EXHAUSTED" in text:
            if re.search(r"PerDay|per day|daily", text, re.I):
                return self.daily_quota_cooldown_s, "daily quota exhausted"
            m = re.search(r'"retryDelay":\s*"(\d+(?:\.\d+)?)s"', text) or re.search(r"retryDelay'?:\s*'(\d+(?:\.\d+)?)s'", text)
            delay = float(m.group(1)) if m else self.rate_limit_cooldown_s
            return max(delay, 1.0), "rate limit reached"
        if status in (401, 403) or "API_KEY_INVALID" in text or "PERMISSION_DENIED" in text:
            return self.invalid_key_cooldown_s, "key rejected (invalid or not permitted)"
        return self.server_error_cooldown_s, f"Gemini returned HTTP {status}"

    def generate(self, system_prompt: str, user_prompt: str, temperature: float = 0.2) -> dict[str, Any]:
        """Call Gemini, failing over across keys. Returns {"text", "model", "key_slot", "attempts"}."""
        if not self.configured:
            raise AssistantUnavailable("assistant_not_configured: set GEMINI_API_KEYS on the server")
        payload = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {"temperature": temperature, "maxOutputTokens": 1024},
        }
        url = GEMINI_URL.format(model=self.model)
        with self._lock:
            candidates = self._order(self.clock())
        attempts: list[dict[str, Any]] = []
        with httpx.Client(timeout=self.timeout_s, transport=self.transport) as client:
            for state in candidates:
                try:
                    resp = client.post(url, json=payload, headers={"x-goog-api-key": state.key})
                except httpx.HTTPError as exc:
                    self._fail(state, self.server_error_cooldown_s, f"network error: {type(exc).__name__}")
                    attempts.append({"slot": state.slot, "error": "network error"})
                    continue
                if resp.status_code == 200:
                    data = resp.json()
                    text = _extract_text(data)
                    with self._lock:
                        state.requests += 1
                        state.last_error = None
                        self._current = state.slot - 1
                    if text is None:
                        reason = (data.get("promptFeedback") or {}).get("blockReason") or "empty response"
                        raise AssistantUnavailable(f"gemini_no_answer: {reason}")
                    attempts.append({"slot": state.slot, "ok": True})
                    return {"text": text, "model": self.model, "key_slot": state.slot, "attempts": attempts}
                try:
                    body: dict[str, Any] | str = resp.json()
                except ValueError:
                    body = resp.text
                if resp.status_code == 400 and "API_KEY_INVALID" not in str(body):
                    # A malformed request fails the same way on every key: do not burn the pool.
                    raise AssistantUnavailable(f"gemini_bad_request: {str(body)[:300]}")
                cooldown, why = self._cooldown_for(resp.status_code, body)
                self._fail(state, cooldown, why)
                attempts.append({"slot": state.slot, "error": why})
                logger.warning("Gemini key slot %d (%s): %s; cooling down %.0fs, trying next key", state.slot, mask(state.key), why, cooldown)
        now = self.clock()
        with self._lock:
            waits = [s.cooldown_until - now for s in self._states]
        retry = max(0.0, min(waits)) if waits else None
        raise AssistantUnavailable(
            f"all_keys_unavailable: every Gemini key is rate-limited or rejected ({len(attempts)} tried)", retry
        )

    def _fail(self, state: KeyState, cooldown: float, why: str) -> None:
        with self._lock:
            state.cooldown_until = self.clock() + cooldown
            state.failures += 1
            state.last_error = why
            # Advance the sticky pointer past the failed key.
            if self._current == state.slot - 1:
                self._current = state.slot % len(self._states)


def _extract_text(data: dict[str, Any]) -> str | None:
    for cand in data.get("candidates") or []:
        parts = (cand.get("content") or {}).get("parts") or []
        text = "".join(p.get("text", "") for p in parts).strip()
        if text:
            return text
    return None


class RequestLimiter:
    """Sliding-window limit on assistant calls per process, to protect the key quotas."""

    def __init__(self, max_per_minute: int, clock: Callable[[], float] = time.monotonic) -> None:
        self.max = max_per_minute
        self.clock = clock
        self._hits: deque[float] = deque()
        self._lock = threading.Lock()

    def allow(self) -> bool:
        now = self.clock()
        with self._lock:
            while self._hits and now - self._hits[0] > 60:
                self._hits.popleft()
            if len(self._hits) >= self.max:
                return False
            self._hits.append(now)
            return True
