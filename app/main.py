"""THERMOGUARD API. Run with: uvicorn app.main:app --reload"""

from __future__ import annotations

import logging
import os
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import DISCLAIMER, AppConfig, Settings
from .data_store import DataStore
from .ingest import DataFileWatcher, FolderWatcher
from .llm import GeminiKeyPool, RequestLimiter
from .routers import airflow, alerts, assistant, auth, energy, heatmap, ingest, meta, optimization, overview, predictions, racks, settings as settings_router, stream
from .security import init_auth_state
from .supabase_client import SupabaseStore

API_PREFIX = "/api/v1"


def create_app(
    settings: Settings | None = None,
    gemini: GeminiKeyPool | None = None,
    supabase: SupabaseStore | None = None,
    *,
    auth_secret: str | None = None,
    local_operators: dict | None = None,
) -> FastAPI:
    """Build the FastAPI app. The store is loaded immediately so tests can use it without a server."""
    settings = settings or Settings.from_env()
    logging.basicConfig(level=settings.log_level, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    config = AppConfig.load(settings.config_file, settings.topology_file)
    sb = supabase if supabase is not None else SupabaseStore.from_env()
    store = DataStore(settings, config, supabase=sb)
    store.load()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        watchers: list = []
        if settings.watch_dir is not None:
            watchers.append(FolderWatcher(store, settings.watch_dir, settings.watch_interval_s))
        if settings.data_file_poll_s > 0:
            watchers.append(DataFileWatcher(store, settings.data_file_poll_s))
        for w in watchers:
            w.start()
        yield
        for w in watchers:
            w.stop()

    app = FastAPI(
        title="THERMOGUARD API",
        version="1.0.0",
        description=f"Thermal analytics served from {settings.data_source}. {DISCLAIMER}",
        docs_url="/docs",
        openapi_url=f"{API_PREFIX}/openapi.json",
        lifespan=lifespan,
    )
    app.state.store = store
    app.state.supabase = sb
    init_auth_state(app.state, auth_secret=auth_secret, local_operators=local_operators)
    app.state.gemini = gemini if gemini is not None else GeminiKeyPool.from_env()
    logging.getLogger("thermoguard").info(
        "Gemini assistant: %d API key(s) configured, model %s",
        len(app.state.gemini.keys), app.state.gemini.model,
    )
    app.state.assistant_limiter = RequestLimiter(int(os.environ.get("ASSISTANT_MAX_REQUESTS_PER_MIN", "20")))
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )
    for module in (meta, overview, racks, heatmap, predictions, optimization, energy, alerts, airflow, settings_router, ingest, stream, assistant, auth):
        app.include_router(module.router, prefix=API_PREFIX)
    return app


app = create_app()
