from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.core.rate_limit import get_redis
from app.database.connection import get_engine
from app.database.schema_check import missing_columns

router = APIRouter(tags=["health"])


@router.get("/health", summary="Liveness: the process is up")
async def health() -> dict:
    return {"data": {"status": "ok"}}


@router.get("/health/ready", summary="Readiness: database, schema and Redis are usable")
async def ready() -> JSONResponse:
    checks: dict[str, str] = {}
    try:
        engine = get_engine()
        async with engine.connect() as conn:
            await conn.execute(text("select 1"))
            has_vector = await conn.scalar(text("select count(*) from pg_available_extensions where name = 'vector'"))
        checks["database"] = "ok"
        checks["pgvector"] = "available" if has_vector else "missing"
        missing = await missing_columns(engine)
        checks["schema"] = "ok" if not missing else f"missing {len(missing)} column(s)"
    except Exception as exc:
        checks["database"] = f"error: {type(exc).__name__}"
    try:
        await get_redis().ping()
        checks["redis"] = "ok"
    except Exception as exc:
        checks["redis"] = f"error: {type(exc).__name__}"

    healthy = checks.get("database") == "ok" and checks.get("schema") == "ok" and checks.get("redis") == "ok"
    return JSONResponse({"data": {"status": "ready" if healthy else "degraded", "checks": checks}}, status_code=200 if healthy else 503)
