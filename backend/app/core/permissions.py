"""
Python port of src/lib/auth/permissions.ts and src/lib/auth/policy.ts.

These rules MUST stay identical to the TypeScript ones. tests/test_policy_parity.py compares
both implementations against the same seeded database; change both files together.

Every helper returns a SQL condition that is applied inside the query (never as an in-memory
filter afterwards). Out-of-scope records behave as "not found" so their existence is not disclosed.
"""

from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from sqlalchemy import and_, exists, false, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased
from sqlalchemy.sql.elements import ColumnElement

from app.core.audit import audit
from app.core.errors import forbidden, not_found
from app.database.models import (
    Application,
    CandidateBlock,
    CandidateProfile,
    JobRequirement,
    OrganisationMember,
    RecruiterAssignment,
    UserAccount,
)

Role = Literal[
    "super_admin", "admin", "account_admin", "guest", "candidate",
    "employer", "recruiter", "consultant", "placement_officer",
]

PERMISSIONS: tuple[str, ...] = (
    "master_data:read", "master_data:manage",
    "candidate:own_profile", "candidate:apply", "candidate:block", "candidate:search",
    "candidate:contact", "candidate:download",
    "job:read_published", "job:create", "job:manage_org", "job:assign_recruiter",
    "job:work_assigned", "job:work_consultant_open",
    "application:manage", "application:shortlist", "interview:manage", "offer:manage",
    "sourcing:request", "sourcing:respond", "outreach:send",
    "organisation:manage_own", "organisation:manage_all",
    "institution:manage_students",
    "billing:manage_own", "billing:manage_all",
    "user:manage", "audit:read", "restriction:manage", "licence:manage",
    "analytics:platform", "analytics:organisation",
    "community:post", "support:raise", "support:manage", "gig:post", "gig:work",
)

_COMMON = ("master_data:read", "job:read_published", "community:post", "support:raise")

ROLE_PERMISSIONS: dict[str, frozenset[str]] = {
    "super_admin": frozenset(PERMISSIONS),
    "admin": frozenset(p for p in PERMISSIONS if p not in ("billing:manage_all", "licence:manage")),
    "account_admin": frozenset((
        *_COMMON, "organisation:manage_own", "job:create", "job:manage_org", "job:assign_recruiter",
        "billing:manage_own", "licence:manage", "analytics:organisation", "candidate:search", "sourcing:request",
    )),
    "guest": frozenset(("master_data:read", "job:read_published")),
    "candidate": frozenset((*_COMMON, "candidate:own_profile", "candidate:apply", "candidate:block", "billing:manage_own", "gig:work")),
    "employer": frozenset((
        *_COMMON, "job:create", "job:manage_org", "job:assign_recruiter", "candidate:search", "candidate:contact",
        "candidate:download", "application:manage", "application:shortlist", "interview:manage", "offer:manage",
        "sourcing:request", "outreach:send", "billing:manage_own", "analytics:organisation",
        "organisation:manage_own", "gig:post",
    )),
    "recruiter": frozenset((
        *_COMMON, "job:work_assigned", "candidate:search", "candidate:contact", "application:manage",
        "application:shortlist", "interview:manage", "outreach:send",
    )),
    "consultant": frozenset((
        *_COMMON, "job:work_consultant_open", "candidate:search", "candidate:contact", "application:shortlist",
        "sourcing:respond", "outreach:send", "billing:manage_own", "gig:work",
    )),
    "placement_officer": frozenset((*_COMMON, "institution:manage_students", "analytics:organisation")),
}


@dataclass(frozen=True, slots=True)
class SessionUser:
    id: UUID
    email: str
    full_name: str
    role: Role
    session_id: UUID
    organisation_id: UUID | None
    candidate_profile_id: UUID | None


def has_permission(role: str, permission: str) -> bool:
    return permission in ROLE_PERMISSIONS.get(role, frozenset())


def is_platform_admin(user: SessionUser) -> bool:
    return user.role in ("super_admin", "admin")


def workable_jobs(user: SessionUser, jr=JobRequirement) -> ColumnElement[bool]:
    """Jobs a user may manage or work on (not the public job board). `jr` may be an alias."""
    live = jr.deleted_at.is_(None)
    if is_platform_admin(user):
        return live
    if user.role in ("employer", "account_admin"):
        return and_(live, jr.organisation_id == user.organisation_id) if user.organisation_id else false()
    if user.role == "recruiter":
        if not user.organisation_id:
            return false()
        ra = aliased(RecruiterAssignment)
        assigned = exists().where(ra.job_requirement_id == jr.id, ra.recruiter_id == user.id)
        return and_(live, jr.organisation_id == user.organisation_id, assigned)
    if user.role == "consultant":
        return and_(live, jr.is_open_to_consultants.is_(True), jr.status.in_(("published", "paused")))
    return false()


