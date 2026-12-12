"""THERMOGUARD API. Run with: uvicorn app.main:app --reload"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import DISCLAIMER, AppConfig, Settings
from .data_store import DataStore
from .ingest import FolderWatcher
from .routers import alerts, energy, heatmap, ingest, meta, optimization, overview, predictions, racks, stream

API_PREFIX = "/api/v1"


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the FastAPI app. The store is loaded immediately so tests can use it without a server."""
    settings = settings or Settings.from_env()
    logging.basicConfig(level=settings.log_level, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    config = AppConfig.load(settings.config_file, settings.topology_file)
    store = DataStore(settings, config)
    store.load()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        watcher = None
        if settings.watch_dir is not None:
            watcher = FolderWatcher(store, settings.watch_dir, settings.watch_interval_s)
            watcher.start()
        yield
        if watcher:
            watcher.stop()

    app = FastAPI(
        title="THERMOGUARD API",
        version="1.0.0",
        description=f"Thermal analytics served from {settings.data_source}. {DISCLAIMER}",
        docs_url="/docs",
        openapi_url=f"{API_PREFIX}/openapi.json",
        lifespan=lifespan,
    )
    app.state.store = store
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )
    for module in (meta, overview, racks, heatmap, predictions, optimization, energy, alerts, ingest, stream):
        app.include_router(module.router, prefix=API_PREFIX)
    return app


app = create_app()
