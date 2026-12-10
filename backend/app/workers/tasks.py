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


@celery.task(name="talentra.rag.ingest_document", bind=True, max_retries=3, acks_late=True)
def ingest_document_task(self, document_id: str, force: bool = False) -> dict:
    """Parses, chunks, embeds and stores one document. Rejected files fail without retrying;
    unexpected errors (database or model hiccups) retry with backoff."""
    from uuid import UUID

    from app.rag.ingestion import ingest_document

    try:
        return run_async(lambda: ingest_document(UUID(document_id), force=force))
    except LookupError:
        log.warning("ingestion skipped: document no longer exists", extra={"fields": {"document_id": document_id}})
        return {"status": "missing", "documentId": document_id}
    except Exception as exc:
        raise self.retry(exc=exc, countdown=min(300, 15 * 2 ** self.request.retries)) from exc


@celery.task(name="talentra.rag.sync_index", bind=True, max_retries=0)
def sync_index_task(self, limit: int = 200) -> dict:
    """Indexes candidate profiles and jobs that are new or changed; removes deleted jobs. Idempotent."""
    from app.rag.indexing import sync_index

    return run_async(lambda: sync_index(limit))


@celery.task(name="talentra.rag.index_source", bind=True, max_retries=3, acks_late=True)
def index_source_task(self, kind: str, source_id: str, force: bool = False) -> dict:
    from uuid import UUID

    from app.rag.indexing import index_source

    try:
        return run_async(lambda: index_source(kind, UUID(source_id), force=force))  # type: ignore[arg-type]
    except Exception as exc:
        raise self.retry(exc=exc, countdown=min(300, 15 * 2 ** self.request.retries)) from exc


@celery.task(name="talentra.rag.run_evaluation", bind=True, max_retries=0)
def run_evaluation_task(self, run_by_id: str | None = None, k: int = 5) -> dict:
    from uuid import UUID

    from app.rag.evaluation import run_evaluation

    eval_id = run_async(lambda: run_evaluation(run_by_id=UUID(run_by_id) if run_by_id else None, k=k))
    return {"evaluationId": str(eval_id)}


@celery.task(name="talentra.match.sync", bind=True, max_retries=0)
def match_sync_task(self, limit: int = 50) -> dict:
    """Scores applicants whose match is missing or older than its inputs. Idempotent."""
    from app.matching.service import sync_matches

    return run_async(lambda: sync_matches(limit))


@celery.task(name="talentra.match.score_job", bind=True, max_retries=3, acks_late=True)
def match_score_job_task(self, job_id: str, force: bool = False) -> dict:
    from uuid import UUID

    from app.matching.service import score_job

    try:
        return run_async(lambda: score_job(UUID(job_id), force=force))
    except Exception as exc:
        raise self.retry(exc=exc, countdown=min(300, 15 * 2 ** self.request.retries)) from exc


@celery.task(name="talentra.agents.run", bind=True, max_retries=0, acks_late=True)
def agent_run_task(self, execution_id: str) -> dict:
    """Runs (or resumes) one agent execution. Claiming is atomic, so a duplicate delivery is skipped."""
    from uuid import UUID

    from app.agents.service import run_execution

    return {"status": run_async(lambda: run_execution(UUID(execution_id)))}


@celery.task(name="talentra.pipelines.run_due", bind=True, max_retries=0)
def pipelines_run_due_task(self) -> dict:
    """Runs pipelines whose interval has passed. Each pipeline holds a lock, so overlapping ticks skip."""
    from app.data_engineering.service import run_due

    return run_async(run_due)


@celery.task(name="talentra.pipelines.run", bind=True, max_retries=0)
def pipelines_run_task(self, codes: list[str], full: bool = False, user_id: str | None = None) -> dict:
    from uuid import UUID

    from app.data_engineering.service import check_codes, run_now

    return run_async(lambda: run_now(check_codes(codes), full, UUID(user_id) if user_id else None))



@celery.task(name="talentra.ai.health_check", bind=True, max_retries=0)
def ai_health_check_task(self) -> dict:
    """Checks each routable provider with a fixed, data-free prompt (only when scheduled by config)."""
    async def run() -> dict:
        from app.ai import llm, operations
        from app.database.connection import sessionmaker

        out = {}
        async with sessionmaker()() as db:
            for route in await llm.routes():
                out[route.provider] = (await operations.check_provider(db, route.provider, trigger="schedule", user_id=None))["ok"]
            await db.commit()
        return out

    return run_async(run)
