"""
AI infrastructure endpoints.

Ordinary users learn only whether AI features are connected. Provider names, models, usage and
test calls are visible to platform administrators only: vendor and model choices are internal.
"""

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import embeddings, llm
from app.core.audit import audit
from app.core.config import get_settings
from app.core.permissions import SessionUser
from app.core.security import current_user, require_permission
from app.database.connection import get_db
from app.database.models import AiUsageRecord

router = APIRouter(prefix="/ai", tags=["ai"])
platform_admin = require_permission("analytics:platform")


@router.get("/status", summary="Whether AI features are connected (details for administrators)")
async def status(user: SessionUser = Depends(current_user)) -> dict:
    s = get_settings()
    providers = llm.provider_status(s)
    active = next((p for p in providers if p["default"]), None)
    mode = "connected" if active and active["ready"] else "development"
    data: dict = {
        "mode": mode,
        "message": None if mode == "connected" else "Development mode: no language model is connected. Search, matching and analytics still use real data.",
    }
    if user.role in ("admin", "super_admin"):
        data.update({
            "providers": providers,
            "personalDataToProviders": s.ai_allow_personal_data_to_providers,
            "dailyTokenBudgetPerUser": s.ai_daily_token_budget_per_user,
            "embeddings": {
                "provider": s.embedding_provider,
                "model": s.local_embedding_model if s.embedding_provider == "local"
                else getattr(s, f"{s.embedding_provider}_embedding_model") or None,
                "dimensions": s.embedding_dimensions,
            },
        })
    return {"data": data}


@router.get("/providers/{provider}/models", summary="Models the configured key can use")
async def provider_models(provider: Literal["gemini", "xai", "openai"], _: SessionUser = Depends(platform_admin)) -> dict:
    client = llm.build_provider(provider, require_model=False)
    try:
        models = await client.list_models()
    finally:
        await client.aclose()
    return {"data": models, "meta": {"provider": provider, "count": len(models)}}


class TestPromptIn(BaseModel):
    provider: Literal["gemini", "xai", "openai"] | None = None


@router.post("/test-prompt", summary="Send a fixed, data-free prompt to check a provider end to end")
async def test_prompt(body: TestPromptIn, request: Request, user: SessionUser = Depends(platform_admin),
                      db: AsyncSession = Depends(get_db)) -> dict:
    result = await llm.chat(
        [llm.ChatMessage("system", "You are a connectivity check. Follow the instruction exactly."),
         llm.ChatMessage("user", "Reply with the single word OK.")],
        purpose="admin.test_prompt", user_id=user.id, contains_personal_data=False,
        provider=body.provider, max_tokens=16, temperature=0,
    )
    await audit(db, actor=user, action="ai.test_prompt", entity_type="ai_provider",
                metadata={"provider": result.provider, "model": result.model},
                ip=request.client.host if request.client else None)
    await db.commit()
    return {"data": {"provider": result.provider, "model": result.model, "reply": result.text.strip()[:200],
                     "inputTokens": result.input_tokens, "outputTokens": result.output_tokens, "latencyMs": result.latency_ms}}


EMBED_SAMPLES = (
    "Built REST APIs in Python with FastAPI and PostgreSQL.",
    "Developed backend web services using Python, FastAPI and a relational database.",
    "Managed retail store inventory and supervised weekend staff rotas.",
)


@router.post("/embeddings/test", summary="Embed three fixed sample sentences to check the embedding model")
async def embeddings_test(user: SessionUser = Depends(platform_admin)) -> dict:
    result = await embeddings.embed_texts(list(EMBED_SAMPLES), purpose="admin.embedding_test",
                                          user_id=user.id, contains_personal_data=False)
    a, b, c = result.vectors
    return {"data": {
        "provider": result.provider, "model": result.model, "dimensions": len(a),
        "latencyMs": result.latency_ms, "tokens": result.input_tokens,
        "similarity": {"relatedPair": round(embeddings.cosine(a, b), 4), "unrelatedPair": round(embeddings.cosine(a, c), 4)},
        "samples": list(EMBED_SAMPLES),
    }}


class UsageRow(BaseModel):
    operation: str
    provider: str
    model: str
    calls: int
    succeeded: int
    failed: int
    blocked: int
    input_tokens: int = Field(serialization_alias="inputTokens")
    output_tokens: int = Field(serialization_alias="outputTokens")
    avg_latency_ms: int = Field(serialization_alias="avgLatencyMs")
    cost_usd: float | None = Field(serialization_alias="costUsd")
    unpriced_calls: int = Field(serialization_alias="unpricedCalls")


@router.get("/usage", summary="Model usage by provider and model, from ai_usage_record")
async def usage(days: int = Query(30, ge=1, le=365), _: SessionUser = Depends(platform_admin),
                db: AsyncSession = Depends(get_db)) -> dict:
    since = datetime.now(UTC) - timedelta(days=days)
    ok = AiUsageRecord.status == "success"
    rows = await db.execute(
        select(
            AiUsageRecord.operation, AiUsageRecord.provider, AiUsageRecord.model,
            func.count(),
            func.count().filter(ok),
            func.count().filter(AiUsageRecord.status == "error"),
            func.count().filter(AiUsageRecord.status == "blocked"),
            func.coalesce(func.sum(AiUsageRecord.input_tokens), 0),
            func.coalesce(func.sum(AiUsageRecord.output_tokens), 0),
            func.coalesce(func.avg(case((ok, AiUsageRecord.latency_ms))), 0),
            func.sum(AiUsageRecord.cost_usd),
            func.count().filter(ok & AiUsageRecord.cost_usd.is_(None)),
        )
        .where(AiUsageRecord.created_at >= since)
        .group_by(AiUsageRecord.operation, AiUsageRecord.provider, AiUsageRecord.model)
        .order_by(func.count().desc())
    )
    data = [
        UsageRow(operation=r[0], provider=r[1], model=r[2], calls=r[3], succeeded=r[4], failed=r[5], blocked=r[6],
                 input_tokens=r[7], output_tokens=r[8], avg_latency_ms=round(float(r[9])),
                 cost_usd=float(r[10]) if r[10] is not None else None, unpriced_calls=r[11]).model_dump(by_alias=True)
        for r in rows
    ]
    return {"data": data, "meta": {"days": days, "since": since.isoformat()}}


@router.get("/worker", summary="Whether a background worker answers (administrators)")
async def worker(_: SessionUser = Depends(platform_admin)) -> dict:
    from app.workers.celery_app import celery

    replies = await asyncio.to_thread(lambda: celery.control.ping(timeout=1.0) or [])
    return {"data": {"workers": sorted(name for r in replies for name in r), "online": bool(replies)}}
