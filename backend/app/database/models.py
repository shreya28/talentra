"""
SQLAlchemy mirrors of the Prisma-owned tables the backend reads or writes.

Prisma is the ONLY owner of the schema (see docs/AI_EXPANSION_ARCHITECTURE.md §4). These
classes declare just the columns the backend uses; `schema_check` verifies at startup that
every one of them exists, so a Prisma change can never silently break the backend.
Never call `Base.metadata.create_all()`.
"""

import uuid
from datetime import date, datetime

from decimal import Decimal

from pgvector.sqlalchemy import Vector
from sqlalchemy import Boolean, Computed, Date, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import ENUM, JSONB, TSVECTOR, UUID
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
RagDocumentStatus = pg_enum("rag_document_status", "pending", "processing", "ready", "failed")
MemberRole = pg_enum("member_role", "account_admin", "employer", "recruiter", "consultant", "placement_officer")
DataPipelineStatus = pg_enum("data_pipeline_status", "running", "succeeded", "succeeded_with_issues", "failed")
DataQualitySeverity = pg_enum("data_quality_severity", "error", "warning")
DataQualityStatus = pg_enum("data_quality_status", "open", "resolved", "ignored")
AiExecutionStatus = pg_enum("ai_execution_status", "queued", "running", "awaiting_approval", "succeeded", "failed",
                            "refused", "cancelled")
AiStepStatus = pg_enum("ai_step_status", "succeeded", "failed", "skipped")
AiApprovalStatus = pg_enum("ai_approval_status", "pending", "approved", "rejected", "executed", "expired")
InterviewStatus = pg_enum("interview_status", "scheduled", "completed", "cancelled", "no_show")
Recommendation = pg_enum("recommendation", "strong_yes", "yes", "neutral", "no", "strong_no")
OutreachStatus = pg_enum("outreach_status", "draft", "queued", "sent", "failed")
DeliveryStatus = pg_enum("delivery_status", "pending", "sent", "delivered", "failed", "opened")
RagJobStatus = pg_enum("rag_job_status", "queued", "running", "succeeded", "failed", "skipped")
EMBEDDING_DIMENSIONS = 384  # width of rag_chunk.embedding; must equal settings.embedding_dimensions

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
    member_role: Mapped[str] = mapped_column(MemberRole)
    is_active: Mapped[bool] = mapped_column(Boolean)
    joined_at: Mapped[datetime] = mapped_column(Tz)


class Organisation(Base):
    __tablename__ = "organisation"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    name: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(AccountStatus)
    deleted_at: Mapped[datetime | None] = mapped_column(Tz)


class CandidateProfile(Base):
    __tablename__ = "candidate_profile"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user_account.id"))
    visibility: Mapped[str] = mapped_column(ProfileVisibility)
    show_contact_to_recruiters: Mapped[bool] = mapped_column(Boolean)
    institution_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    headline: Mapped[str | None] = mapped_column(String(200))
    summary: Mapped[str | None] = mapped_column(Text)
    city_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    total_experience_months: Mapped[int] = mapped_column(Integer)
    open_to_work: Mapped[bool] = mapped_column(Boolean)
    updated_at: Mapped[datetime] = mapped_column(Tz)
    # Read only by the bias monitor (app.matching.monitor); never by the scorer.
    gender: Mapped[str | None] = mapped_column(String(30))
    date_of_birth: Mapped[date | None] = mapped_column(Date)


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
    description: Mapped[str] = mapped_column(Text)
    responsibilities: Mapped[str | None] = mapped_column(Text)
    job_role_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    employment_type_id: Mapped[uuid.UUID] = mapped_column(UUID)
    work_type_id: Mapped[uuid.UUID] = mapped_column(UUID)
    city_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    experience_min_months: Mapped[int] = mapped_column(Integer)
    experience_max_months: Mapped[int | None] = mapped_column(Integer)
    updated_at: Mapped[datetime] = mapped_column(Tz)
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
    resume_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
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
    fallback_from: Mapped[str | None] = mapped_column(String(30))
    created_at: Mapped[datetime] = mapped_column(Tz)


