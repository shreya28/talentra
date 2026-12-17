-- 07 Jobs and applications (module M03): requirements, questionnaires, applications, pipeline history,
-- interviews, offers; Tier 2 shortlists, referrals, search history and job alerts.

CREATE TABLE questionnaire (
  id bigint GENERATED ALWAYS AS IDENTITY,
  organisation_id bigint NOT NULL,
  title varchar(150) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_questionnaire PRIMARY KEY (id),
  CONSTRAINT fk_questionnaire_organisation_id FOREIGN KEY (organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
COMMENT ON TABLE questionnaire IS 'A reusable set of screening questions owned by an organisation (REQ-020). {module:M03, delete:hard}';
COMMENT ON COLUMN questionnaire.title IS 'Name shown to the employer. e.g. Warehouse supervisor screening';

CREATE TABLE questionnaire_question (
  id bigint GENERATED ALWAYS AS IDENTITY,
  questionnaire_id bigint NOT NULL,
  question_text varchar(500) NOT NULL,
  answer_type_id bigint NOT NULL,
  is_mandatory boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_questionnaire_question PRIMARY KEY (id),
  CONSTRAINT fk_questionnaire_question_questionnaire_id FOREIGN KEY (questionnaire_id) REFERENCES questionnaire (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_questionnaire_question_answer_type_id FOREIGN KEY (answer_type_id) REFERENCES answer_type (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX idx_questionnaire_question_questionnaire_id ON questionnaire_question (questionnaire_id, sort_order);
COMMENT ON TABLE questionnaire_question IS 'One screening question. {module:M03, delete:hard}';
COMMENT ON COLUMN questionnaire_question.question_text IS 'The question as shown to candidates. e.g. Do you hold a valid forklift licence?';

CREATE TABLE questionnaire_option (
  id bigint GENERATED ALWAYS AS IDENTITY,
  questionnaire_question_id bigint NOT NULL,
  option_text varchar(200) NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_questionnaire_option PRIMARY KEY (id),
  CONSTRAINT uq_questionnaire_option_questionnaire_question_id_option_text UNIQUE (questionnaire_question_id, option_text),
  CONSTRAINT fk_questionnaire_option_questionnaire_question_id FOREIGN KEY (questionnaire_question_id) REFERENCES questionnaire_question (id) ON UPDATE RESTRICT ON DELETE CASCADE
);
COMMENT ON TABLE questionnaire_option IS 'Choices for a single-choice question (multi-valued attribute split into its own table). {module:M03, delete:hard}';

CREATE TABLE job_requirement (
  id bigint GENERATED ALWAYS AS IDENTITY,
  public_ref uuid NOT NULL DEFAULT gen_random_uuid(),
  organisation_id bigint NOT NULL,
  posted_by_user_account_id bigint NOT NULL,
  job_category_id bigint NOT NULL,
  job_role_id bigint NOT NULL,
  title varchar(200) NOT NULL,
  description varchar(20000) NOT NULL,
  language_id bigint NOT NULL,
  employment_type_id bigint NOT NULL,
  work_type_id bigint NOT NULL,
  city_id bigint,
  positions_total integer NOT NULL,
  positions_filled integer NOT NULL DEFAULT 0,
  salary_min numeric(14,2),
  salary_max numeric(14,2),
  salary_currency_id bigint,
  experience_min_months integer NOT NULL DEFAULT 0,
  experience_max_months integer,
  job_requirement_status_id bigint NOT NULL,
  is_open_to_consultant boolean NOT NULL DEFAULT false,
  questionnaire_id bigint,
  published_at timestamptz,
  closes_at timestamptz,
  search_document tsvector NOT NULL GENERATED ALWAYS AS (to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(description, ''))) STORED,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_job_requirement PRIMARY KEY (id),
  CONSTRAINT uq_job_requirement_public_ref UNIQUE (public_ref),
  CONSTRAINT fk_job_requirement_organisation_id FOREIGN KEY (organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_requirement_posted_by_user_account_id FOREIGN KEY (posted_by_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_requirement_job_category_id FOREIGN KEY (job_category_id) REFERENCES job_category (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_requirement_job_role_id FOREIGN KEY (job_role_id) REFERENCES job_role (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_requirement_language_id FOREIGN KEY (language_id) REFERENCES language (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_requirement_employment_type_id FOREIGN KEY (employment_type_id) REFERENCES employment_type (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_requirement_work_type_id FOREIGN KEY (work_type_id) REFERENCES work_type (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_requirement_city_id FOREIGN KEY (city_id) REFERENCES city (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_requirement_salary_currency_id FOREIGN KEY (salary_currency_id) REFERENCES currency (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_requirement_job_requirement_status_id FOREIGN KEY (job_requirement_status_id) REFERENCES job_requirement_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_requirement_questionnaire_id FOREIGN KEY (questionnaire_id) REFERENCES questionnaire (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_job_requirement_positions CHECK (positions_total > 0 AND positions_filled BETWEEN 0 AND positions_total),
  CONSTRAINT ck_job_requirement_salary CHECK (
    (salary_min IS NULL AND salary_max IS NULL AND salary_currency_id IS NULL)
    OR (salary_currency_id IS NOT NULL AND salary_min >= 0 AND (salary_max IS NULL OR salary_max >= salary_min))),
  CONSTRAINT ck_job_requirement_experience CHECK (experience_min_months >= 0 AND (experience_max_months IS NULL OR experience_max_months >= experience_min_months)),
  CONSTRAINT ck_job_requirement_dates CHECK (closes_at IS NULL OR published_at IS NULL OR closes_at > published_at),
  CONSTRAINT ck_job_requirement_title CHECK (length(btrim(title)) > 0)
);
CREATE INDEX idx_job_requirement_organisation_id ON job_requirement (organisation_id, job_requirement_status_id);
CREATE INDEX idx_job_requirement_published_search ON job_requirement (job_category_id, city_id, published_at DESC) WHERE published_at IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX idx_job_requirement_search_document ON job_requirement USING gin (search_document);
CREATE INDEX idx_job_requirement_is_open_to_consultant ON job_requirement (organisation_id) WHERE is_open_to_consultant AND deleted_at IS NULL;
COMMENT ON TABLE job_requirement IS 'A job an employer wants filled (REQ-039). Status moves only along job_requirement_status_transition; changes are copied to job_requirement_status_history. Soft-deleted. {module:M03, delete:soft}';
COMMENT ON COLUMN job_requirement.posted_by_user_account_id IS 'Employer or mapped recruiter who created it. e.g. 2051';
COMMENT ON COLUMN job_requirement.title IS 'Job title as advertised. e.g. Warehouse Supervisor';
COMMENT ON COLUMN job_requirement.description IS 'Full advert text in language_id. e.g. Lead a team of 12 pickers...';
COMMENT ON COLUMN job_requirement.language_id IS 'Language the advert is written in (rule group 7). e.g. en';
COMMENT ON COLUMN job_requirement.city_id IS 'Work location. NULL: fully remote. e.g. Chennai';
COMMENT ON COLUMN job_requirement.positions_total IS 'Number of people to hire. e.g. 3';
COMMENT ON COLUMN job_requirement.positions_filled IS 'Hires so far; the requirement moves to filled when it reaches positions_total. e.g. 1';
COMMENT ON COLUMN job_requirement.salary_min IS 'Lower bound of annual pay. NULL: salary not disclosed. e.g. 360000.00';
COMMENT ON COLUMN job_requirement.salary_max IS 'Upper bound of annual pay. NULL: no upper bound given or not disclosed. e.g. 480000.00';
COMMENT ON COLUMN job_requirement.salary_currency_id IS 'Currency of the salary. NULL exactly when salary is not disclosed. e.g. INR';
COMMENT ON COLUMN job_requirement.experience_max_months IS 'Most experience wanted. NULL: no upper limit. e.g. 96';
COMMENT ON COLUMN job_requirement.is_open_to_consultant IS 'True when consultants may ask to source for it (REQ-032). e.g. false';
COMMENT ON COLUMN job_requirement.questionnaire_id IS 'Screening questions applicants answer. NULL: no screening. e.g. 18';
COMMENT ON COLUMN job_requirement.published_at IS 'First publication time. NULL: never published. e.g. 2026-12-01 09:00:00+00';
COMMENT ON COLUMN job_requirement.closes_at IS 'Application deadline. NULL: open until closed by hand. e.g. 2026-12-31 18:30:00+00';
COMMENT ON COLUMN job_requirement.search_document IS 'Derived full-text vector of title and description, for job search (stored, generated).';
COMMENT ON COLUMN job_requirement.deleted_at IS 'Soft-delete time. NULL: live. e.g. 2026-12-01 00:00:00+00';

CREATE TABLE job_requirement_skill (
  id bigint GENERATED ALWAYS AS IDENTITY,
  job_requirement_id bigint NOT NULL,
  skill_id bigint NOT NULL,
  is_mandatory boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_job_requirement_skill PRIMARY KEY (id),
  CONSTRAINT uq_job_requirement_skill_job_requirement_id_skill_id UNIQUE (job_requirement_id, skill_id),
  CONSTRAINT fk_job_requirement_skill_job_requirement_id FOREIGN KEY (job_requirement_id) REFERENCES job_requirement (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_job_requirement_skill_skill_id FOREIGN KEY (skill_id) REFERENCES skill (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX idx_job_requirement_skill_skill_id ON job_requirement_skill (skill_id);
COMMENT ON TABLE job_requirement_skill IS 'A skill a job asks for, mandatory or nice-to-have. {module:M03, delete:hard}';

CREATE TABLE job_requirement_status_history (
  id bigint GENERATED ALWAYS AS IDENTITY,
  job_requirement_id bigint NOT NULL,
  from_status_id bigint,
  to_status_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_job_requirement_status_history PRIMARY KEY (id),
  CONSTRAINT fk_job_requirement_status_history_job_requirement_id FOREIGN KEY (job_requirement_id) REFERENCES job_requirement (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_requirement_status_history_from_status_id FOREIGN KEY (from_status_id) REFERENCES job_requirement_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_requirement_status_history_to_status_id FOREIGN KEY (to_status_id) REFERENCES job_requirement_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX idx_job_requirement_status_history_job_requirement_id ON job_requirement_status_history (job_requirement_id, created_at);
COMMENT ON TABLE job_requirement_status_history IS 'Append-only history of requirement status changes, written by trigger (history design: audit table per stateful entity, D-020). {module:M03, delete:never, append_only:true}';
COMMENT ON COLUMN job_requirement_status_history.from_status_id IS 'Status before the change. NULL: the row was just created. e.g. draft';

CREATE TABLE job_application (
  id bigint GENERATED ALWAYS AS IDENTITY,
  job_requirement_id bigint NOT NULL,
  candidate_profile_id bigint NOT NULL,
  submitted_by_user_account_id bigint NOT NULL,
  consultant_request_id bigint,
  application_status_id bigint NOT NULL,
  resume_version_id bigint,
  cover_note varchar(2000),
  status_changed_at timestamptz NOT NULL DEFAULT now(),
  withdrawn_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_job_application PRIMARY KEY (id),
  CONSTRAINT fk_job_application_job_requirement_id FOREIGN KEY (job_requirement_id) REFERENCES job_requirement (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_application_candidate_profile_id FOREIGN KEY (candidate_profile_id) REFERENCES candidate_profile (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_application_submitted_by_user_account_id FOREIGN KEY (submitted_by_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_application_application_status_id FOREIGN KEY (application_status_id) REFERENCES application_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_application_resume_version_id FOREIGN KEY (resume_version_id) REFERENCES resume_version (id) ON UPDATE RESTRICT ON DELETE SET NULL,
  CONSTRAINT ck_job_application_withdrawn_at CHECK (withdrawn_at IS NULL OR withdrawn_at >= created_at)
);
CREATE UNIQUE INDEX uq_job_application_job_requirement_id_candidate_profile_id ON job_application (job_requirement_id, candidate_profile_id) WHERE withdrawn_at IS NULL;
CREATE INDEX idx_job_application_candidate_profile_id ON job_application (candidate_profile_id, created_at DESC);
-- Found by the full-scale query set (Q10, D-028): foreign keys that are queried or that a delete must follow.
CREATE INDEX idx_job_application_consultant_request_id ON job_application (consultant_request_id) WHERE consultant_request_id IS NOT NULL;
CREATE INDEX idx_job_application_resume_version_id ON job_application (resume_version_id) WHERE resume_version_id IS NOT NULL;
CREATE INDEX idx_job_application_job_requirement_id_status ON job_application (job_requirement_id, application_status_id);
CREATE INDEX idx_job_application_created_at ON job_application USING brin (created_at);
COMMENT ON TABLE job_application IS 'A candidate''s application to a requirement (REQ-040). One live application per candidate and requirement; re-applying is allowed only after withdrawal (A-09). Not partitioned at laptop scale; full-scale plan in D-019. {module:M03, delete:never}';
COMMENT ON COLUMN job_application.submitted_by_user_account_id IS 'The candidate, or the consultant who submitted on their behalf (WF-07). e.g. 1042';
COMMENT ON COLUMN job_application.consultant_request_id IS 'Accepted consultant request this submission was made under. NULL: candidate applied directly. e.g. 501';
COMMENT ON COLUMN job_application.resume_version_id IS 'Resume sent with the application. NULL: profile only, or the resume was later deleted. e.g. 88';
COMMENT ON COLUMN job_application.cover_note IS 'Message to the employer. NULL: none written. e.g. I have run a 10-person team... {class:personal, mask:none, retain:3y_inactive}';
COMMENT ON COLUMN job_application.status_changed_at IS 'Time of the latest status change; denormalised from the history for fast pipeline ageing queries. e.g. 2026-12-03 11:00:00+00';
COMMENT ON COLUMN job_application.withdrawn_at IS 'When the candidate withdrew. NULL: not withdrawn. e.g. 2026-12-04 08:00:00+00';

CREATE TABLE application_answer (
  id bigint GENERATED ALWAYS AS IDENTITY,
  job_application_id bigint NOT NULL,
  questionnaire_question_id bigint NOT NULL,
  answer_text varchar(2000) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_application_answer PRIMARY KEY (id),
  CONSTRAINT uq_application_answer_application_question UNIQUE (job_application_id, questionnaire_question_id),
  CONSTRAINT fk_application_answer_job_application_id FOREIGN KEY (job_application_id) REFERENCES job_application (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_application_answer_questionnaire_question_id FOREIGN KEY (questionnaire_question_id) REFERENCES questionnaire_question (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
COMMENT ON TABLE application_answer IS 'An applicant''s answer to one screening question. {module:M03, delete:hard}';
COMMENT ON COLUMN application_answer.answer_text IS 'Answer as entered; choices are stored as the option text. e.g. Yes {class:personal, mask:none, retain:3y_inactive}';

CREATE TABLE application_status_history (
  id bigint GENERATED ALWAYS AS IDENTITY,
  job_application_id bigint NOT NULL,
  from_status_id bigint,
  to_status_id bigint NOT NULL,
  reason varchar(300),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_application_status_history PRIMARY KEY (id, created_at),
  CONSTRAINT fk_application_status_history_job_application_id FOREIGN KEY (job_application_id) REFERENCES job_application (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_application_status_history_from_status_id FOREIGN KEY (from_status_id) REFERENCES application_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_application_status_history_to_status_id FOREIGN KEY (to_status_id) REFERENCES application_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT
) PARTITION BY RANGE (created_at);
CREATE INDEX idx_application_status_history_job_application_id ON application_status_history (job_application_id, created_at);
COMMENT ON TABLE application_status_history IS 'Append-only pipeline history, one row per status change, written by trigger. Monthly partitions (the highest-volume history table). Feeds time-to-hire and funnel analytics. {module:M03, delete:never, append_only:true}';
COMMENT ON COLUMN application_status_history.from_status_id IS 'Status before. NULL: the application was just created. e.g. applied';
COMMENT ON COLUMN application_status_history.reason IS 'Why, for rejections and withdrawals. NULL: no reason recorded. e.g. Notice period too long';

CREATE TABLE interview (
  id bigint GENERATED ALWAYS AS IDENTITY,
  job_application_id bigint NOT NULL,
  scheduled_at timestamptz NOT NULL,
  duration_minutes smallint NOT NULL DEFAULT 30,
  interview_mode_id bigint NOT NULL,
  interviewer_user_account_id bigint,
  is_cancelled boolean NOT NULL DEFAULT false,
  outcome_note varchar(1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_interview PRIMARY KEY (id),
  CONSTRAINT fk_interview_job_application_id FOREIGN KEY (job_application_id) REFERENCES job_application (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_interview_interview_mode_id FOREIGN KEY (interview_mode_id) REFERENCES interview_mode (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_interview_interviewer_user_account_id FOREIGN KEY (interviewer_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_interview_duration_minutes CHECK (duration_minutes BETWEEN 5 AND 480)
);
CREATE INDEX idx_interview_job_application_id ON interview (job_application_id);
COMMENT ON TABLE interview IS 'A scheduled interview for an application. {module:M03, delete:never}';
COMMENT ON COLUMN interview.interviewer_user_account_id IS 'Platform user conducting it. NULL: interviewer is not a platform user. e.g. 2051';
COMMENT ON COLUMN interview.outcome_note IS 'Interviewer''s note. NULL: not yet held or no note. e.g. Strong on inventory systems {class:confidential, mask:none, retain:3y_inactive}';

CREATE TABLE offer (
  id bigint GENERATED ALWAYS AS IDENTITY,
  job_application_id bigint NOT NULL,
  offer_status_id bigint NOT NULL,
  offered_salary_amount numeric(14,2) NOT NULL,
  currency_id bigint NOT NULL,
  joining_date date,
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_offer PRIMARY KEY (id),
  CONSTRAINT fk_offer_job_application_id FOREIGN KEY (job_application_id) REFERENCES job_application (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_offer_offer_status_id FOREIGN KEY (offer_status_id) REFERENCES offer_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_offer_currency_id FOREIGN KEY (currency_id) REFERENCES currency (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_offer_offered_salary_amount CHECK (offered_salary_amount > 0)
);
CREATE UNIQUE INDEX uq_offer_job_application_id_open ON offer (job_application_id) WHERE responded_at IS NULL;
COMMENT ON TABLE offer IS 'A job offer; a revised offer is a new row. At most one unanswered offer per application. {module:M03, delete:never}';
COMMENT ON COLUMN offer.offered_salary_amount IS 'Annual pay offered. e.g. 450000.00 {class:confidential, mask:range, retain:3y_inactive}';
COMMENT ON COLUMN offer.joining_date IS 'Agreed start date. NULL: not agreed yet. e.g. 2027-01-15';
COMMENT ON COLUMN offer.responded_at IS 'When the candidate answered or the offer lapsed. NULL: awaiting answer. e.g. 2026-12-10 12:00:00+00';

CREATE TABLE candidate_shortlist (
  id bigint GENERATED ALWAYS AS IDENTITY,
  owner_user_account_id bigint NOT NULL,
  organisation_id bigint NOT NULL,
  candidate_profile_id bigint NOT NULL,
  job_requirement_id bigint,
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_candidate_shortlist PRIMARY KEY (id),
  CONSTRAINT fk_candidate_shortlist_owner_user_account_id FOREIGN KEY (owner_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_candidate_shortlist_organisation_id FOREIGN KEY (organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_candidate_shortlist_candidate_profile_id FOREIGN KEY (candidate_profile_id) REFERENCES candidate_profile (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_candidate_shortlist_job_requirement_id FOREIGN KEY (job_requirement_id) REFERENCES job_requirement (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE UNIQUE INDEX uq_candidate_shortlist_active ON candidate_shortlist (owner_user_account_id, candidate_profile_id, coalesce(job_requirement_id, 0)) WHERE removed_at IS NULL;
COMMENT ON TABLE candidate_shortlist IS 'Shortlist and bookmark history of employers and recruiters (REQ-065). A bookmark has no requirement. Removal sets removed_at, so history is kept. {module:M02, tier:2, delete:never}';
COMMENT ON COLUMN candidate_shortlist.job_requirement_id IS 'Requirement the candidate was shortlisted for. NULL: a general bookmark. e.g. 9001';
COMMENT ON COLUMN candidate_shortlist.removed_at IS 'When taken off the list. NULL: still on it. e.g. 2026-12-08 10:00:00+00';

CREATE TABLE referral (
  id bigint GENERATED ALWAYS AS IDENTITY,
  referrer_user_account_id bigint NOT NULL,
  referred_contact_hash char(64) NOT NULL,
  referred_user_account_id bigint,
  job_requirement_id bigint,
  referral_status_id bigint NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_referral PRIMARY KEY (id),
  CONSTRAINT uq_referral_referrer_user_account_id_referred_contact_hash UNIQUE (referrer_user_account_id, referred_contact_hash),
  CONSTRAINT fk_referral_referrer_user_account_id FOREIGN KEY (referrer_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_referral_referred_user_account_id FOREIGN KEY (referred_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_referral_job_requirement_id FOREIGN KEY (job_requirement_id) REFERENCES job_requirement (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_referral_referral_status_id FOREIGN KEY (referral_status_id) REFERENCES referral_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_referral_referred_contact_hash CHECK (referred_contact_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_referral_not_self CHECK (referred_user_account_id <> referrer_user_account_id)
);
COMMENT ON TABLE referral IS 'A user inviting someone to the platform or to a job (REQ-059). The invitee''s contact is stored only as a hash until they register. Owned by Profile (D-012). {module:M02, tier:2, delete:never}';
COMMENT ON COLUMN referral.referred_contact_hash IS 'SHA-256 hex of the invitee''s normalised email or phone. e.g. 2c26b46b... {class:personal, mask:none_hashed, retain:1y}';
COMMENT ON COLUMN referral.referred_user_account_id IS 'Account the invitee created. NULL: not registered yet. e.g. 3310';
COMMENT ON COLUMN referral.job_requirement_id IS 'Job the referral is for. NULL: a general invitation. e.g. 9001';

CREATE TABLE job_search (
  id bigint GENERATED ALWAYS AS IDENTITY,
  user_account_id bigint NOT NULL,
  query_text varchar(200),
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  result_count integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_job_search PRIMARY KEY (id),
  CONSTRAINT fk_job_search_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT ck_job_search_filters CHECK (jsonb_typeof(filters) = 'object'),
  CONSTRAINT ck_job_search_result_count CHECK (result_count >= 0)
);
CREATE INDEX idx_job_search_user_account_id ON job_search (user_account_id, created_at DESC);
COMMENT ON TABLE job_search IS 'Append-only search history of signed-in users (REQ-063); guests are not recorded (A-11). Hard-deleted after one year. {module:M03, tier:2, delete:hard, append_only:true, retain:1y}';
COMMENT ON COLUMN job_search.query_text IS 'Keywords typed. NULL: filter-only search. e.g. warehouse supervisor {class:personal, mask:none, retain:1y}';
COMMENT ON COLUMN job_search.filters IS 'Filters applied, as ids. e.g. {"city_id": 12, "job_category": "permanent"}';
COMMENT ON COLUMN job_search.result_count IS 'Number of results returned. e.g. 48';

CREATE TABLE job_alert (
  id bigint GENERATED ALWAYS AS IDENTITY,
  user_account_id bigint NOT NULL,
  alert_name varchar(100) NOT NULL,
  criteria jsonb NOT NULL,
  alert_frequency_id bigint NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  last_run_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_job_alert PRIMARY KEY (id),
  CONSTRAINT fk_job_alert_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_job_alert_alert_frequency_id FOREIGN KEY (alert_frequency_id) REFERENCES alert_frequency (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_job_alert_criteria CHECK (jsonb_typeof(criteria) = 'object')
);
CREATE INDEX idx_job_alert_due ON job_alert (alert_frequency_id, last_run_at) WHERE is_active;
COMMENT ON TABLE job_alert IS 'A saved search that notifies the user of new matching jobs (REQ-045, REQ-052). {module:M10, delete:hard}';
COMMENT ON COLUMN job_alert.criteria IS 'Saved search criteria, ids only. e.g. {"skill_ids":[14,52],"city_id":12}';
COMMENT ON COLUMN job_alert.last_run_at IS 'When the alert last ran. NULL: never run. e.g. 2026-12-14 06:00:00+00';
