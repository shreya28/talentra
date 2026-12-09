"""
SQLAlchemy mirrors of the Prisma-owned tables the backend reads or writes.

Prisma is the ONLY owner of the schema (see docs/AI_EXPANSION_ARCHITECTURE.md §4). These
classes declare just the columns the backend uses; `schema_check` verifies at startup that
every one of them exists, so a Prisma change can never silently break the backend.
Never call `Base.metadata.create_all()`.
"""

import uuid
from datetime import datetime

from decimal import Decimal

from sqlalchemy import Boolean, ForeignKey, Integer, Numeric, String
from sqlalchemy.dialects.postgresql import ENUM, JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.types import DateTime


def pg_enum(name: str, *values: str) -> ENUM:
    return ENUM(*values, name=name, create_type=False)


RoleCode = pg_enum(
    "role_code",
    "super_admin", "admin", "account_admin", "guest", "candidate",
    "employer", "recruiter", "consultant", "placement_officer",
)
AccountStatus = pg_enum("account_status", "pending", "active", "suspended", "deactivated")
ProfileVisibility = pg_enum("profile_visibility", "public", "employers_only", "private")
JobStatus = pg_enum("job_status", "draft", "published", "paused", "closed", "expired")
ApplicationStatus = pg_enum(
    "application_status",
    "applied", "shortlisted", "interview", "offered", "joined",
    "rejected", "withdrawn", "cancelled", "offer_declined",
)
AuditOutcome = pg_enum("audit_outcome", "success", "denied", "failure")
AiCallStatus = pg_enum("ai_call_status", "success", "error", "blocked")

Tz = DateTime(timezone=True)


class Base(DeclarativeBase):
    pass


class Role(Base):
    __tablename__ = "role"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    code: Mapped[str] = mapped_column(RoleCode)


class UserAccount(Base):
    __tablename__ = "user_account"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    email: Mapped[str] = mapped_column(String(254))
    full_name: Mapped[str] = mapped_column(String(150))
    role_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("role.id"))
    status: Mapped[str] = mapped_column(AccountStatus)
    deleted_at: Mapped[datetime | None] = mapped_column(Tz)


class Session(Base):
    __tablename__ = "session"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user_account.id"))
    token_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(Tz)
    revoked_at: Mapped[datetime | None] = mapped_column(Tz)


class OrganisationMember(Base):
    __tablename__ = "organisation_member"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    organisation_id: Mapped[uuid.UUID] = mapped_column(UUID)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user_account.id"))
    is_active: Mapped[bool] = mapped_column(Boolean)
    joined_at: Mapped[datetime] = mapped_column(Tz)


class Organisation(Base):
    __tablename__ = "organisation"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    name: Mapped[str] = mapped_column(String)


class CandidateProfile(Base):
    __tablename__ = "candidate_profile"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user_account.id"))
    visibility: Mapped[str] = mapped_column(ProfileVisibility)
    show_contact_to_recruiters: Mapped[bool] = mapped_column(Boolean)
    institution_id: Mapped[uuid.UUID | None] = mapped_column(UUID)


class CandidateBlock(Base):
    __tablename__ = "candidate_block"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    candidate_profile_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidate_profile.id"))
    blocked_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    blocked_organisation_id: Mapped[uuid.UUID | None] = mapped_column(UUID)


class JobRequirement(Base):
    __tablename__ = "job_requirement"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    organisation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organisation.id"))
    title: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(JobStatus)
    is_open_to_consultants: Mapped[bool] = mapped_column(Boolean)
    published_at: Mapped[datetime | None] = mapped_column(Tz)
    expires_at: Mapped[datetime | None] = mapped_column(Tz)
    created_at: Mapped[datetime] = mapped_column(Tz)
    deleted_at: Mapped[datetime | None] = mapped_column(Tz)


class RecruiterAssignment(Base):
    __tablename__ = "recruiter_assignment"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    job_requirement_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("job_requirement.id"))
    recruiter_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user_account.id"))


class Application(Base):
    __tablename__ = "application"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    job_requirement_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("job_requirement.id"))
    candidate_profile_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidate_profile.id"))
    status: Mapped[str] = mapped_column(ApplicationStatus)
    sourced_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    applied_at: Mapped[datetime] = mapped_column(Tz)
    status_changed_at: Mapped[datetime] = mapped_column(Tz)


class AuditLog(Base):
    __tablename__ = "audit_log"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    actor_role: Mapped[str | None] = mapped_column(RoleCode)
    action: Mapped[str] = mapped_column(String(80))
    entity_type: Mapped[str] = mapped_column(String(60))
    entity_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    outcome: Mapped[str] = mapped_column(AuditOutcome)
    metadata_: Mapped[dict | None] = mapped_column("metadata", JSONB)
    ip_address: Mapped[str | None] = mapped_column(String(45))
    created_at: Mapped[datetime] = mapped_column(Tz)



class AiUsageRecord(Base):
    __tablename__ = "ai_usage_record"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    operation: Mapped[str] = mapped_column(String(20))
    provider: Mapped[str] = mapped_column(String(30))
    model: Mapped[str] = mapped_column(String(120))
    purpose: Mapped[str] = mapped_column(String(60))
    input_tokens: Mapped[int] = mapped_column(Integer)
    output_tokens: Mapped[int] = mapped_column(Integer)
    latency_ms: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(AiCallStatus)
    error_code: Mapped[str | None] = mapped_column(String(60))
    cost_usd: Mapped[Decimal | None] = mapped_column(Numeric(12, 6))
    contains_personal_data: Mapped[bool] = mapped_column(Boolean)
    request_id: Mapped[str | None] = mapped_column(String(64))
    execution_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    created_at: Mapped[datetime] = mapped_column(Tz)