class AiProviderConfig(Base):
    __tablename__ = "ai_provider_config"
    provider: Mapped[str] = mapped_column(String(30), primary_key=True)
    is_enabled: Mapped[bool] = mapped_column(Boolean)
    model: Mapped[str | None] = mapped_column(String(120))
    priority: Mapped[int] = mapped_column(Integer)
    supports_structured_output: Mapped[bool] = mapped_column(Boolean)
    input_price_per_mtok_usd: Mapped[Decimal | None] = mapped_column(Numeric(12, 4))
    output_price_per_mtok_usd: Mapped[Decimal | None] = mapped_column(Numeric(12, 4))
    updated_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    updated_at: Mapped[datetime] = mapped_column(Tz)


class AiProviderHealthCheck(Base):
    __tablename__ = "ai_provider_health_check"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    provider: Mapped[str] = mapped_column(String(30))
    model: Mapped[str | None] = mapped_column(String(120))
    ok: Mapped[bool] = mapped_column(Boolean)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    error_code: Mapped[str | None] = mapped_column(String(60))
    trigger: Mapped[str] = mapped_column(String(20))
    checked_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    checked_at: Mapped[datetime] = mapped_column(Tz)


class Resume(Base):
    __tablename__ = "resume"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    candidate_profile_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidate_profile.id"))
    label: Mapped[str] = mapped_column(String(120))
    version: Mapped[int] = mapped_column(Integer)
    storage_key: Mapped[str] = mapped_column(String(300))
    original_file_name: Mapped[str] = mapped_column(String(255))
    mime_type: Mapped[str] = mapped_column(String(100))
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    is_primary: Mapped[bool] = mapped_column(Boolean)
    created_at: Mapped[datetime] = mapped_column(Tz)
    deleted_at: Mapped[datetime | None] = mapped_column(Tz)


class Skill(Base):
    __tablename__ = "skill"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    is_active: Mapped[bool] = mapped_column(Boolean)


class CandidateSkill(Base):
    __tablename__ = "candidate_skill"
    candidate_profile_id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    skill_id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    proficiency: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(Tz)


class CandidateExperience(Base):
    __tablename__ = "candidate_experience"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    candidate_profile_id: Mapped[uuid.UUID] = mapped_column(UUID)
    company_name: Mapped[str] = mapped_column(String(200))
    title: Mapped[str] = mapped_column(String(150))
    location: Mapped[str | None] = mapped_column(String(150))
    start_date: Mapped[datetime] = mapped_column(Date)
    end_date: Mapped[datetime | None] = mapped_column(Date)
    is_current: Mapped[bool] = mapped_column(Boolean)
    description: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(Tz)


class JobRequirementSkill(Base):
    __tablename__ = "job_requirement_skill"
    job_requirement_id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    skill_id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    is_mandatory: Mapped[bool] = mapped_column(Boolean)


class City(Base):
    __tablename__ = "city"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    state_id: Mapped[uuid.UUID] = mapped_column(UUID)


class EmploymentType(Base):
    __tablename__ = "employment_type"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    name: Mapped[str] = mapped_column(String(80))


class WorkType(Base):
    __tablename__ = "work_type"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    code: Mapped[str] = mapped_column(String(40))


class JobRole(Base):
    __tablename__ = "job_role"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    name: Mapped[str] = mapped_column(String(120))


class Qualification(Base):
    __tablename__ = "qualification"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    name: Mapped[str] = mapped_column(String(150))
    level: Mapped[int] = mapped_column(Integer)


class CandidateEducation(Base):
    __tablename__ = "candidate_education"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    candidate_profile_id: Mapped[uuid.UUID] = mapped_column(UUID)
    institution_name: Mapped[str] = mapped_column(String(200))
    qualification_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    updated_at: Mapped[datetime] = mapped_column(Tz)
    field_of_study: Mapped[str | None] = mapped_column(String(150))
    start_date: Mapped[datetime | None] = mapped_column(Date)
    end_date: Mapped[datetime | None] = mapped_column(Date)
    grade: Mapped[str | None] = mapped_column(String(30))


