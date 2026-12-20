"""Talentra AI backend (FastAPI). Reached by browsers only through the Next.js /api/v1 rewrite."""

import asyncio
import re
import time
import uuid
from contextlib import asynccontextmanager

import asyncpg
from fastapi import APIRouter, Depends, FastAPI, Request
from sqlalchemy.exc import DBAPIError

from app.api.v1 import agents, ai, ai_operations, documents, health, kairi, match, me, pipelines, rag, recruitment, workforce
from app.core.config import get_settings
from app.core.errors import install_error_handlers
from app.core.logging import configure_logging, get_logger, request_id_var, user_id_var
from app.core.rate_limit import close_redis, rate_limit
from app.database.connection import dispose_engine, get_engine
from app.database.schema_check import assert_schema_compatible

log = get_logger("talentra.http")
_REQUEST_ID = re.compile(r"^[A-Za-z0-9._-]{8,64}$")


async def _wait_for_database(attempts: int = 30, delay: float = 2.0) -> None:
    """Checks the schema, retrying while the database is still starting (e.g. after Docker restarts every
    container at once). A schema mismatch is not retried: it fails start-up straight away."""
    for attempt in range(1, attempts + 1):
        try:
            await assert_schema_compatible(get_engine())
            return
        except (OSError, DBAPIError, asyncpg.PostgresError) as exc:
            if attempt == attempts:
                raise
            log.warning("database not ready, retrying", extra={"fields": {"attempt": attempt, "error": type(exc).__name__}})
            await asyncio.sleep(delay)


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings = get_settings()
    configure_logging(settings.log_level)
    # Refuse to start against a schema that lacks columns we depend on.
    await _wait_for_database()
    log.info("backend started", extra={"fields": {"environment": settings.environment}})
    warmup = None
    if settings.environment != "test":
        from app.ai.warmup import warm_local_models

        warmup = asyncio.create_task(asyncio.to_thread(warm_local_models))  # does not delay start-up
    yield
    if warmup is not None and not warmup.done():
        warmup.cancel()
    await dispose_engine()
    await close_redis()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Talentra AI Backend",
        version="0.3.0",
        summary="Intelligence services for Talentra: agents, retrieval, matching, data pipelines, workforce intelligence.",
        lifespan=lifespan,
        docs_url=None if settings.is_production else "/api/v1/docs",
        redoc_url=None,
        openapi_url=None if settings.is_production else "/api/v1/openapi.json",
    )
    install_error_handlers(app)

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        incoming = request.headers.get("x-request-id", "")
        rid = incoming if _REQUEST_ID.match(incoming) else uuid.uuid4().hex
        request_id_var.set(rid)
        user_id_var.set(None)
        started = time.perf_counter()
        response = await call_next(request)
        elapsed_ms = round((time.perf_counter() - started) * 1000, 1)
        response.headers["X-Request-ID"] = rid
        # no-transform keeps proxies (the Next.js rewrite) from compressing, and so buffering, live streams.
        streaming = response.headers.get("content-type", "").startswith("text/event-stream")
        response.headers["Cache-Control"] = "no-store, no-transform" if streaming else "no-store"
        log.info(
            "request",
            extra={"fields": {"method": request.method, "path": request.url.path, "status": response.status_code, "ms": elapsed_ms}},
        )
        return response

    v1 = APIRouter(prefix="/api/v1")
    v1.include_router(health.router)
    scoped = APIRouter(dependencies=[Depends(rate_limit)])
    scoped.include_router(me.router)
    scoped.include_router(recruitment.router)
    scoped.include_router(ai.router)
    scoped.include_router(documents.router)
    scoped.include_router(rag.router)
    scoped.include_router(match.router)
    scoped.include_router(agents.router)
    scoped.include_router(pipelines.router)
    scoped.include_router(workforce.router)
    scoped.include_router(ai_operations.router)
    scoped.include_router(kairi.router)
    v1.include_router(scoped)
    app.include_router(v1)
    return app


app = create_app()
