-- CreateEnum
CREATE TYPE "role_code" AS ENUM ('super_admin', 'admin', 'account_admin', 'guest', 'candidate', 'employer', 'recruiter', 'consultant', 'placement_officer');

-- CreateEnum
CREATE TYPE "account_status" AS ENUM ('pending', 'active', 'suspended', 'deactivated');

-- CreateEnum
CREATE TYPE "organisation_type" AS ENUM ('employer', 'client', 'consultancy', 'institution');

-- CreateEnum
CREATE TYPE "verification_status" AS ENUM ('unverified', 'pending', 'verified', 'rejected');

-- CreateEnum
CREATE TYPE "member_role" AS ENUM ('account_admin', 'employer', 'recruiter', 'consultant', 'placement_officer');

-- CreateEnum
CREATE TYPE "profile_visibility" AS ENUM ('public', 'employers_only', 'private');

-- CreateEnum
CREATE TYPE "job_status" AS ENUM ('draft', 'published', 'paused', 'closed', 'expired');

-- CreateEnum
CREATE TYPE "application_status" AS ENUM ('applied', 'shortlisted', 'interview', 'offered', 'joined', 'rejected', 'withdrawn', 'cancelled', 'offer_declined');

-- CreateEnum
CREATE TYPE "application_source" AS ENUM ('direct', 'recruiter', 'consultant', 'placement_cell', 'referral');

-- CreateEnum
CREATE TYPE "question_type" AS ENUM ('short_text', 'long_text', 'single_choice', 'multi_choice', 'yes_no', 'number');

-- CreateEnum
CREATE TYPE "interview_mode" AS ENUM ('in_person', 'video', 'phone');

-- CreateEnum
CREATE TYPE "interview_status" AS ENUM ('scheduled', 'completed', 'cancelled', 'no_show');

-- CreateEnum
CREATE TYPE "recommendation" AS ENUM ('strong_yes', 'yes', 'neutral', 'no', 'strong_no');

-- CreateEnum
CREATE TYPE "offer_status" AS ENUM ('draft', 'extended', 'accepted', 'declined', 'withdrawn', 'expired');

