"""Supabase PostgREST & Auth client using httpx (zero extra dependencies)."""

from __future__ import annotations

import hashlib
import logging
import os
from typing import Any

import httpx

logger = logging.getLogger(__name__)


def hash_operator_credentials(email: str, password: str) -> str:
    """Compute SHA-256 hex digest of normalized email:password."""
    normalized = f"{email.strip().lower()}:{password.strip()}"
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


class SupabaseStore:
    """Thin PostgREST + GoTrue client for THERMOGUARD persistence and operator auth."""

    def __init__(
        self,
        url: str | None = None,
        service_role_key: str | None = None,
        anon_key: str | None = None,
        client: httpx.Client | None = None,
        timeout_s: float = 4.0,
    ) -> None:
        self.url = (url or "").strip().rstrip("/")
        self.service_role_key = (service_role_key or "").strip()
        self.anon_key = (anon_key or "").strip()
        self._owns_client = client is None
        self._client = client or httpx.Client(timeout=timeout_s)

    @classmethod
    def from_env(cls) -> "SupabaseStore":
        return cls(
            url=os.environ.get("SUPABASE_URL", ""),
            service_role_key=os.environ.get("SUPABASE_SERVICE_ROLE_KEY", ""),
            anon_key=os.environ.get("SUPABASE_ANON_KEY", ""),
        )

    @property
    def configured(self) -> bool:
        return bool(self.url and self.service_role_key)

    @property
    def auth_configured(self) -> bool:
        return bool(self.url and (self.anon_key or self.service_role_key))

    def _rest_headers(self, prefer: str | None = None) -> dict[str, str]:
        headers = {
            "apikey": self.service_role_key,
            "Content-Type": "application/json",
        }
        if not self.service_role_key.startswith("sb_secret_"):
            headers["Authorization"] = f"Bearer {self.service_role_key}"
        if prefer:
            headers["Prefer"] = prefer
        return headers

    def _request(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, str] | None = None,
        json_body: Any = None,
        prefer: str | None = None,
    ) -> Any:
        if not self.configured:
            return None
        try:
            res = self._client.request(
                method,
                f"{self.url}{path}",
                params=params,
                json=json_body,
                headers=self._rest_headers(prefer),
            )
            res.raise_for_status()
            return res.json() if res.content else None
        except Exception as exc:  # noqa: BLE001 - graceful fallback to local store
            logger.warning("Supabase request %s %s failed: %s", method, path, exc)
            return None

    # ------------------------------------------------------------------ settings
    def get_settings(self) -> dict[str, Any] | None:
        rows = self._request("GET", "/rest/v1/telemetry_settings", params={"id": "eq.1", "select": "*"})
        if not rows:
            return None
        row = rows[0]
        return {
            "thresholds": {"warning": float(row["warning_c"]), "critical": float(row["critical_c"])},
            "liveEnabled": bool(row["live_enabled"]),
            "refreshMs": int(row["refresh_ms"]),
        }

    def upsert_settings(self, warning_c: float, critical_c: float, live_enabled: bool, refresh_ms: int) -> bool:
        res = self._request(
            "POST",
            "/rest/v1/telemetry_settings",
            params={"on_conflict": "id"},
            json_body={
                "id": 1,
                "warning_c": warning_c,
                "critical_c": critical_c,
                "live_enabled": live_enabled,
                "refresh_ms": refresh_ms,
            },
            prefer="resolution=merge-duplicates,return=minimal",
        )
        return res is not None or self.configured

    # ------------------------------------------------------------------ recommendations
    def get_decisions(self) -> dict[str, str] | None:
        rows = self._request("GET", "/rest/v1/telemetry_rec_decisions", params={"select": "id,decision"})
        if rows is None:
            return None
        return {str(r["id"]): str(r["decision"]) for r in rows}

    def set_decision(self, rec_id: str, decision: str) -> None:
        if decision == "pending":
            self._request("DELETE", "/rest/v1/telemetry_rec_decisions", params={"id": f"eq.{rec_id}"})
        else:
            self._request(
                "POST",
                "/rest/v1/telemetry_rec_decisions",
                params={"on_conflict": "id"},
                json_body={"id": rec_id, "decision": decision},
                prefer="resolution=merge-duplicates,return=minimal",
            )

    def clear_decisions(self) -> None:
        self._request("DELETE", "/rest/v1/telemetry_rec_decisions", params={"id": "neq.__none__"})

    # ------------------------------------------------------------------ alerts
    def get_read_alerts(self) -> list[str] | None:
        rows = self._request("GET", "/rest/v1/telemetry_read_alerts", params={"select": "id"})
        if rows is None:
            return None
        return sorted(str(r["id"]) for r in rows)

    def mark_alerts_read(self, alert_ids: list[str]) -> None:
        if not alert_ids:
            return
        payload = [{"id": aid} for aid in dict.fromkeys(alert_ids)]
        self._request(
            "POST",
            "/rest/v1/telemetry_read_alerts",
            params={"on_conflict": "id"},
            json_body=payload,
            prefer="resolution=ignore-duplicates,return=minimal",
        )

    # ------------------------------------------------------------------ snapshots
    def insert_snapshots(self, date_key: str, racks: list[dict[str, Any]]) -> None:
        if not self.configured or not racks:
            return
        payload = [
            {
                "date_key": date_key,
                "rack_id": r["id"],
                "row_code": r["row"],
                "zone": r["zone"],
                "temperature_c": float(r["temp"]),
                "power_kw": float(r["power"]),
                "airflow_m_s": float(r["airflow"]),
                "status": r["status"],
            }
            for r in racks
        ]
        self._request(
            "POST",
            "/rest/v1/telemetry_snapshots",
            json_body=payload,
            prefer="return=minimal",
        )

    # ------------------------------------------------------------------ auth
    def authenticate_operator(self, email: str, password: str) -> dict[str, Any] | None:
        """Authenticate via Supabase Auth or public.operators table.

        Returns user profile dict on success, False-like sentinel? Wait:
        - Returns {"status": "ok", "user": ...} if authenticated
        - Returns {"status": "invalid"} if explicitly rejected
        - Returns None if Supabase auth is not configured/unavailable
        """
        key = email.strip().lower()
        pw = password.strip()
        if not self.auth_configured:
            return None

        # 1. Check Supabase operators table via PostgREST if service role key is set
        if self.configured:
            rows = self._request(
                "GET",
                "/rest/v1/operators",
                params={"email": f"eq.{key}", "select": "email,password_hash,name,initials,role,facility"},
            )
            if isinstance(rows, list) and rows:
                op = rows[0]
                if op.get("password_hash") == hash_operator_credentials(key, pw):
                    return {
                        "status": "ok",
                        "user": {
                            "email": op["email"],
                            "name": op["name"],
                            "initials": op["initials"],
                            "role": op["role"],
                            "facility": op.get("facility", "DC-01"),
                        },
                    }
                return {"status": "invalid", "source": "operators_table"}

        # 2. Try Supabase Auth password grant (/auth/v1/token?grant_type=password)
        api_key = self.anon_key or self.service_role_key
        try:
            res = self._client.post(
                f"{self.url}/auth/v1/token",
                params={"grant_type": "password"},
                json={"email": key, "password": pw},
                headers={"apikey": api_key, "Content-Type": "application/json"},
            )
            if res.status_code == 200:
                data = res.json()
                u = data.get("user") or {}
                meta = u.get("user_metadata") or {}
                name = str(meta.get("name") or key.split("@")[0].replace(".", " ").title())
                parts = [p[0].upper() for p in name.split() if p]
                initials = "".join(parts[:2]) or "OP"
                return {
                    "status": "ok",
                    "user": {
                        "email": u.get("email", key),
                        "name": name,
                        "initials": initials,
                        "role": str(meta.get("role") or "Facility Engineer"),
                        "facility": str(meta.get("facility") or "DC-01"),
                    },
                    "token": data.get("access_token"),
                }
            if res.status_code in (400, 401):
                return {"status": "invalid", "source": "auth"}
        except Exception as exc:  # noqa: BLE001
            logger.warning("Supabase Auth request failed: %s", exc)
        return None

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

