"""Operator authentication endpoints for the THERMOGUARD control room."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from ..security import mint_token, require_operator, verify_env_operator
from ..supabase_client import SupabaseStore

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=120)
    password: str = Field(min_length=1, max_length=120)


@router.get("/me", summary="Return the currently authenticated operator profile")
def me(operator: dict = Depends(require_operator)):
    return {"authenticated": True, **operator}


@router.post("/login", summary="Authenticate a control room operator")
def login(body: LoginRequest, request: Request):
    key = body.email.strip().lower()
    pw = body.password.strip()

    supabase: SupabaseStore | None = getattr(request.app.state, "supabase", None)
    local_operators: dict = getattr(request.app.state, "local_operators", {})

    if supabase is not None and supabase.auth_configured:
        sb_result = supabase.authenticate_operator(key, pw)
        if sb_result is not None:
            if sb_result["status"] == "ok":
                user = sb_result["user"]
                token = sb_result.get("token") or mint_token(user, request.app.state.auth_secret, provider="supabase")
                return {
                    "authenticated": True,
                    "token": token,
                    "user": user,
                    "provider": "supabase",
                }
            raise HTTPException(status_code=401, detail="Invalid operator credentials")

    if not local_operators:
        if supabase is None or not supabase.auth_configured:
            raise HTTPException(
                status_code=503,
                detail="Authentication is not configured on the server. Configure Supabase or THERMOGUARD_OPERATORS_JSON.",
            )
        raise HTTPException(status_code=401, detail="Invalid operator credentials")

    user = verify_env_operator(local_operators, key, pw)
    if user is None:
        raise HTTPException(status_code=401, detail="Invalid operator credentials")
    token = mint_token(user, request.app.state.auth_secret, provider="local")
    return {
        "authenticated": True,
        "token": token,
        "user": user,
        "provider": "local",
    }
