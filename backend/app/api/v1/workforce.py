"""
Workforce intelligence (AI-09): read-only aggregates from the analytics warehouse.
Platform admins may pass organisationId; everyone else is limited to their own organisation.
"""

from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import SessionUser
from app.core.security import current_user
from app.database.connection import get_db
from app.workforce import service

router = APIRouter(prefix="/workforce", tags=["workforce intelligence"])
OrgParam = Query(None, alias="organisationId", description="Platform admins only: limit to one organisation.")


@router.get("/insights", summary="Funnel, hiring performance and progression estimates")
async def insights(days: int = Query(180, ge=30, le=730), organisation_id: UUID | None = OrgParam,
                   user: SessionUser = Depends(current_user), db: AsyncSession = Depends(get_db)) -> dict:
    scope = await service.resolve_scope(db, user, organisation_id)
    return {"data": await service.insights(db, scope, days)}


@router.get("/recruitment-trends", summary="Monthly recruitment activity")
async def recruitment_trends(months: int = Query(12, ge=3, le=36), organisation_id: UUID | None = OrgParam,
                             user: SessionUser = Depends(current_user), db: AsyncSession = Depends(get_db)) -> dict:
    scope = await service.resolve_scope(db, user, organisation_id)
    return {"data": await service.recruitment_trends(db, scope, months)}


@router.get("/skill-demand", summary="Skill demand against visible candidate supply")
async def skill_demand(days: int = Query(180, ge=30, le=730), limit: int = Query(25, ge=1, le=100),
                       organisation_id: UUID | None = OrgParam,
                       user: SessionUser = Depends(current_user), db: AsyncSession = Depends(get_db)) -> dict:
    scope = await service.resolve_scope(db, user, organisation_id)
    return {"data": await service.skill_demand(db, scope, days, limit)}


@router.get("/forecast", summary="Forecasts, or the reason none can be made yet")
async def forecast(organisation_id: UUID | None = OrgParam,
                   user: SessionUser = Depends(current_user), db: AsyncSession = Depends(get_db)) -> dict:
    scope = await service.resolve_scope(db, user, organisation_id)
    return {"data": await service.forecast(db, scope)}
