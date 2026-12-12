"""Token minting, verification, and FastAPI bearer authentication dependencies."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
from typing import Any

from fastapi import HTTPException, Request

from .supabase_client import SupabaseStore, hash_operator_credentials

TOKEN_PREFIX = "tg1."
DEFAULT_TOKEN_TTL_S = 86400  # 24 hours
_SUPABASE_USER_CACHE_TTL_S = 300.0


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(text: str) -> bytes:
    padding = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + padding)


def mint_token(user: dict[str, Any], secret: str, *, provider: str, ttl_s: int = DEFAULT_TOKEN_TTL_S) -> str:
    """Create a signed, expiring bearer token (tg1.<payload>.<hmac_sha256>)."""
    now = int(time.time())
    payload = {
        "sub": user["email"],
        "name": user.get("name", ""),
        "initials": user.get("initials", "OP"),
        "role": user.get("role", "Operator"),
        "facility": user.get("facility", "DC-01"),
        "provider": provider,
        "iat": now,
        "exp": now + ttl_s,
    }
    encoded = _b64url_encode(json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8"))
    sig = hmac.new(secret.encode("utf-8"), encoded.encode("ascii"), hashlib.sha256).digest()
    return f"{TOKEN_PREFIX}{encoded}.{_b64url_encode(sig)}"


def verify_signed_token(token: str, secret: str) -> dict[str, Any] | None:
    """Verify an HMAC-signed tg1 token; returns claims dict or None if invalid/expired."""
    if not token.startswith(TOKEN_PREFIX):
        return None
    rest = token[len(TOKEN_PREFIX):]
    if "." not in rest:
        return None
    encoded, sig_b64 = rest.split(".", 1)
    expected_sig = _b64url_encode(
        hmac.new(secret.encode("utf-8"), encoded.encode("ascii"), hashlib.sha256).digest()
    )
    if not hmac.compare_digest(sig_b64, expected_sig):
        return None
    try:
        claims = json.loads(_b64url_decode(encoded).decode("utf-8"))
    except Exception:
        return None
    if not isinstance(claims, dict) or int(claims.get("exp", 0)) <= int(time.time()):
        return None
    return claims


def load_env_operators() -> dict[str, dict[str, Any]]:
    """Parse optional server-only operator records from THERMOGUARD_OPERATORS_JSON.

    Never hardcodes credentials in source code. Each entry may provide `password_hash`
    (SHA-256 of normalized `email:password`) or `password` (server-side env only).
    """
    raw = os.environ.get("THERMOGUARD_OPERATORS_JSON", "").strip()
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        return {}
    entries: list[tuple[str, dict[str, Any]]] = []
    if isinstance(parsed, dict):
        entries = [(str(k), v) for k, v in parsed.items() if isinstance(v, dict)]
    elif isinstance(parsed, list):
        entries = [(str(item.get("email", "")), item) for item in parsed if isinstance(item, dict)]
    out: dict[str, dict[str, Any]] = {}
    for email_raw, rec in entries:
        email = email_raw.strip().lower()
        if not email:
            continue
        pw_hash = str(rec.get("password_hash") or "").strip().lower()
        if not pw_hash and rec.get("password"):
            pw_hash = hash_operator_credentials(email, str(rec["password"]))
        if not pw_hash:
            continue
        name = str(rec.get("name") or email.split("@")[0].replace(".", " ").title())
        initials = str(rec.get("initials") or "".join(p[0].upper() for p in name.split() if p)[:2] or "OP")
        out[email] = {
            "email": email,
            "password_hash": pw_hash,
            "name": name,
            "initials": initials,
            "role": str(rec.get("role") or "Facility Engineer"),
            "facility": str(rec.get("facility") or "DC-01"),
        }
    return out


def verify_env_operator(operators: dict[str, dict[str, Any]], email: str, password: str) -> dict[str, Any] | None:
    """Verify email/password against env-configured operators using constant-time digest comparison."""
    key = email.strip().lower()
    record = operators.get(key)
    if not record:
        return None
    candidate = hash_operator_credentials(key, password)
    if not hmac.compare_digest(candidate, record["password_hash"]):
        return None
    return {
        "email": record["email"],
        "name": record["name"],
        "initials": record["initials"],
        "role": record["role"],
        "facility": record["facility"],
    }


def init_auth_state(app_state: Any, auth_secret: str | None = None, local_operators: dict[str, dict[str, Any]] | None = None) -> None:
    app_state.auth_secret = auth_secret or os.environ.get("AUTH_SECRET", "").strip() or _b64url_encode(os.urandom(32))
    app_state.local_operators = local_operators if local_operators is not None else load_env_operators()
    app_state.verified_supabase_tokens = {}


def _unauthorized(detail: str = "Authentication required") -> HTTPException:
    return HTTPException(status_code=401, detail=detail, headers={"WWW-Authenticate": "Bearer"})


def require_operator(request: Request) -> dict[str, Any]:
    """Validate Authorization: Bearer <token> against app HMAC secret or Supabase Auth."""
    header = request.headers.get("Authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise _unauthorized()
    token = token.strip()

    secret: str = request.app.state.auth_secret
    claims = verify_signed_token(token, secret)
    if claims is not None:
        return {
            "user": {
                "email": claims["sub"],
                "name": claims.get("name", ""),
                "initials": claims.get("initials", "OP"),
                "role": claims.get("role", "Operator"),
                "facility": claims.get("facility", "DC-01"),
            },
            "provider": claims.get("provider", "local"),
        }

    supabase: SupabaseStore | None = getattr(request.app.state, "supabase", None)
    if supabase is not None and supabase.auth_configured:
        cache: dict[str, tuple[float, dict[str, Any]]] = getattr(request.app.state, "verified_supabase_tokens", {})
        digest = hashlib.sha256(token.encode("utf-8")).hexdigest()
        now = time.time()
        cached = cache.get(digest)
        if cached and cached[0] > now:
            return cached[1]
        user = supabase.get_user(token)
        if user is not None:
            result = {"user": user, "provider": "supabase"}
            cache[digest] = (now + _SUPABASE_USER_CACHE_TTL_S, result)
            return result

    raise _unauthorized("Invalid or expired operator token")