class CandidateProject(Base):
    __tablename__ = "candidate_project"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    candidate_profile_id: Mapped[uuid.UUID] = mapped_column(UUID)
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(Tz)


class CandidateCertification(Base):
    __tablename__ = "candidate_certification"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    candidate_profile_id: Mapped[uuid.UUID] = mapped_column(UUID)
    name: Mapped[str] = mapped_column(String(200))
    issuer: Mapped[str | None] = mapped_column(String(200))
    issued_on: Mapped[datetime | None] = mapped_column(Date)
    updated_at: Mapped[datetime] = mapped_column(Tz)


class RagCollection(Base):
    __tablename__ = "rag_collection"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    code: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(String(500))


class RagDocument(Base):
    __tablename__ = "rag_document"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    collection_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("rag_collection.id"))
    resume_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    candidate_profile_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    job_requirement_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    organisation_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    title: Mapped[str] = mapped_column(String(255))
    mime_type: Mapped[str] = mapped_column(String(100))
    sha256: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(RagDocumentStatus)
    error_code: Mapped[str | None] = mapped_column(String(60))
    error_message: Mapped[str | None] = mapped_column(String(500))
    page_count: Mapped[int | None] = mapped_column(Integer)
    chunk_count: Mapped[int] = mapped_column(Integer)
    embedding_model: Mapped[str | None] = mapped_column(String(120))
    metadata_: Mapped[dict | None] = mapped_column("metadata", JSONB)
    processed_at: Mapped[datetime | None] = mapped_column(Tz)
    created_at: Mapped[datetime] = mapped_column(Tz)
    updated_at: Mapped[datetime] = mapped_column(Tz)


class RagChunk(Base):
    __tablename__ = "rag_chunk"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    document_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("rag_document.id"))
    ordinal: Mapped[int] = mapped_column(Integer)
    section: Mapped[str] = mapped_column(String(60))
    page_from: Mapped[int | None] = mapped_column(Integer)
    page_to: Mapped[int | None] = mapped_column(Integer)
    content: Mapped[str] = mapped_column(Text)
    content_hash: Mapped[str] = mapped_column(String(64))
    token_count: Mapped[int] = mapped_column(Integer)
    candidate_profile_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    job_requirement_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    embedding: Mapped[list[float] | None] = mapped_column(Vector(EMBEDDING_DIMENSIONS))
    # Generated by the database; never written by the application.
    search_vector = mapped_column(TSVECTOR, Computed("to_tsvector('english', coalesce(section, '') || ' ' || content)", persisted=True))
    created_at: Mapped[datetime] = mapped_column(Tz)


class RagIngestionJob(Base):
    __tablename__ = "rag_ingestion_job"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    document_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("rag_document.id"))
    status: Mapped[str] = mapped_column(RagJobStatus)
    stage: Mapped[str | None] = mapped_column(String(40))
    attempt: Mapped[int] = mapped_column(Integer)
    error_code: Mapped[str | None] = mapped_column(String(60))
    error_message: Mapped[str | None] = mapped_column(String(500))
    metrics: Mapped[dict | None] = mapped_column(JSONB)
    started_at: Mapped[datetime | None] = mapped_column(Tz)
    finished_at: Mapped[datetime | None] = mapped_column(Tz)
    created_at: Mapped[datetime] = mapped_column(Tz)


class RagEvaluation(Base):
    __tablename__ = "rag_evaluation"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    run_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    dataset_version: Mapped[str] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(20))
    k: Mapped[int] = mapped_column(Integer)
    config: Mapped[dict] = mapped_column(JSONB)
    metrics: Mapped[dict | None] = mapped_column(JSONB)
    per_query: Mapped[list | None] = mapped_column(JSONB)
    error_message: Mapped[str | None] = mapped_column(String(500))
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(Tz)
    finished_at: Mapped[datetime | None] = mapped_column(Tz)


