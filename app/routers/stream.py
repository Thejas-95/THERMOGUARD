"""GET /stream: Server-Sent Events, emitted only when new real data has been ingested."""

from __future__ import annotations

import asyncio
import json
from typing import AsyncIterator

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from .. import services as svc
from ..data_store import DataStore

router = APIRouter(tags=["stream"])


@router.get("/stream", summary="SSE: one `data_ingested` event per successful ingest; no periodic ticks")
async def stream(request: Request, store: DataStore = Depends(svc.get_store)) -> StreamingResponse:
    queue = store.subscribe()
    keepalive = store.config.stream_keepalive_s

    async def events() -> AsyncIterator[str]:
        idle = 0.0
        try:
            while True:
                if await request.is_disconnected():
                    break
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=1.0)
                except asyncio.TimeoutError:
                    idle += 1.0
                    if keepalive > 0 and idle >= keepalive:
                        idle = 0.0
                        yield ": keepalive\n\n"  # SSE comment, not an event
                    continue
                idle = 0.0
                yield f"event: {event['event']}\ndata: {json.dumps(event)}\n\n"
        finally:
            store.unsubscribe(queue)

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})