-- CreateEnum
CREATE TYPE "gig_status" AS ENUM ('draft', 'open', 'assigned', 'in_progress', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "pricing_model" AS ENUM ('fixed', 'hourly', 'daily');

-- CreateEnum
CREATE TYPE "gig_application_status" AS ENUM ('applied', 'accepted', 'rejected', 'withdrawn');

-- CreateEnum
CREATE TYPE "assignment_status" AS ENUM ('active', 'handed_off', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "licence_status" AS ENUM ('active', 'suspended', 'expired');

-- CreateEnum
CREATE TYPE "sourcing_request_status" AS ENUM ('pending', 'accepted', 'declined', 'in_progress', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "outreach_status" AS ENUM ('draft', 'queued', 'sent', 'failed');

-- CreateEnum
CREATE TYPE "delivery_status" AS ENUM ('pending', 'sent', 'delivered', 'failed', 'opened');

-- CreateEnum
CREATE TYPE "subscription_status" AS ENUM ('trialing', 'active', 'past_due', 'cancelled', 'expired');

-- CreateEnum
CREATE TYPE "billing_interval" AS ENUM ('monthly', 'quarterly', 'yearly');

-- CreateEnum
CREATE TYPE "payment_status" AS ENUM ('created', 'pending', 'succeeded', 'failed', 'refunded', 'partially_refunded');

-- CreateEnum
CREATE TYPE "ledger_entry_type" AS ENUM ('recharge', 'debit', 'refund', 'adjustment');

-- CreateEnum
CREATE TYPE "credit_reason" AS ENUM ('wallet_recharge', 'profile_download', 'outreach_message', 'job_boost', 'refund', 'admin_adjustment');

-- CreateEnum
CREATE TYPE "notification_channel" AS ENUM ('in_app', 'email', 'sms', 'push');

-- CreateEnum
CREATE TYPE "ticket_status" AS ENUM ('open', 'in_progress', 'waiting_on_user', 'resolved', 'closed');

-- CreateEnum
CREATE TYPE "ticket_priority" AS ENUM ('low', 'normal', 'high', 'urgent');

-- CreateEnum
CREATE TYPE "audit_outcome" AS ENUM ('success', 'denied', 'failure');

-- CreateTable
CREATE TABLE "country" (
    "id" UUID NOT NULL,
    "iso_code" CHAR(2) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "phone_code" VARCHAR(8),
    "currency_code" CHAR(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "country_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "state" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "code" VARCHAR(10) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "state_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "city" (
    "id" UUID NOT NULL,
    "state_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "city_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skill" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "category" VARCHAR(80),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "skill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qualification" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "slug" VARCHAR(160) NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "qualification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "industry" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "slug" VARCHAR(140) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "industry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_role" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "slug" VARCHAR(140) NOT NULL,
    "family" VARCHAR(80),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "job_role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employment_type" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "employment_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_type" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "work_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "language" (
    "id" UUID NOT NULL,
    "iso_code" VARCHAR(8) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "native_name" VARCHAR(80),
    "is_ui_locale" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "language_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reference_code" (
    "id" UUID NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "code" VARCHAR(60) NOT NULL,
    "label" VARCHAR(160) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "reference_code_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "translation_key" (
    "id" UUID NOT NULL,
    "key" VARCHAR(160) NOT NULL,
    "description" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "translation_key_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "translation" (
    "id" UUID NOT NULL,
    "translation_key_id" UUID NOT NULL,
    "language_id" UUID NOT NULL,
    "value" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "translation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role" (
    "id" UUID NOT NULL,
    "code" "role_code" NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "description" VARCHAR(300),
    "is_system" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permission" (
    "id" UUID NOT NULL,
    "code" VARCHAR(80) NOT NULL,
    "description" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permission" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permission_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_account" (
    "id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "full_name" VARCHAR(150) NOT NULL,
    "phone" VARCHAR(20),
    "role_id" UUID NOT NULL,
    "status" "account_status" NOT NULL DEFAULT 'active',
    "email_verified_at" TIMESTAMPTZ(6),
    "last_login_at" TIMESTAMPTZ(6),
    "failed_logins" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "preferred_locale" VARCHAR(10) NOT NULL DEFAULT 'en-IN',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "user_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_id" UUID,
    "token_hash" CHAR(64) NOT NULL,
    "ip_address" VARCHAR(45),
    "user_agent" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "fingerprint_hash" CHAR(64) NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "first_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_event" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "email_hash" CHAR(64) NOT NULL,
    "succeeded" BOOLEAN NOT NULL,
    "reason" VARCHAR(60),
    "ip_address" VARCHAR(45),
    "user_agent" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_record" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" VARCHAR(80) NOT NULL,
    "policy_version" VARCHAR(20) NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "ip_address" VARCHAR(45),
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawn_at" TIMESTAMPTZ(6),

    CONSTRAINT "consent_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" UUID NOT NULL,
    "actor_id" UUID,
    "actor_role" "role_code",
    "action" VARCHAR(80) NOT NULL,
    "entity_type" VARCHAR(60) NOT NULL,
    "entity_id" UUID,
    "outcome" "audit_outcome" NOT NULL DEFAULT 'success',
    "metadata" JSONB,
    "ip_address" VARCHAR(45),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account_restriction" (
    "id" UUID NOT NULL,
    "target_user_id" UUID,
    "target_organisation_id" UUID,
    "reason" VARCHAR(500) NOT NULL,
    "imposed_by_id" UUID NOT NULL,
    "imposed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lifted_at" TIMESTAMPTZ(6),

    CONSTRAINT "account_restriction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_block" (
    "id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "blocked_user_id" UUID,
    "blocked_organisation_id" UUID,
    "reason" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "candidate_block_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organisation" (
    "id" UUID NOT NULL,
    "type" "organisation_type" NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "slug" VARCHAR(220) NOT NULL,
    "legal_name" VARCHAR(250),
    "industry_id" UUID,
    "parent_organisation_id" UUID,
    "website" VARCHAR(300),
    "description" TEXT,
    "logo_url" VARCHAR(500),
    "size_band" VARCHAR(20),
    "tax_identifier" VARCHAR(30),
    "registration_number" VARCHAR(40),
    "verification_status" "verification_status" NOT NULL DEFAULT 'unverified',
    "status" "account_status" NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "organisation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organisation_location" (
    "id" UUID NOT NULL,
    "organisation_id" UUID NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "address_line1" VARCHAR(200),
    "address_line2" VARCHAR(200),
    "city_id" UUID NOT NULL,
    "postal_code" VARCHAR(12),
    "is_headquarters" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "organisation_location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organisation_member" (
    "id" UUID NOT NULL,
    "organisation_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "member_role" "member_role" NOT NULL,
    "title" VARCHAR(120),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organisation_member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_profile" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "headline" VARCHAR(200),
    "summary" TEXT,
    "date_of_birth" DATE,
    "gender" VARCHAR(30),
    "city_id" UUID,
    "total_experience_months" INTEGER NOT NULL DEFAULT 0,
    "current_salary" DECIMAL(18,2),
    "expected_salary" DECIMAL(18,2),
    "salary_currency_code" CHAR(3) NOT NULL DEFAULT 'INR',
    "notice_period_days" INTEGER,
    "open_to_work" BOOLEAN NOT NULL DEFAULT true,
    "visibility" "profile_visibility" NOT NULL DEFAULT 'employers_only',
    "show_contact_to_recruiters" BOOLEAN NOT NULL DEFAULT false,
    "completion_score" INTEGER NOT NULL DEFAULT 0,
    "institution_id" UUID,
    "enrolment_number" VARCHAR(40),
    "graduation_year" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "candidate_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_education" (
    "id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "qualification_id" UUID,
    "institution_name" VARCHAR(200) NOT NULL,
    "field_of_study" VARCHAR(150),
    "start_date" DATE,
    "end_date" DATE,
    "grade" VARCHAR(30),
    "is_current" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "candidate_education_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_experience" (
    "id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "company_name" VARCHAR(200) NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "employment_type_id" UUID,
    "location" VARCHAR(150),
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "is_current" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "candidate_experience_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_skill" (
    "candidate_profile_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "proficiency" INTEGER NOT NULL DEFAULT 3,
    "years_used" DECIMAL(4,1),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "candidate_skill_pkey" PRIMARY KEY ("candidate_profile_id","skill_id")
);

-- CreateTable
CREATE TABLE "candidate_language" (
    "candidate_profile_id" UUID NOT NULL,
    "language_id" UUID NOT NULL,
    "proficiency" VARCHAR(20) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "candidate_language_pkey" PRIMARY KEY ("candidate_profile_id","language_id")
);

-- CreateTable
CREATE TABLE "candidate_project" (
    "id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "url" VARCHAR(500),
    "start_date" DATE,
    "end_date" DATE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "candidate_project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_certification" (
    "id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "issuer" VARCHAR(200),
    "credential_id" VARCHAR(120),
    "credential_url" VARCHAR(500),
    "issued_on" DATE,
    "expires_on" DATE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "candidate_certification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resume_template" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(300),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resume_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resume" (
    "id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "resume_template_id" UUID,
    "label" VARCHAR(120) NOT NULL,
    "version" INTEGER NOT NULL,
    "storage_key" VARCHAR(300) NOT NULL,
    "original_file_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "resume_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment" (
    "id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "skill_area" VARCHAR(100),
    "max_score" INTEGER NOT NULL,
    "duration_min" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_assessment" (
    "id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "assessment_id" UUID NOT NULL,
    "score" INTEGER NOT NULL,
    "completed_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "candidate_assessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course" (
    "id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "provider" VARCHAR(150),
    "url" VARCHAR(500),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_enrolment" (
    "id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "progress_percent" INTEGER NOT NULL DEFAULT 0,
    "enrolled_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "course_enrolment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile_view" (
    "id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "viewer_user_id" UUID NOT NULL,
    "context" VARCHAR(60),
    "viewed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "profile_view_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_activity" (
    "id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "type" VARCHAR(60) NOT NULL,
    "description" VARCHAR(300) NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "candidate_activity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_bookmark" (
    "candidate_profile_id" UUID NOT NULL,
    "job_requirement_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_bookmark_pkey" PRIMARY KEY ("candidate_profile_id","job_requirement_id")
);

-- CreateTable
CREATE TABLE "referral" (
    "id" UUID NOT NULL,
    "referrer_user_id" UUID NOT NULL,
    "candidate_profile_id" UUID,
    "job_requirement_id" UUID,
    "referee_email_hash" CHAR(64) NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "converted_at" TIMESTAMPTZ(6),

    CONSTRAINT "referral_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_requirement" (
    "id" UUID NOT NULL,
    "organisation_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "slug" VARCHAR(240) NOT NULL,
    "description" TEXT NOT NULL,
    "responsibilities" TEXT,
    "job_role_id" UUID,
    "employment_type_id" UUID NOT NULL,
    "work_type_id" UUID NOT NULL,
    "city_id" UUID,
    "positions" INTEGER NOT NULL DEFAULT 1,
    "experience_min_months" INTEGER NOT NULL DEFAULT 0,
    "experience_max_months" INTEGER,
    "salary_min" DECIMAL(18,2),
    "salary_max" DECIMAL(18,2),
    "currency_code" CHAR(3) NOT NULL DEFAULT 'INR',
    "salary_period" VARCHAR(10) NOT NULL DEFAULT 'year',
    "is_salary_visible" BOOLEAN NOT NULL DEFAULT true,
    "is_open_to_consultants" BOOLEAN NOT NULL DEFAULT false,
    "status" "job_status" NOT NULL DEFAULT 'draft',
    "published_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "job_requirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_requirement_skill" (
    "job_requirement_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "job_requirement_skill_pkey" PRIMARY KEY ("job_requirement_id","skill_id")
);

-- CreateTable
CREATE TABLE "job_requirement_qualification" (
    "job_requirement_id" UUID NOT NULL,
    "qualification_id" UUID NOT NULL,

    CONSTRAINT "job_requirement_qualification_pkey" PRIMARY KEY ("job_requirement_id","qualification_id")
);

-- CreateTable
CREATE TABLE "job_question" (
    "id" UUID NOT NULL,
    "job_requirement_id" UUID NOT NULL,
    "prompt" VARCHAR(500) NOT NULL,
    "type" "question_type" NOT NULL,
    "options" JSONB,
    "is_required" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_question_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recruiter_assignment" (
    "id" UUID NOT NULL,
    "job_requirement_id" UUID NOT NULL,
    "recruiter_id" UUID NOT NULL,
    "assigned_by_id" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recruiter_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application" (
    "id" UUID NOT NULL,
    "job_requirement_id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "resume_id" UUID,
    "cover_note" TEXT,
    "status" "application_status" NOT NULL DEFAULT 'applied',
    "source" "application_source" NOT NULL DEFAULT 'direct',
    "sourced_by_id" UUID,
    "applied_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status_changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "application_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_answer" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "job_question_id" UUID NOT NULL,
    "answer" JSONB NOT NULL,

    CONSTRAINT "application_answer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_status_history" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "from_status" "application_status",
    "to_status" "application_status" NOT NULL,
    "actor_id" UUID,
    "note" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shortlist_entry" (
    "id" UUID NOT NULL,
    "job_requirement_id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "added_by_id" UUID NOT NULL,
    "sourcing_request_id" UUID,
    "note" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shortlist_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interview" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "round" INTEGER NOT NULL DEFAULT 1,
    "title" VARCHAR(150) NOT NULL,
    "mode" "interview_mode" NOT NULL,
    "scheduled_at" TIMESTAMPTZ(6) NOT NULL,
    "duration_minutes" INTEGER NOT NULL DEFAULT 45,
    "location_or_link" VARCHAR(500),
    "interviewer_id" UUID,
    "scheduled_by_id" UUID NOT NULL,
    "status" "interview_status" NOT NULL DEFAULT 'scheduled',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "interview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interview_feedback" (
    "id" UUID NOT NULL,
    "interview_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "recommendation" "recommendation" NOT NULL,
    "strengths" TEXT,
    "concerns" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interview_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_offer" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "salary" DECIMAL(18,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL DEFAULT 'INR',
    "joining_date" DATE,
    "expires_at" TIMESTAMPTZ(6),
    "status" "offer_status" NOT NULL DEFAULT 'extended',
    "responded_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "job_offer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_search_history" (
    "id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "query" VARCHAR(200),
    "filters" JSONB,
    "result_count" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_search_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gig_request" (
    "id" UUID NOT NULL,
    "posted_by_id" UUID NOT NULL,
    "organisation_id" UUID,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT NOT NULL,
    "city_id" UUID,
    "is_remote" BOOLEAN NOT NULL DEFAULT true,
    "start_window" TIMESTAMPTZ(6) NOT NULL,
    "end_window" TIMESTAMPTZ(6) NOT NULL,
    "pricing_model" "pricing_model" NOT NULL,
    "budget_amount" DECIMAL(18,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL DEFAULT 'INR',
    "status" "gig_status" NOT NULL DEFAULT 'open',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "gig_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gig_request_skill" (
    "gig_request_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,

    CONSTRAINT "gig_request_skill_pkey" PRIMARY KEY ("gig_request_id","skill_id")
);

-- CreateTable
CREATE TABLE "gig_worker_profile" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "headline" VARCHAR(200) NOT NULL,
    "bio" TEXT,
    "pricing_model" "pricing_model" NOT NULL,
    "charge_rate" DECIMAL(18,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL DEFAULT 'INR',
    "is_available" BOOLEAN NOT NULL DEFAULT true,
    "rating_avg" DECIMAL(3,2),
    "rating_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "gig_worker_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gig_worker_skill" (
    "gig_worker_profile_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,

    CONSTRAINT "gig_worker_skill_pkey" PRIMARY KEY ("gig_worker_profile_id","skill_id")
);

-- CreateTable
CREATE TABLE "gig_service_offering" (
    "id" UUID NOT NULL,
    "gig_worker_profile_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "pricing_model" "pricing_model" NOT NULL,
    "rate" DECIMAL(18,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL DEFAULT 'INR',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gig_service_offering_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gig_availability" (
    "id" UUID NOT NULL,
    "gig_worker_profile_id" UUID NOT NULL,
    "available_from" TIMESTAMPTZ(6) NOT NULL,
    "available_to" TIMESTAMPTZ(6) NOT NULL,
    "hours_per_week" INTEGER,

    CONSTRAINT "gig_availability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gig_application" (
    "id" UUID NOT NULL,
    "gig_request_id" UUID NOT NULL,
    "gig_worker_profile_id" UUID NOT NULL,
    "proposal" TEXT,
    "quoted_amount" DECIMAL(18,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL DEFAULT 'INR',
    "status" "gig_application_status" NOT NULL DEFAULT 'applied',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "gig_application_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gig_assignment" (
    "id" UUID NOT NULL,
    "gig_request_id" UUID NOT NULL,
    "gig_worker_profile_id" UUID NOT NULL,
    "status" "assignment_status" NOT NULL DEFAULT 'active',
    "handoff_reference" VARCHAR(120),
    "external_earnings_reference" VARCHAR(120),
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "gig_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gig_favourite" (
    "owner_user_id" UUID NOT NULL,
    "gig_worker_profile_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gig_favourite_pkey" PRIMARY KEY ("owner_user_id","gig_worker_profile_id")
);

-- CreateTable
CREATE TABLE "gig_blacklist" (
    "owner_user_id" UUID NOT NULL,
    "gig_worker_profile_id" UUID NOT NULL,
    "reason" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gig_blacklist_pkey" PRIMARY KEY ("owner_user_id","gig_worker_profile_id")
);

-- CreateTable
CREATE TABLE "gig_rating" (
    "id" UUID NOT NULL,
    "gig_assignment_id" UUID NOT NULL,
    "gig_worker_profile_id" UUID NOT NULL,
    "rater_user_id" UUID NOT NULL,
    "score" INTEGER NOT NULL,
    "comment" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gig_rating_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "licence" (
    "id" UUID NOT NULL,
    "organisation_id" UUID NOT NULL,
    "subscription_id" UUID,
    "name" VARCHAR(120) NOT NULL,
    "seat_limit" INTEGER NOT NULL,
    "devices_per_user" INTEGER NOT NULL DEFAULT 3,
    "sessions_per_user" INTEGER NOT NULL DEFAULT 5,
    "valid_from" TIMESTAMPTZ(6) NOT NULL,
    "valid_to" TIMESTAMPTZ(6) NOT NULL,
    "status" "licence_status" NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "licence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "licence_seat" (
    "id" UUID NOT NULL,
    "licence_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "released_at" TIMESTAMPTZ(6),

    CONSTRAINT "licence_seat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sourcing_request" (
    "id" UUID NOT NULL,
    "job_requirement_id" UUID NOT NULL,
    "consultant_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "message" VARCHAR(2000),
    "target_count" INTEGER NOT NULL DEFAULT 5,
    "status" "sourcing_request_status" NOT NULL DEFAULT 'pending',
    "responded_at" TIMESTAMPTZ(6),
    "decline_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sourcing_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outreach_batch" (
    "id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "organisation_id" UUID,
    "job_requirement_id" UUID,
    "sourcing_request_id" UUID,
    "subject" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "status" "outreach_status" NOT NULL DEFAULT 'draft',
    "credits_consumed" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(6),

    CONSTRAINT "outreach_batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outreach_recipient" (
    "id" UUID NOT NULL,
    "outreach_batch_id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "delivery_status" "delivery_status" NOT NULL DEFAULT 'pending',
    "responded_at" TIMESTAMPTZ(6),

    CONSTRAINT "outreach_recipient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_plan" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "audience" VARCHAR(20) NOT NULL,
    "interval" "billing_interval" NOT NULL,
    "price" DECIMAL(18,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL DEFAULT 'INR',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "subscription_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_entitlement" (
    "id" UUID NOT NULL,
    "subscription_plan_id" UUID NOT NULL,
    "feature" VARCHAR(60) NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "plan_entitlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription" (
    "id" UUID NOT NULL,
    "subscription_plan_id" UUID NOT NULL,
    "organisation_id" UUID,
    "user_id" UUID,
    "status" "subscription_status" NOT NULL DEFAULT 'active',
    "current_period_start" TIMESTAMPTZ(6) NOT NULL,
    "current_period_end" TIMESTAMPTZ(6) NOT NULL,
    "auto_renew" BOOLEAN NOT NULL DEFAULT true,
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet" (
    "id" UUID NOT NULL,
    "organisation_id" UUID,
    "user_id" UUID,
    "balance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "currency_code" CHAR(3) NOT NULL DEFAULT 'INR',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "wallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_ledger_entry" (
    "id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "type" "ledger_entry_type" NOT NULL,
    "reason" "credit_reason" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "balance_after" DECIMAL(18,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "payment_order_id" UUID,
    "reference_type" VARCHAR(40),
    "reference_id" UUID,
    "idempotency_key" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_ledger_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_order" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "subscription_id" UUID,
    "purpose" VARCHAR(40) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "status" "payment_status" NOT NULL DEFAULT 'created',
    "provider" VARCHAR(40) NOT NULL,
    "provider_order_ref" VARCHAR(120),
    "provider_payment_ref" VARCHAR(120),
    "failure_reason" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payment_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice" (
    "id" UUID NOT NULL,
    "payment_order_id" UUID NOT NULL,
    "invoice_number" VARCHAR(30) NOT NULL,
    "billed_to_name" VARCHAR(200) NOT NULL,
    "billed_to_tax_id" VARCHAR(30),
    "subtotal" DECIMAL(18,2) NOT NULL,
    "tax_amount" DECIMAL(18,2) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refund" (
    "id" UUID NOT NULL,
    "payment_order_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "status" "payment_status" NOT NULL DEFAULT 'pending',
    "provider_ref" VARCHAR(120),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile_download" (
    "id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "downloaded_by_id" UUID NOT NULL,
    "credits_consumed" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "profile_download_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preference" (
    "user_id" UUID NOT NULL,
    "email_enabled" BOOLEAN NOT NULL DEFAULT true,
    "sms_enabled" BOOLEAN NOT NULL DEFAULT false,
    "push_enabled" BOOLEAN NOT NULL DEFAULT true,
    "application_updates" BOOLEAN NOT NULL DEFAULT true,
    "job_recommendations" BOOLEAN NOT NULL DEFAULT true,
    "marketing" BOOLEAN NOT NULL DEFAULT false,
    "digest_frequency" VARCHAR(10) NOT NULL DEFAULT 'daily',
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_preference_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "job_alert" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "criteria" JSONB NOT NULL,
    "frequency" VARCHAR(10) NOT NULL DEFAULT 'daily',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "job_alert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" VARCHAR(60) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "link" VARCHAR(500),
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_delivery" (
    "id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "channel" "notification_channel" NOT NULL,
    "status" "delivery_status" NOT NULL DEFAULT 'pending',
    "provider_ref" VARCHAR(120),
    "attempted_at" TIMESTAMPTZ(6),
    "error" VARCHAR(300),

    CONSTRAINT "notification_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "community_post" (
    "id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "topic" VARCHAR(60),
    "is_hidden" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "community_post_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "post_reaction" (
    "community_post_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "reaction" VARCHAR(20) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "post_reaction_pkey" PRIMARY KEY ("community_post_id","user_id")
);

-- CreateTable
CREATE TABLE "support_ticket" (
    "id" UUID NOT NULL,
    "raised_by_id" UUID NOT NULL,
    "assignee_id" UUID,
    "subject" VARCHAR(200) NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "status" "ticket_status" NOT NULL DEFAULT 'open',
    "priority" "ticket_priority" NOT NULL DEFAULT 'normal',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "resolved_at" TIMESTAMPTZ(6),

    CONSTRAINT "support_ticket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_ticket_message" (
    "id" UUID NOT NULL,
    "support_ticket_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "is_internal" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_ticket_message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "faq" (
    "id" UUID NOT NULL,
    "audience" VARCHAR(20) NOT NULL,
    "question" VARCHAR(300) NOT NULL,
    "answer" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "faq_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "referral_event" (
    "id" UUID NOT NULL,
    "referral_id" UUID NOT NULL,
    "event" VARCHAR(40) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referral_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "country_iso_code_key" ON "country"("iso_code");

-- CreateIndex
CREATE UNIQUE INDEX "state_country_id_code_key" ON "state"("country_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "state_country_id_name_key" ON "state"("country_id", "name");

-- CreateIndex
CREATE INDEX "city_name_idx" ON "city"("name");

-- CreateIndex
CREATE UNIQUE INDEX "city_state_id_name_key" ON "city"("state_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "skill_slug_key" ON "skill"("slug");

-- CreateIndex
CREATE INDEX "skill_name_idx" ON "skill"("name");

-- CreateIndex
CREATE UNIQUE INDEX "qualification_slug_key" ON "qualification"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "industry_slug_key" ON "industry"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "job_role_slug_key" ON "job_role"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "employment_type_code_key" ON "employment_type"("code");

-- CreateIndex
CREATE UNIQUE INDEX "work_type_code_key" ON "work_type"("code");

-- CreateIndex
CREATE UNIQUE INDEX "language_iso_code_key" ON "language"("iso_code");

-- CreateIndex
CREATE UNIQUE INDEX "reference_code_category_code_key" ON "reference_code"("category", "code");

-- CreateIndex
CREATE UNIQUE INDEX "translation_key_key_key" ON "translation_key"("key");

-- CreateIndex
CREATE UNIQUE INDEX "translation_translation_key_id_language_id_key" ON "translation"("translation_key_id", "language_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_code_key" ON "role"("code");

-- CreateIndex
CREATE UNIQUE INDEX "permission_code_key" ON "permission"("code");

-- CreateIndex
CREATE UNIQUE INDEX "user_account_email_key" ON "user_account"("email");

-- CreateIndex
CREATE INDEX "user_account_role_id_status_idx" ON "user_account"("role_id", "status");

-- CreateIndex
CREATE INDEX "user_account_created_at_idx" ON "user_account"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "session_token_hash_key" ON "session"("token_hash");

-- CreateIndex
CREATE INDEX "session_user_id_revoked_at_expires_at_idx" ON "session"("user_id", "revoked_at", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "device_user_id_fingerprint_hash_key" ON "device"("user_id", "fingerprint_hash");

-- CreateIndex
CREATE INDEX "login_event_user_id_created_at_idx" ON "login_event"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "login_event_email_hash_created_at_idx" ON "login_event"("email_hash", "created_at");

-- CreateIndex
CREATE INDEX "consent_record_user_id_purpose_idx" ON "consent_record"("user_id", "purpose");

-- CreateIndex
CREATE INDEX "audit_log_entity_type_entity_id_created_at_idx" ON "audit_log"("entity_type", "entity_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_log_actor_id_created_at_idx" ON "audit_log"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_log_action_created_at_idx" ON "audit_log"("action", "created_at");

-- CreateIndex
CREATE INDEX "account_restriction_target_user_id_idx" ON "account_restriction"("target_user_id");

-- CreateIndex
CREATE INDEX "account_restriction_target_organisation_id_idx" ON "account_restriction"("target_organisation_id");

-- CreateIndex
CREATE INDEX "candidate_block_blocked_user_id_idx" ON "candidate_block"("blocked_user_id");

-- CreateIndex
CREATE INDEX "candidate_block_blocked_organisation_id_idx" ON "candidate_block"("blocked_organisation_id");

-- CreateIndex
CREATE UNIQUE INDEX "candidate_block_candidate_profile_id_blocked_user_id_key" ON "candidate_block"("candidate_profile_id", "blocked_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "candidate_block_candidate_profile_id_blocked_organisation_i_key" ON "candidate_block"("candidate_profile_id", "blocked_organisation_id");

-- CreateIndex
CREATE UNIQUE INDEX "organisation_slug_key" ON "organisation"("slug");

-- CreateIndex
CREATE INDEX "organisation_type_status_idx" ON "organisation"("type", "status");

-- CreateIndex
CREATE INDEX "organisation_name_idx" ON "organisation"("name");

-- CreateIndex
CREATE INDEX "organisation_location_organisation_id_idx" ON "organisation_location"("organisation_id");

-- CreateIndex
CREATE INDEX "organisation_member_user_id_is_active_idx" ON "organisation_member"("user_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "organisation_member_organisation_id_user_id_key" ON "organisation_member"("organisation_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "candidate_profile_user_id_key" ON "candidate_profile"("user_id");

-- CreateIndex
CREATE INDEX "candidate_profile_city_id_open_to_work_idx" ON "candidate_profile"("city_id", "open_to_work");

-- CreateIndex
CREATE INDEX "candidate_profile_institution_id_idx" ON "candidate_profile"("institution_id");

-- CreateIndex
CREATE INDEX "candidate_education_candidate_profile_id_idx" ON "candidate_education"("candidate_profile_id");

-- CreateIndex
CREATE INDEX "candidate_experience_candidate_profile_id_idx" ON "candidate_experience"("candidate_profile_id");

-- CreateIndex
CREATE INDEX "candidate_skill_skill_id_idx" ON "candidate_skill"("skill_id");

-- CreateIndex
CREATE INDEX "candidate_project_candidate_profile_id_idx" ON "candidate_project"("candidate_profile_id");

-- CreateIndex
CREATE INDEX "candidate_certification_candidate_profile_id_idx" ON "candidate_certification"("candidate_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "resume_template_code_key" ON "resume_template"("code");

-- CreateIndex
CREATE UNIQUE INDEX "resume_storage_key_key" ON "resume"("storage_key");

-- CreateIndex
CREATE INDEX "resume_candidate_profile_id_is_primary_idx" ON "resume"("candidate_profile_id", "is_primary");

-- CreateIndex
CREATE UNIQUE INDEX "resume_candidate_profile_id_version_key" ON "resume"("candidate_profile_id", "version");

-- CreateIndex
CREATE INDEX "candidate_assessment_candidate_profile_id_idx" ON "candidate_assessment"("candidate_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "course_enrolment_candidate_profile_id_course_id_key" ON "course_enrolment"("candidate_profile_id", "course_id");

-- CreateIndex
CREATE INDEX "profile_view_candidate_profile_id_viewed_at_idx" ON "profile_view"("candidate_profile_id", "viewed_at");

-- CreateIndex
CREATE INDEX "candidate_activity_candidate_profile_id_created_at_idx" ON "candidate_activity"("candidate_profile_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "referral_code_key" ON "referral"("code");

-- CreateIndex
CREATE INDEX "referral_referrer_user_id_idx" ON "referral"("referrer_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "job_requirement_slug_key" ON "job_requirement"("slug");

-- CreateIndex
CREATE INDEX "job_requirement_status_published_at_idx" ON "job_requirement"("status", "published_at" DESC);

-- CreateIndex
CREATE INDEX "job_requirement_organisation_id_status_idx" ON "job_requirement"("organisation_id", "status");

-- CreateIndex
CREATE INDEX "job_requirement_city_id_status_idx" ON "job_requirement"("city_id", "status");

-- CreateIndex
CREATE INDEX "job_requirement_is_open_to_consultants_status_idx" ON "job_requirement"("is_open_to_consultants", "status");

-- CreateIndex
CREATE INDEX "job_requirement_skill_skill_id_idx" ON "job_requirement_skill"("skill_id");

-- CreateIndex
CREATE INDEX "job_question_job_requirement_id_sort_order_idx" ON "job_question"("job_requirement_id", "sort_order");

-- CreateIndex
CREATE INDEX "recruiter_assignment_recruiter_id_idx" ON "recruiter_assignment"("recruiter_id");

-- CreateIndex
CREATE UNIQUE INDEX "recruiter_assignment_job_requirement_id_recruiter_id_key" ON "recruiter_assignment"("job_requirement_id", "recruiter_id");

-- CreateIndex
CREATE INDEX "application_job_requirement_id_status_idx" ON "application"("job_requirement_id", "status");

-- CreateIndex
CREATE INDEX "application_candidate_profile_id_applied_at_idx" ON "application"("candidate_profile_id", "applied_at" DESC);

-- CreateIndex
CREATE INDEX "application_status_status_changed_at_idx" ON "application"("status", "status_changed_at");

-- CreateIndex
CREATE UNIQUE INDEX "application_job_requirement_id_candidate_profile_id_key" ON "application"("job_requirement_id", "candidate_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "application_answer_application_id_job_question_id_key" ON "application_answer"("application_id", "job_question_id");

-- CreateIndex
CREATE INDEX "application_status_history_application_id_created_at_idx" ON "application_status_history"("application_id", "created_at");

-- CreateIndex
CREATE INDEX "application_status_history_to_status_created_at_idx" ON "application_status_history"("to_status", "created_at");

-- CreateIndex
CREATE INDEX "shortlist_entry_sourcing_request_id_idx" ON "shortlist_entry"("sourcing_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "shortlist_entry_job_requirement_id_candidate_profile_id_key" ON "shortlist_entry"("job_requirement_id", "candidate_profile_id");

-- CreateIndex
CREATE INDEX "interview_application_id_idx" ON "interview"("application_id");

-- CreateIndex
CREATE INDEX "interview_scheduled_at_status_idx" ON "interview"("scheduled_at", "status");

-- CreateIndex
CREATE UNIQUE INDEX "interview_feedback_interview_id_author_id_key" ON "interview_feedback"("interview_id", "author_id");

-- CreateIndex
CREATE INDEX "job_offer_application_id_idx" ON "job_offer"("application_id");

-- CreateIndex
CREATE INDEX "job_offer_status_created_at_idx" ON "job_offer"("status", "created_at");

-- CreateIndex
CREATE INDEX "job_search_history_candidate_profile_id_created_at_idx" ON "job_search_history"("candidate_profile_id", "created_at");

-- CreateIndex
CREATE INDEX "gig_request_status_start_window_idx" ON "gig_request"("status", "start_window");

-- CreateIndex
CREATE UNIQUE INDEX "gig_worker_profile_user_id_key" ON "gig_worker_profile"("user_id");

-- CreateIndex
CREATE INDEX "gig_availability_gig_worker_profile_id_available_from_idx" ON "gig_availability"("gig_worker_profile_id", "available_from");

-- CreateIndex
CREATE UNIQUE INDEX "gig_application_gig_request_id_gig_worker_profile_id_key" ON "gig_application"("gig_request_id", "gig_worker_profile_id");

-- CreateIndex
CREATE INDEX "gig_assignment_gig_worker_profile_id_status_idx" ON "gig_assignment"("gig_worker_profile_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "gig_rating_gig_assignment_id_rater_user_id_key" ON "gig_rating"("gig_assignment_id", "rater_user_id");

-- CreateIndex
CREATE INDEX "licence_organisation_id_status_idx" ON "licence"("organisation_id", "status");

-- CreateIndex
CREATE INDEX "licence_seat_licence_id_released_at_idx" ON "licence_seat"("licence_id", "released_at");

-- CreateIndex
CREATE INDEX "licence_seat_user_id_idx" ON "licence_seat"("user_id");

-- CreateIndex
CREATE INDEX "sourcing_request_consultant_id_status_idx" ON "sourcing_request"("consultant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sourcing_request_job_requirement_id_consultant_id_key" ON "sourcing_request"("job_requirement_id", "consultant_id");

-- CreateIndex
CREATE INDEX "outreach_batch_sender_id_created_at_idx" ON "outreach_batch"("sender_id", "created_at");

-- CreateIndex
CREATE INDEX "outreach_recipient_candidate_profile_id_idx" ON "outreach_recipient"("candidate_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "outreach_recipient_outreach_batch_id_candidate_profile_id_key" ON "outreach_recipient"("outreach_batch_id", "candidate_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plan_code_key" ON "subscription_plan"("code");

-- CreateIndex
CREATE UNIQUE INDEX "plan_entitlement_subscription_plan_id_feature_key" ON "plan_entitlement"("subscription_plan_id", "feature");

-- CreateIndex
CREATE INDEX "subscription_organisation_id_status_idx" ON "subscription"("organisation_id", "status");

-- CreateIndex
CREATE INDEX "subscription_user_id_status_idx" ON "subscription"("user_id", "status");

-- CreateIndex
CREATE INDEX "subscription_status_current_period_end_idx" ON "subscription"("status", "current_period_end");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_organisation_id_currency_code_key" ON "wallet"("organisation_id", "currency_code");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_user_id_currency_code_key" ON "wallet"("user_id", "currency_code");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_ledger_entry_idempotency_key_key" ON "wallet_ledger_entry"("idempotency_key");

-- CreateIndex
CREATE INDEX "wallet_ledger_entry_wallet_id_created_at_idx" ON "wallet_ledger_entry"("wallet_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "payment_order_provider_order_ref_key" ON "payment_order"("provider_order_ref");

-- CreateIndex
CREATE INDEX "payment_order_user_id_created_at_idx" ON "payment_order"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "payment_order_status_created_at_idx" ON "payment_order"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_payment_order_id_key" ON "invoice"("payment_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_invoice_number_key" ON "invoice"("invoice_number");

-- CreateIndex
CREATE INDEX "refund_payment_order_id_idx" ON "refund"("payment_order_id");

-- CreateIndex
CREATE INDEX "profile_download_downloaded_by_id_created_at_idx" ON "profile_download"("downloaded_by_id", "created_at");

-- CreateIndex
CREATE INDEX "profile_download_candidate_profile_id_idx" ON "profile_download"("candidate_profile_id");

-- CreateIndex
CREATE INDEX "job_alert_user_id_idx" ON "job_alert"("user_id");

-- CreateIndex
CREATE INDEX "notification_user_id_read_at_created_at_idx" ON "notification"("user_id", "read_at", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notification_delivery_status_attempted_at_idx" ON "notification_delivery"("status", "attempted_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_delivery_notification_id_channel_key" ON "notification_delivery"("notification_id", "channel");

-- CreateIndex
CREATE INDEX "community_post_created_at_idx" ON "community_post"("created_at" DESC);

-- CreateIndex
CREATE INDEX "support_ticket_status_priority_created_at_idx" ON "support_ticket"("status", "priority", "created_at");

-- CreateIndex
CREATE INDEX "support_ticket_raised_by_id_idx" ON "support_ticket"("raised_by_id");

-- CreateIndex
CREATE INDEX "support_ticket_message_support_ticket_id_created_at_idx" ON "support_ticket_message"("support_ticket_id", "created_at");

-- CreateIndex
CREATE INDEX "faq_audience_sort_order_idx" ON "faq"("audience", "sort_order");

-- CreateIndex
CREATE INDEX "referral_event_referral_id_created_at_idx" ON "referral_event"("referral_id", "created_at");

-- AddForeignKey
ALTER TABLE "state" ADD CONSTRAINT "state_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "country"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "city" ADD CONSTRAINT "city_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "state"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "translation" ADD CONSTRAINT "translation_translation_key_id_fkey" FOREIGN KEY ("translation_key_id") REFERENCES "translation_key"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "translation" ADD CONSTRAINT "translation_language_id_fkey" FOREIGN KEY ("language_id") REFERENCES "language"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permission" ADD CONSTRAINT "role_permission_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permission" ADD CONSTRAINT "role_permission_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_account" ADD CONSTRAINT "user_account_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device" ADD CONSTRAINT "device_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "login_event" ADD CONSTRAINT "login_event_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_record" ADD CONSTRAINT "consent_record_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_restriction" ADD CONSTRAINT "account_restriction_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_restriction" ADD CONSTRAINT "account_restriction_target_organisation_id_fkey" FOREIGN KEY ("target_organisation_id") REFERENCES "organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_restriction" ADD CONSTRAINT "account_restriction_imposed_by_id_fkey" FOREIGN KEY ("imposed_by_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_block" ADD CONSTRAINT "candidate_block_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_block" ADD CONSTRAINT "candidate_block_blocked_user_id_fkey" FOREIGN KEY ("blocked_user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_block" ADD CONSTRAINT "candidate_block_blocked_organisation_id_fkey" FOREIGN KEY ("blocked_organisation_id") REFERENCES "organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organisation" ADD CONSTRAINT "organisation_industry_id_fkey" FOREIGN KEY ("industry_id") REFERENCES "industry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organisation" ADD CONSTRAINT "organisation_parent_organisation_id_fkey" FOREIGN KEY ("parent_organisation_id") REFERENCES "organisation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organisation_location" ADD CONSTRAINT "organisation_location_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organisation_location" ADD CONSTRAINT "organisation_location_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "city"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organisation_member" ADD CONSTRAINT "organisation_member_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organisation_member" ADD CONSTRAINT "organisation_member_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_profile" ADD CONSTRAINT "candidate_profile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_profile" ADD CONSTRAINT "candidate_profile_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "city"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_profile" ADD CONSTRAINT "candidate_profile_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "organisation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_education" ADD CONSTRAINT "candidate_education_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_education" ADD CONSTRAINT "candidate_education_qualification_id_fkey" FOREIGN KEY ("qualification_id") REFERENCES "qualification"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_experience" ADD CONSTRAINT "candidate_experience_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_experience" ADD CONSTRAINT "candidate_experience_employment_type_id_fkey" FOREIGN KEY ("employment_type_id") REFERENCES "employment_type"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_skill" ADD CONSTRAINT "candidate_skill_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_skill" ADD CONSTRAINT "candidate_skill_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_language" ADD CONSTRAINT "candidate_language_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_language" ADD CONSTRAINT "candidate_language_language_id_fkey" FOREIGN KEY ("language_id") REFERENCES "language"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_project" ADD CONSTRAINT "candidate_project_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_certification" ADD CONSTRAINT "candidate_certification_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resume" ADD CONSTRAINT "resume_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resume" ADD CONSTRAINT "resume_resume_template_id_fkey" FOREIGN KEY ("resume_template_id") REFERENCES "resume_template"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_assessment" ADD CONSTRAINT "candidate_assessment_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_assessment" ADD CONSTRAINT "candidate_assessment_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_enrolment" ADD CONSTRAINT "course_enrolment_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_enrolment" ADD CONSTRAINT "course_enrolment_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_view" ADD CONSTRAINT "profile_view_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_view" ADD CONSTRAINT "profile_view_viewer_user_id_fkey" FOREIGN KEY ("viewer_user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_activity" ADD CONSTRAINT "candidate_activity_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_bookmark" ADD CONSTRAINT "job_bookmark_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_bookmark" ADD CONSTRAINT "job_bookmark_job_requirement_id_fkey" FOREIGN KEY ("job_requirement_id") REFERENCES "job_requirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referral" ADD CONSTRAINT "referral_referrer_user_id_fkey" FOREIGN KEY ("referrer_user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referral" ADD CONSTRAINT "referral_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referral" ADD CONSTRAINT "referral_job_requirement_id_fkey" FOREIGN KEY ("job_requirement_id") REFERENCES "job_requirement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_requirement" ADD CONSTRAINT "job_requirement_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_requirement" ADD CONSTRAINT "job_requirement_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_requirement" ADD CONSTRAINT "job_requirement_job_role_id_fkey" FOREIGN KEY ("job_role_id") REFERENCES "job_role"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_requirement" ADD CONSTRAINT "job_requirement_employment_type_id_fkey" FOREIGN KEY ("employment_type_id") REFERENCES "employment_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_requirement" ADD CONSTRAINT "job_requirement_work_type_id_fkey" FOREIGN KEY ("work_type_id") REFERENCES "work_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_requirement" ADD CONSTRAINT "job_requirement_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "city"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_requirement_skill" ADD CONSTRAINT "job_requirement_skill_job_requirement_id_fkey" FOREIGN KEY ("job_requirement_id") REFERENCES "job_requirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_requirement_skill" ADD CONSTRAINT "job_requirement_skill_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_requirement_qualification" ADD CONSTRAINT "job_requirement_qualification_job_requirement_id_fkey" FOREIGN KEY ("job_requirement_id") REFERENCES "job_requirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_requirement_qualification" ADD CONSTRAINT "job_requirement_qualification_qualification_id_fkey" FOREIGN KEY ("qualification_id") REFERENCES "qualification"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_question" ADD CONSTRAINT "job_question_job_requirement_id_fkey" FOREIGN KEY ("job_requirement_id") REFERENCES "job_requirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recruiter_assignment" ADD CONSTRAINT "recruiter_assignment_job_requirement_id_fkey" FOREIGN KEY ("job_requirement_id") REFERENCES "job_requirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recruiter_assignment" ADD CONSTRAINT "recruiter_assignment_recruiter_id_fkey" FOREIGN KEY ("recruiter_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recruiter_assignment" ADD CONSTRAINT "recruiter_assignment_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application" ADD CONSTRAINT "application_job_requirement_id_fkey" FOREIGN KEY ("job_requirement_id") REFERENCES "job_requirement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application" ADD CONSTRAINT "application_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application" ADD CONSTRAINT "application_resume_id_fkey" FOREIGN KEY ("resume_id") REFERENCES "resume"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application" ADD CONSTRAINT "application_sourced_by_id_fkey" FOREIGN KEY ("sourced_by_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_answer" ADD CONSTRAINT "application_answer_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_answer" ADD CONSTRAINT "application_answer_job_question_id_fkey" FOREIGN KEY ("job_question_id") REFERENCES "job_question"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_status_history" ADD CONSTRAINT "application_status_history_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_status_history" ADD CONSTRAINT "application_status_history_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shortlist_entry" ADD CONSTRAINT "shortlist_entry_job_requirement_id_fkey" FOREIGN KEY ("job_requirement_id") REFERENCES "job_requirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shortlist_entry" ADD CONSTRAINT "shortlist_entry_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shortlist_entry" ADD CONSTRAINT "shortlist_entry_added_by_id_fkey" FOREIGN KEY ("added_by_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shortlist_entry" ADD CONSTRAINT "shortlist_entry_sourcing_request_id_fkey" FOREIGN KEY ("sourcing_request_id") REFERENCES "sourcing_request"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview" ADD CONSTRAINT "interview_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview" ADD CONSTRAINT "interview_interviewer_id_fkey" FOREIGN KEY ("interviewer_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview" ADD CONSTRAINT "interview_scheduled_by_id_fkey" FOREIGN KEY ("scheduled_by_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_feedback" ADD CONSTRAINT "interview_feedback_interview_id_fkey" FOREIGN KEY ("interview_id") REFERENCES "interview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_feedback" ADD CONSTRAINT "interview_feedback_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_offer" ADD CONSTRAINT "job_offer_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_offer" ADD CONSTRAINT "job_offer_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_search_history" ADD CONSTRAINT "job_search_history_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_request" ADD CONSTRAINT "gig_request_posted_by_id_fkey" FOREIGN KEY ("posted_by_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_request" ADD CONSTRAINT "gig_request_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_request" ADD CONSTRAINT "gig_request_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "city"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_request_skill" ADD CONSTRAINT "gig_request_skill_gig_request_id_fkey" FOREIGN KEY ("gig_request_id") REFERENCES "gig_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_request_skill" ADD CONSTRAINT "gig_request_skill_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_worker_profile" ADD CONSTRAINT "gig_worker_profile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_worker_skill" ADD CONSTRAINT "gig_worker_skill_gig_worker_profile_id_fkey" FOREIGN KEY ("gig_worker_profile_id") REFERENCES "gig_worker_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_worker_skill" ADD CONSTRAINT "gig_worker_skill_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_service_offering" ADD CONSTRAINT "gig_service_offering_gig_worker_profile_id_fkey" FOREIGN KEY ("gig_worker_profile_id") REFERENCES "gig_worker_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_availability" ADD CONSTRAINT "gig_availability_gig_worker_profile_id_fkey" FOREIGN KEY ("gig_worker_profile_id") REFERENCES "gig_worker_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_application" ADD CONSTRAINT "gig_application_gig_request_id_fkey" FOREIGN KEY ("gig_request_id") REFERENCES "gig_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_application" ADD CONSTRAINT "gig_application_gig_worker_profile_id_fkey" FOREIGN KEY ("gig_worker_profile_id") REFERENCES "gig_worker_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_assignment" ADD CONSTRAINT "gig_assignment_gig_request_id_fkey" FOREIGN KEY ("gig_request_id") REFERENCES "gig_request"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_assignment" ADD CONSTRAINT "gig_assignment_gig_worker_profile_id_fkey" FOREIGN KEY ("gig_worker_profile_id") REFERENCES "gig_worker_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_favourite" ADD CONSTRAINT "gig_favourite_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_favourite" ADD CONSTRAINT "gig_favourite_gig_worker_profile_id_fkey" FOREIGN KEY ("gig_worker_profile_id") REFERENCES "gig_worker_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_blacklist" ADD CONSTRAINT "gig_blacklist_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_blacklist" ADD CONSTRAINT "gig_blacklist_gig_worker_profile_id_fkey" FOREIGN KEY ("gig_worker_profile_id") REFERENCES "gig_worker_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_rating" ADD CONSTRAINT "gig_rating_gig_assignment_id_fkey" FOREIGN KEY ("gig_assignment_id") REFERENCES "gig_assignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_rating" ADD CONSTRAINT "gig_rating_gig_worker_profile_id_fkey" FOREIGN KEY ("gig_worker_profile_id") REFERENCES "gig_worker_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_rating" ADD CONSTRAINT "gig_rating_rater_user_id_fkey" FOREIGN KEY ("rater_user_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "licence" ADD CONSTRAINT "licence_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "licence" ADD CONSTRAINT "licence_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "licence_seat" ADD CONSTRAINT "licence_seat_licence_id_fkey" FOREIGN KEY ("licence_id") REFERENCES "licence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "licence_seat" ADD CONSTRAINT "licence_seat_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sourcing_request" ADD CONSTRAINT "sourcing_request_job_requirement_id_fkey" FOREIGN KEY ("job_requirement_id") REFERENCES "job_requirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sourcing_request" ADD CONSTRAINT "sourcing_request_consultant_id_fkey" FOREIGN KEY ("consultant_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sourcing_request" ADD CONSTRAINT "sourcing_request_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outreach_batch" ADD CONSTRAINT "outreach_batch_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outreach_batch" ADD CONSTRAINT "outreach_batch_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outreach_batch" ADD CONSTRAINT "outreach_batch_job_requirement_id_fkey" FOREIGN KEY ("job_requirement_id") REFERENCES "job_requirement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outreach_batch" ADD CONSTRAINT "outreach_batch_sourcing_request_id_fkey" FOREIGN KEY ("sourcing_request_id") REFERENCES "sourcing_request"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outreach_recipient" ADD CONSTRAINT "outreach_recipient_outreach_batch_id_fkey" FOREIGN KEY ("outreach_batch_id") REFERENCES "outreach_batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outreach_recipient" ADD CONSTRAINT "outreach_recipient_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_entitlement" ADD CONSTRAINT "plan_entitlement_subscription_plan_id_fkey" FOREIGN KEY ("subscription_plan_id") REFERENCES "subscription_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_subscription_plan_id_fkey" FOREIGN KEY ("subscription_plan_id") REFERENCES "subscription_plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet" ADD CONSTRAINT "wallet_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet" ADD CONSTRAINT "wallet_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_ledger_entry" ADD CONSTRAINT "wallet_ledger_entry_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_ledger_entry" ADD CONSTRAINT "wallet_ledger_entry_payment_order_id_fkey" FOREIGN KEY ("payment_order_id") REFERENCES "payment_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_order" ADD CONSTRAINT "payment_order_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_order" ADD CONSTRAINT "payment_order_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_payment_order_id_fkey" FOREIGN KEY ("payment_order_id") REFERENCES "payment_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund" ADD CONSTRAINT "refund_payment_order_id_fkey" FOREIGN KEY ("payment_order_id") REFERENCES "payment_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_download" ADD CONSTRAINT "profile_download_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_download" ADD CONSTRAINT "profile_download_downloaded_by_id_fkey" FOREIGN KEY ("downloaded_by_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preference" ADD CONSTRAINT "notification_preference_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_alert" ADD CONSTRAINT "job_alert_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_delivery" ADD CONSTRAINT "notification_delivery_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notification"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_post" ADD CONSTRAINT "community_post_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_reaction" ADD CONSTRAINT "post_reaction_community_post_id_fkey" FOREIGN KEY ("community_post_id") REFERENCES "community_post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_reaction" ADD CONSTRAINT "post_reaction_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_ticket" ADD CONSTRAINT "support_ticket_raised_by_id_fkey" FOREIGN KEY ("raised_by_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_ticket" ADD CONSTRAINT "support_ticket_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_ticket_message" ADD CONSTRAINT "support_ticket_message_support_ticket_id_fkey" FOREIGN KEY ("support_ticket_id") REFERENCES "support_ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_ticket_message" ADD CONSTRAINT "support_ticket_message_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referral_event" ADD CONSTRAINT "referral_event_referral_id_fkey" FOREIGN KEY ("referral_id") REFERENCES "referral"("id") ON DELETE CASCADE ON UPDATE CASCADE;