def manageable_jobs(user: SessionUser) -> ColumnElement[bool]:
    live = JobRequirement.deleted_at.is_(None)
    if is_platform_admin(user):
        return live
    if user.role in ("employer", "account_admin") and user.organisation_id:
        return and_(live, JobRequirement.organisation_id == user.organisation_id)
    return false()


def _block_matches(user: SessionUser, cb=CandidateBlock) -> ColumnElement[bool]:
    conds = [cb.blocked_user_id == user.id]
    if user.organisation_id:
        conds.append(cb.blocked_organisation_id == user.organisation_id)
    return or_(*conds)


def not_blocked_by(user: SessionUser, cp=CandidateProfile) -> ColumnElement[bool]:
    """Excludes candidates who have blocked this viewer or the viewer's organisation."""
    cb = aliased(CandidateBlock)
    return ~exists().where(cb.candidate_profile_id == cp.id, _block_matches(user, cb))


def searchable_candidates(user: SessionUser, cp=CandidateProfile) -> ColumnElement[bool]:
    """Candidate profiles a viewer may discover in search."""
    if is_platform_admin(user):
        return true()
    if user.role == "placement_officer":
        return cp.institution_id == user.organisation_id if user.organisation_id else false()
    if user.role not in ("employer", "account_admin", "recruiter", "consultant"):
        return false()
    # "employers_only" profiles are hidden from third-party consultancies.
    visibility = cp.visibility == "public" if user.role == "consultant" else cp.visibility != "private"
    ua = aliased(UserAccount)
    active_owner = exists().where(ua.id == cp.user_id, ua.status == "active", ua.deleted_at.is_(None))
    return and_(not_blocked_by(user, cp), visibility, active_owner)


def workable_applications(user: SessionUser) -> ColumnElement[bool]:
    """Applications visible to a pipeline user: scoped through the job, minus blocked candidates."""
    if is_platform_admin(user):
        return true()
    jr, cp = aliased(JobRequirement), aliased(CandidateProfile)
    job_ok = exists().where(jr.id == Application.job_requirement_id, workable_jobs(user, jr))
    candidate_ok = exists().where(cp.id == Application.candidate_profile_id, not_blocked_by(user, cp))
    if user.role == "consultant":
        # A consultancy sees only candidates it submitted; never direct applicants.
        if not user.organisation_id:
            return false()
        om = aliased(OrganisationMember)
        own_submission = exists().where(
            om.user_id == Application.sourced_by_id, om.organisation_id == user.organisation_id, om.is_active.is_(True)
        )
        return and_(job_ok, candidate_ok, own_submission)
    return and_(job_ok, candidate_ok)


def _applied_to_workable(user: SessionUser, cp=CandidateProfile) -> ColumnElement[bool]:
    """Candidates who applied through an application the viewer may work. Reuses
    workable_applications, so a consultancy only gets candidates it submitted itself, never direct
    applicants, and blocks are respected."""
    return select(Application.id).where(Application.candidate_profile_id == cp.id, workable_applications(user)).exists()


def viewable_candidates(user: SessionUser, cp=CandidateProfile) -> ColumnElement[bool]:
    """Candidate profiles a viewer may open: their own, searchable ones, and applicants they may work."""
    if is_platform_admin(user):
        return true()
    own = cp.id == user.candidate_profile_id if user.candidate_profile_id else false()
    return or_(own, searchable_candidates(user, cp), _applied_to_workable(user, cp))


async def assert_can_view_candidate(db: AsyncSession, user: SessionUser, candidate_profile_id: UUID) -> None:
    """Applicants to the viewer's workable jobs are visible even when not searchable; a block always wins."""
    if user.candidate_profile_id == candidate_profile_id or is_platform_admin(user):
        return
    blocked = await db.scalar(
        select(CandidateBlock.id).where(CandidateBlock.candidate_profile_id == candidate_profile_id, _block_matches(user)).limit(1)
    )
    if blocked:
        await audit(db, actor=user, action="candidate.view_blocked", entity_type="candidate_profile",
                    entity_id=candidate_profile_id, outcome="denied")
        await db.commit()
        raise not_found("Candidate")

    visible = await db.scalar(
        select(CandidateProfile.id).where(CandidateProfile.id == candidate_profile_id, viewable_candidates(user))
    )
    if not visible:
        raise not_found("Candidate")


async def assert_can_contact_candidate(db: AsyncSession, user: SessionUser, candidate_profile_id: UUID) -> None:
    await assert_can_view_candidate(db, user, candidate_profile_id)
    if is_platform_admin(user):
        return
    applied_to_workable = _applied_to_workable(user)
    allowed = await db.scalar(
        select(CandidateProfile.id).where(
            CandidateProfile.id == candidate_profile_id,
            or_(CandidateProfile.show_contact_to_recruiters.is_(True), applied_to_workable),
        )
    )
    if not allowed:
        raise forbidden("This candidate has not enabled contact from recruiters.")