class JobRequirementQualification(Base):
    __tablename__ = "job_requirement_qualification"
    job_requirement_id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    qualification_id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)


class CandidateMatch(Base):
    __tablename__ = "candidate_match"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    job_requirement_id: Mapped[uuid.UUID] = mapped_column(UUID)
    candidate_profile_id: Mapped[uuid.UUID] = mapped_column(UUID)
    score: Mapped[int] = mapped_column(Integer)
    components: Mapped[list] = mapped_column(JSONB)
    scorer_version: Mapped[str] = mapped_column(String(20))
    inputs_hash: Mapped[str] = mapped_column(String(64))
    computed_at: Mapped[datetime] = mapped_column(Tz)


class AiAgentExecution(Base):
    __tablename__ = "ai_agent_execution"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    agent: Mapped[str] = mapped_column(String(40))
    user_id: Mapped[uuid.UUID] = mapped_column(UUID)
    organisation_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    status: Mapped[str] = mapped_column(AiExecutionStatus)
    request: Mapped[str | None] = mapped_column(String(1000))
    input: Mapped[dict] = mapped_column(JSONB)
    state: Mapped[dict | None] = mapped_column(JSONB)
    output: Mapped[dict | None] = mapped_column(JSONB)
    routed_by: Mapped[str | None] = mapped_column(String(20))
    error_code: Mapped[str | None] = mapped_column(String(60))
    error_message: Mapped[str | None] = mapped_column(String(500))
    step_count: Mapped[int] = mapped_column(Integer)
    input_tokens: Mapped[int] = mapped_column(Integer)
    output_tokens: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(Tz)
    started_at: Mapped[datetime | None] = mapped_column(Tz)
    finished_at: Mapped[datetime | None] = mapped_column(Tz)
    updated_at: Mapped[datetime] = mapped_column(Tz)


class AiAgentExecutionStep(Base):
    __tablename__ = "ai_agent_execution_step"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    execution_id: Mapped[uuid.UUID] = mapped_column(UUID)
    seq: Mapped[int] = mapped_column(Integer)
    node: Mapped[str] = mapped_column(String(60))
    status: Mapped[str] = mapped_column(AiStepStatus)
    summary: Mapped[str] = mapped_column(String(500))
    detail: Mapped[dict | None] = mapped_column(JSONB)
    duration_ms: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(Tz)


class AiToolExecution(Base):
    __tablename__ = "ai_tool_execution"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    execution_id: Mapped[uuid.UUID] = mapped_column(UUID)
    step_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    tool: Mapped[str] = mapped_column(String(60))
    arguments: Mapped[dict] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(AiStepStatus)
    result_summary: Mapped[str | None] = mapped_column(String(500))
    attempts: Mapped[int] = mapped_column(Integer)
    error_code: Mapped[str | None] = mapped_column(String(60))
    duration_ms: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(Tz)


class AiApproval(Base):
    __tablename__ = "ai_approval"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    execution_id: Mapped[uuid.UUID] = mapped_column(UUID)
    kind: Mapped[str] = mapped_column(String(30))
    status: Mapped[str] = mapped_column(AiApprovalStatus)
    required_permission: Mapped[str] = mapped_column(String(60))
    summary: Mapped[str] = mapped_column(String(500))
    payload: Mapped[dict] = mapped_column(JSONB)
    result: Mapped[dict | None] = mapped_column(JSONB)
    decided_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    decided_at: Mapped[datetime | None] = mapped_column(Tz)
    decision_note: Mapped[str | None] = mapped_column(String(500))
    expires_at: Mapped[datetime] = mapped_column(Tz)
    created_at: Mapped[datetime] = mapped_column(Tz)


class Interview(Base):
    __tablename__ = "interview"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    application_id: Mapped[uuid.UUID] = mapped_column(UUID)
    round: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(150))
    scheduled_at: Mapped[datetime] = mapped_column(Tz)
    status: Mapped[str] = mapped_column(InterviewStatus)
    preparation: Mapped[dict | None] = mapped_column(JSONB)
    updated_at: Mapped[datetime] = mapped_column(Tz)


