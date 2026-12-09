"""
Read-only, permission-scoped views of jobs and applications for backend consumers (agents,
matching, analytics). Writes stay in the existing Next.js routes, which own those workflows.
"""

from datetime import datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import SessionUser, has_permission, workable_applications, workable_jobs
from app.core.errors import forbidden
from app.core.security import current_user
from app.database.connection import get_db
from app.database.models import Application, JobRequirement, Organisation
from app.schemas.common import PageParams, page_meta, page_params

router = APIRouter(tags=["recruitment"])

JobStatusFilter = Literal["draft", "published", "paused", "closed", "expired"]
ApplicationStatusFilter = Literal[
    "applied", "shortlisted", "interview", "offered", "joined", "rejected", "withdrawn", "cancelled", "offer_declined"
]

WORK_PERMISSIONS = ("job:manage_org", "job:work_assigned", "job:work_consultant_open")


def _require_pipeline_access(user: SessionUser) -> None:
    if user.role in ("admin", "super_admin"):
        return
    if not any(has_permission(user.role, p) for p in WORK_PERMISSIONS):
        raise forbidden()


class Camel(BaseModel):
    model_config = ConfigDict(populate_by_name=True, serialize_by_alias=True)


class JobOut(Camel):
    id: UUID
    title: str
    status: str
    organisation_name: str = Field(alias="organisationName")
    open_to_consultants: bool = Field(alias="openToConsultants")
    published_at: datetime | None = Field(alias="publishedAt")
    expires_at: datetime | None = Field(alias="expiresAt")
    applicants: int


class ApplicationOut(Camel):
    id: UUID
    job_id: UUID = Field(alias="jobId")
    candidate_profile_id: UUID = Field(alias="candidateProfileId")
    status: str
    applied_at: datetime = Field(alias="appliedAt")
    status_changed_at: datetime = Field(alias="statusChangedAt")


@router.get("/jobs", summary="Jobs the caller may work on, paginated")
async def list_jobs(
    status: JobStatusFilter | None = None,
    q: str | None = Query(None, min_length=2, max_length=100, description="Title contains (case-insensitive)"),
    params: PageParams = Depends(page_params),
    user: SessionUser = Depends(current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    _require_pipeline_access(user)
    where = [workable_jobs(user)]
    if status:
        where.append(JobRequirement.status == status)
    if q:
        where.append(JobRequirement.title.ilike(f"%{q.replace('%', r'\%').replace('_', r'\_')}%"))

    total = await db.scalar(select(func.count()).select_from(JobRequirement).where(*where)) or 0
    applicants = (
        select(func.count())
        .select_from(Application)
        .where(Application.job_requirement_id == JobRequirement.id, workable_applications(user))
        .scalar_subquery()
    )
    rows = await db.execute(
        select(JobRequirement, Organisation.name, applicants)
        .join(Organisation, Organisation.id == JobRequirement.organisation_id)
        .where(*where)
        .order_by(JobRequirement.created_at.desc(), JobRequirement.id)
        .offset(params.offset)
        .limit(params.page_size)
    )
    data = [
        JobOut(
            id=j.id, title=j.title, status=j.status, organisation_name=org, open_to_consultants=j.is_open_to_consultants,
            published_at=j.published_at, expires_at=j.expires_at, applicants=n,
        ).model_dump(mode="json")
        for j, org, n in rows
    ]
    return {"data": data, "meta": page_meta(params, total).model_dump(by_alias=True)}


@router.get("/applications", summary="Applications the caller may see, paginated")
async def list_applications(
    job_id: UUID | None = Query(None, alias="jobId"),
    status: ApplicationStatusFilter | None = None,
    params: PageParams = Depends(page_params),
    user: SessionUser = Depends(current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    _require_pipeline_access(user)
    where = [workable_applications(user)]
    if job_id:
        where.append(Application.job_requirement_id == job_id)
    if status:
        where.append(Application.status == status)
    total = await db.scalar(select(func.count()).select_from(Application).where(*where)) or 0
    rows = await db.scalars(
        select(Application).where(*where).order_by(Application.applied_at.desc(), Application.id)
        .offset(params.offset).limit(params.page_size)
    )
    data = [
        ApplicationOut(
            id=a.id, job_id=a.job_requirement_id, candidate_profile_id=a.candidate_profile_id, status=a.status,
            applied_at=a.applied_at, status_changed_at=a.status_changed_at,
        ).model_dump(mode="json")
        for a in rows
    ]
    return {"data": data, "meta": page_meta(params, total).model_dump(by_alias=True)}
