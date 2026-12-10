"""
AI operations (AI-10): usage, costs, latency, errors, request history, provider routing and health.

Reading needs platform analytics (administrators). Changing provider routing or prices affects
spend, so it needs billing:manage_all (super administrators). Every change is audited.
"""

from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import operations
from app.core.audit import audit
from app.core.permissions import SessionUser
from app.core.security import require_permission
from app.database.connection import get_db

router = APIRouter(prefix="/ai-operations", tags=["ai operations"])
reader = require_permission("analytics:platform")
owner = require_permission("billing:manage_all")
Provider = Literal["gemini", "xai", "openai"]
Days = Query(30, ge=1, le=365)


def _ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.get("/overview", summary="Totals, error rate, latency percentiles and spend")
async def overview(days: int = Days, _: SessionUser = Depends(reader), db: AsyncSession = Depends(get_db)) -> dict:
    return {"data": await operations.overview(db, days)}


@router.get("/usage", summary="Calls, tokens and cost per day")
async def usage(days: int = Days, _: SessionUser = Depends(reader), db: AsyncSession = Depends(get_db)) -> dict:
    return {"data": await operations.daily(db, days)}


@router.get("/costs", summary="Cost by provider, model and purpose")
async def costs(days: int = Days, _: SessionUser = Depends(reader), db: AsyncSession = Depends(get_db)) -> dict:
    return {"data": await operations.costs(db, days)}


@router.get("/latency", summary="Latency percentiles by provider, model and operation")
async def latency(days: int = Days, _: SessionUser = Depends(reader), db: AsyncSession = Depends(get_db)) -> dict:
    return {"data": await operations.latency(db, days)}


@router.get("/errors", summary="Failed and refused calls by provider and reason")
async def errors(days: int = Days, _: SessionUser = Depends(reader), db: AsyncSession = Depends(get_db)) -> dict:
    return {"data": await operations.errors(db, days)}


@router.get("/requests", summary="Request history (metadata only, never prompt or answer text)")
async def requests(limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
                   provider: str | None = Query(None, max_length=30),
                   status: Literal["success", "error", "blocked"] | None = None,
                   operation: Literal["chat", "embedding"] | None = None,
                   purpose: str | None = Query(None, max_length=60),
                   _: SessionUser = Depends(reader), db: AsyncSession = Depends(get_db)) -> dict:
    return {"data": await operations.requests(db, limit=limit, offset=offset, provider=provider, status=status,
                                              operation=operation, purpose=purpose)}


@router.get("/providers", summary="Provider routing, configuration state and health")
async def providers(_: SessionUser = Depends(reader), db: AsyncSession = Depends(get_db)) -> dict:
    return {"data": await operations.providers(db)}


class ProviderChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    isEnabled: bool | None = None
    model: str | None = Field(None, max_length=120)
    priority: int | None = Field(None, ge=1, le=3)
    supportsStructuredOutput: bool | None = None
    inputPricePerMtokUsd: float | None = Field(None, ge=0, le=10_000)
    outputPricePerMtokUsd: float | None = Field(None, ge=0, le=10_000)


@router.patch("/providers/{provider}", summary="Change a provider's routing, model or prices (super administrators)")
async def change_provider(provider: Provider, body: ProviderChange, request: Request, user: SessionUser = Depends(owner),
                          db: AsyncSession = Depends(get_db)) -> dict:
    changes = body.model_dump(exclude_unset=True)
    row = await operations.update_provider(db, provider, changes, user.id)
    await audit(db, actor=user, action="ai.provider_update", entity_type="ai_provider_config", metadata={"provider": provider, **changes},
                ip=_ip(request))
    await db.commit()
    return {"data": operations._config_json(row)}


@router.post("/providers/{provider}/check", summary="Send a fixed, data-free prompt and record the result")
async def check(provider: Provider, request: Request, user: SessionUser = Depends(reader), db: AsyncSession = Depends(get_db)) -> dict:
    result = await operations.check_provider(db, provider, trigger="manual", user_id=user.id)
    await audit(db, actor=user, action="ai.provider_check", entity_type="ai_provider_config",
                metadata={"provider": provider, "ok": result["ok"], "errorCode": result["errorCode"]}, ip=_ip(request))
    await db.commit()
    return {"data": result}
