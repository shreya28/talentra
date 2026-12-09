"""
Celery tasks. Each task runs its async body in a fresh event loop and disposes the database engine
afterwards, so pooled connections never outlive the loop they were created on.
"""

import asyncio
import socket
from collections.abc import Awaitable, Callable
from typing import TypeVar

from sqlalchemy import text

from app.core.config import get_settings
from app.core.logging import configure_logging, get_logger
from app.database.connection import dispose_engine, get_engine
from app.workers.celery_app import celery

configure_logging(get_settings().log_level)
log = get_logger("talentra.worker")
R = TypeVar("R")


def run_async(fn: Callable[[], Awaitable[R]]) -> R:
    async def wrapper() -> R:
        try:
            return await fn()
        finally:
            await dispose_engine()

    return asyncio.run(wrapper())


@celery.task(name="talentra.system.ping")
def ping() -> dict:
    """Proves the worker can reach the database. Used by readiness checks and tests."""

    async def body() -> dict:
        async with get_engine().connect() as conn:
            migrations = await conn.scalar(text("select count(*) from _prisma_migrations where finished_at is not null"))
        return {"worker": socket.gethostname(), "database": "ok", "migrations": int(migrations or 0)}

    return run_async(body)


@celery.task(name="talentra.ai.embed_texts", autoretry_for=(ConnectionError,), retry_backoff=True, max_retries=3)
def embed_texts_task(texts: list[str], purpose: str, contains_personal_data: bool) -> dict:
    """Embeds texts in the background and reports the shape (vectors stay server-side)."""
    from app.ai.embeddings import embed_texts

    async def body() -> dict:
        result = await embed_texts(texts, purpose=purpose, user_id=None, contains_personal_data=contains_personal_data)
        return {"provider": result.provider, "model": result.model, "count": len(result.vectors),
                "dimensions": len(result.vectors[0]), "tokens": result.input_tokens, "latencyMs": result.latency_ms}

    return run_async(body)
