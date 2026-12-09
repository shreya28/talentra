"""
Data pipelines and data quality (AI-08). Platform administrators only: the warehouse spans every
organisation. Runs happen in the worker; this API queues them and reads their records.
"""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.rag import _send
from app.core.audit import audit
from app.core.permissions import SessionUser
from app.core.security import require_permission
from app.data_engineering import service
from app.database.connection import get_db

router = APIRouter(prefix="/pipelines", tags=["data pipelines"])
platform_admin = require_permission("analytics:platform")


def _ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.get("", summary="Pipelines with their last run, freshness and open issues")
async def list_pipelines(_: SessionUser = Depends(platform_admin), db: AsyncSession = Depends(get_db)) -> dict:
    data = await service.overview(db)
    await db.commit()
    return {"data": data}


class RunBody(BaseModel):
    pipelines: list[str] | None = Field(default=None, max_length=20, description="Codes to run; all when omitted.")
    fullRefresh: bool = False


@router.post("/runs", status_code=202, summary="Queue pipeline runs now")
async def run(body: RunBody, request: Request, user: SessionUser = Depends(platform_admin), db: AsyncSession = Depends(get_db)) -> dict:
    codes = service.check_codes(body.pipelines)
    await _send("talentra.pipelines.run", codes=codes, full=body.fullRefresh, user_id=str(user.id))
    await audit(db, actor=user, action="pipeline.run", entity_type="data_pipeline",
                metadata={"pipelines": codes, "fullRefresh": body.fullRefresh}, ip=_ip(request))
    await db.commit()
    return {"data": {"queued": codes, "fullRefresh": body.fullRefresh}}


@router.get("/executions", summary="Recent pipeline runs")
async def list_executions(pipeline: str | None = Query(None, max_length=60), limit: int = Query(50, ge=1, le=200),
                          _: SessionUser = Depends(platform_admin), db: AsyncSession = Depends(get_db)) -> dict:
    if pipeline:
        service.check_codes([pipeline])
    return {"data": await service.executions(db, pipeline, limit)}


@router.get("/issues", summary="Data quality issues")
async def list_issues(pipeline: str | None = Query(None, max_length=60),
                      status: Literal["open", "resolved", "ignored"] | None = Query("open"),
                      severity: Literal["error", "warning"] | None = None, limit: int = Query(100, ge=1, le=500),
                      _: SessionUser = Depends(platform_admin), db: AsyncSession = Depends(get_db)) -> dict:
    if pipeline:
        service.check_codes([pipeline])
    return {"data": await service.issues(db, code=pipeline, status=status, severity=severity, limit=limit)}


class ReviewBody(BaseModel):
    status: Literal["resolved", "ignored"]
    note: str = Field(min_length=3, max_length=500)


@router.post("/issues/{issue_id}/review", summary="Mark a data quality issue resolved or ignored")
async def review(issue_id: UUID, body: ReviewBody, request: Request, user: SessionUser = Depends(platform_admin),
                 db: AsyncSession = Depends(get_db)) -> dict:
    data = await service.review_issue(db, issue_id, status=body.status, note=body.note.strip(), user_id=user.id)
    await audit(db, actor=user, action=f"pipeline.issue_{body.status}", entity_type="data_quality_issue", entity_id=issue_id,
                metadata={"rule": data["rule"], "pipeline": data["pipeline"]}, ip=_ip(request))
    await db.commit()
    return {"data": data}
