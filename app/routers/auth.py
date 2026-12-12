"""Operator authentication endpoints for the THERMOGUARD control room."""

from __future__ import annotations

import hashlib
import time

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(prefix="/auth", tags=["auth"])

OPERATORS: dict[str, dict[str, str]] = {
    "maya.okafor@thermoguard.io": {
        "password": "Thermo@2026",
        "name": "Maya Okafor",
        "initials": "MO",
        "role": "Facility Engineer",
        "facility": "DC-01",
    },
    "admin@thermoguard.io": {
        "password": "Admin@2026",
        "name": "System Admin",
        "initials": "SA",
        "role": "Operations Lead",
        "facility": "DC-01",
    },
}


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=120)
    password: str = Field(min_length=1, max_length=120)


@router.post("/login", summary="Authenticate a control room operator")
def login(body: LoginRequest):
    key = body.email.strip().lower()
    record = OPERATORS.get(key)
    pw = body.password.strip()
    if not record or (record["password"] != body.password and record["password"] != pw):
        raise HTTPException(status_code=401, detail="Invalid operator credentials")
    raw_token = f"{key}:{int(time.time() * 1000)}:thermoguard"
    token = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    return {
        "authenticated": True,
        "token": token,
        "user": {
            "email": key,
            "name": record["name"],
            "initials": record["initials"],
            "role": record["role"],
            "facility": record["facility"],
        },
    }