class InterviewFeedback(Base):
    __tablename__ = "interview_feedback"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    interview_id: Mapped[uuid.UUID] = mapped_column(UUID)
    author_id: Mapped[uuid.UUID] = mapped_column(UUID)
    rating: Mapped[int] = mapped_column(Integer)
    recommendation: Mapped[str] = mapped_column(Recommendation)
    strengths: Mapped[str | None] = mapped_column(Text)
    concerns: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(Tz)


class OutreachBatch(Base):
    __tablename__ = "outreach_batch"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    sender_id: Mapped[uuid.UUID] = mapped_column(UUID)
    organisation_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    job_requirement_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    subject: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(OutreachStatus)
    credits_consumed: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(Tz)


class OutreachRecipient(Base):
    __tablename__ = "outreach_recipient"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    outreach_batch_id: Mapped[uuid.UUID] = mapped_column(UUID)
    candidate_profile_id: Mapped[uuid.UUID] = mapped_column(UUID)
    delivery_status: Mapped[str] = mapped_column(DeliveryStatus)


class LoginEvent(Base):
    __tablename__ = "login_event"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    succeeded: Mapped[bool] = mapped_column(Boolean)
    reason: Mapped[str | None] = mapped_column(String(60))
    created_at: Mapped[datetime] = mapped_column(Tz)


class DataPipeline(Base):
    __tablename__ = "data_pipeline"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    code: Mapped[str] = mapped_column(String(60))
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(String(500))
    target_table: Mapped[str] = mapped_column(String(80))
    schedule_seconds: Mapped[int] = mapped_column(Integer)
    is_enabled: Mapped[bool] = mapped_column(Boolean)
    created_at: Mapped[datetime] = mapped_column(Tz)
    updated_at: Mapped[datetime] = mapped_column(Tz)


class DataPipelineExecution(Base):
    __tablename__ = "data_pipeline_execution"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    pipeline_id: Mapped[uuid.UUID] = mapped_column(UUID)
    status: Mapped[str] = mapped_column(DataPipelineStatus)
    trigger: Mapped[str] = mapped_column(String(20))
    full_refresh: Mapped[bool] = mapped_column(Boolean)
    triggered_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    watermark_from: Mapped[datetime | None] = mapped_column(Tz)
    watermark_to: Mapped[datetime | None] = mapped_column(Tz)
    rows_extracted: Mapped[int] = mapped_column(Integer)
    rows_loaded: Mapped[int] = mapped_column(Integer)
    rows_rejected: Mapped[int] = mapped_column(Integer)
    rows_flagged: Mapped[int] = mapped_column(Integer)
    rows_removed: Mapped[int] = mapped_column(Integer)
    stage_ms: Mapped[dict | None] = mapped_column(JSONB)
    error_message: Mapped[str | None] = mapped_column(String(500))
    started_at: Mapped[datetime] = mapped_column(Tz)
    finished_at: Mapped[datetime | None] = mapped_column(Tz)


class DataQualityIssue(Base):
    __tablename__ = "data_quality_issue"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    pipeline_id: Mapped[uuid.UUID] = mapped_column(UUID)
    execution_id: Mapped[uuid.UUID] = mapped_column(UUID)
    rule: Mapped[str] = mapped_column(String(80))
    severity: Mapped[str] = mapped_column(DataQualitySeverity)
    entity_type: Mapped[str] = mapped_column(String(60))
    entity_id: Mapped[uuid.UUID] = mapped_column(UUID)
    message: Mapped[str] = mapped_column(String(500))
    details: Mapped[dict | None] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(DataQualityStatus)
    resolved_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID)
    resolved_at: Mapped[datetime | None] = mapped_column(Tz)
    resolution: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(Tz)


class DataIngestionWatermark(Base):
    __tablename__ = "data_ingestion_watermark"
    pipeline_id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    source: Mapped[str] = mapped_column(String(80))
    value: Mapped[datetime] = mapped_column(Tz)
    updated_at: Mapped[datetime] = mapped_column(Tz)

