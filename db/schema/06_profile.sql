-- 06 Candidate profile (module M02): Tier 1 core profile; Tier 2 resumes, assessments, courses,
-- view history and activity log.

CREATE TABLE candidate_profile (
  id bigint GENERATED ALWAYS AS IDENTITY,
  user_account_id bigint NOT NULL,
  full_name varchar(150) NOT NULL,
  headline varchar(200),
  birth_year smallint,
  current_city_id bigint,
  total_experience_months integer NOT NULL DEFAULT 0,
  expected_salary_amount numeric(14,2),
  expected_salary_currency_id bigint,
  notice_period_days smallint,
  is_open_to_work boolean NOT NULL DEFAULT true,
  profile_visibility_id bigint NOT NULL,
  completion_score smallint NOT NULL DEFAULT 0,
  completion_rule_version varchar(10) NOT NULL DEFAULT 'v1',
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_candidate_profile PRIMARY KEY (id),
  CONSTRAINT uq_candidate_profile_user_account_id UNIQUE (user_account_id),
  CONSTRAINT fk_candidate_profile_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_candidate_profile_current_city_id FOREIGN KEY (current_city_id) REFERENCES city (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_candidate_profile_expected_salary_currency_id FOREIGN KEY (expected_salary_currency_id) REFERENCES currency (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_candidate_profile_profile_visibility_id FOREIGN KEY (profile_visibility_id) REFERENCES profile_visibility (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_candidate_profile_birth_year CHECK (birth_year BETWEEN 1940 AND 2012),
  CONSTRAINT ck_candidate_profile_total_experience_months CHECK (total_experience_months BETWEEN 0 AND 720),
  CONSTRAINT ck_candidate_profile_expected_salary CHECK ((expected_salary_amount IS NULL) = (expected_salary_currency_id IS NULL) AND (expected_salary_amount IS NULL OR expected_salary_amount >= 0)),
  CONSTRAINT ck_candidate_profile_notice_period_days CHECK (notice_period_days BETWEEN 0 AND 365),
  CONSTRAINT ck_candidate_profile_completion_score CHECK (completion_score BETWEEN 0 AND 100),
  CONSTRAINT ck_candidate_profile_full_name CHECK (length(btrim(full_name)) > 0)
);
CREATE INDEX idx_candidate_profile_current_city_id ON candidate_profile (current_city_id) WHERE deleted_at IS NULL AND is_open_to_work;
-- Recruiter search (Q02) reads profiles of a city in ranking order and stops at the page size, so the
-- row-level security policy runs on tens of rows instead of the whole city (D-029; p95 225 -> 15 ms measured).
CREATE INDEX idx_candidate_profile_city_ranking ON candidate_profile (current_city_id, completion_score DESC NULLS LAST, id)
  WHERE deleted_at IS NULL AND is_open_to_work;
CREATE INDEX idx_candidate_profile_full_name ON candidate_profile USING gin (full_name gin_trgm_ops);
COMMENT ON TABLE candidate_profile IS 'A job seeker''s profile; one per account. Soft-deleted, then anonymised by the erasure job (WF-14). Visibility to employers is filtered by row-level security and blocks (REQ-033). {module:M02, delete:soft}';
COMMENT ON COLUMN candidate_profile.full_name IS 'Name as on the candidate''s documents, any script (UTF-8). e.g. பிரியா கண்ணன் {class:personal, mask:name, retain:3y_inactive}';
COMMENT ON COLUMN candidate_profile.headline IS 'One-line summary shown in search results. NULL: not written yet. e.g. Backend developer, 4 years, PostgreSQL {class:personal, mask:none, retain:3y_inactive}';
COMMENT ON COLUMN candidate_profile.birth_year IS 'Year of birth only; the full date is not collected (data minimisation). NULL: not given. e.g. 1999 {class:personal, mask:range, retain:3y_inactive}';
COMMENT ON COLUMN candidate_profile.current_city_id IS 'City the candidate lives in now. NULL: not given. e.g. Coimbatore {class:personal, mask:none, retain:3y_inactive}';
COMMENT ON COLUMN candidate_profile.total_experience_months IS 'Self-declared total experience; stored, not derived, because gaps and overlaps in experience rows make a sum unreliable. e.g. 50';
COMMENT ON COLUMN candidate_profile.expected_salary_amount IS 'Expected annual salary. NULL: not disclosed. e.g. 900000.00 {class:confidential, mask:range, retain:3y_inactive}';
COMMENT ON COLUMN candidate_profile.expected_salary_currency_id IS 'Currency of the expected salary. NULL exactly when the amount is NULL. e.g. INR';
COMMENT ON COLUMN candidate_profile.notice_period_days IS 'Notice period at the current employer. NULL: not employed or not given. e.g. 60';
COMMENT ON COLUMN candidate_profile.completion_score IS 'Profile completion 0-100, computed by the application (REQ-061). e.g. 85';
COMMENT ON COLUMN candidate_profile.completion_rule_version IS 'Version of the scoring rule that produced completion_score. e.g. v1';
COMMENT ON COLUMN candidate_profile.deleted_at IS 'Soft-delete time. NULL: live. e.g. 2026-12-01 00:00:00+00';

CREATE TABLE candidate_education (
  id bigint GENERATED ALWAYS AS IDENTITY,
  candidate_profile_id bigint NOT NULL,
  qualification_id bigint NOT NULL,
  institution_name varchar(200) NOT NULL,
  institution_organisation_id bigint,
  field_of_study varchar(150),
  start_date date NOT NULL,
  end_date date,
  grade_text varchar(20),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_candidate_education PRIMARY KEY (id),
  CONSTRAINT fk_candidate_education_candidate_profile_id FOREIGN KEY (candidate_profile_id) REFERENCES candidate_profile (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_candidate_education_qualification_id FOREIGN KEY (qualification_id) REFERENCES qualification (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_candidate_education_institution_organisation_id FOREIGN KEY (institution_organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE SET NULL,
  CONSTRAINT ck_candidate_education_dates CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX idx_candidate_education_candidate_profile_id ON candidate_education (candidate_profile_id);
COMMENT ON TABLE candidate_education IS 'A qualification a candidate holds or is studying for. Deleted with the profile. {module:M02, delete:hard}';
COMMENT ON COLUMN candidate_education.institution_name IS 'Institution as the candidate wrote it. e.g. PSG College of Technology';
COMMENT ON COLUMN candidate_education.institution_organisation_id IS 'Same institution when it is an organisation on the platform. NULL: not on the platform. e.g. 310';
COMMENT ON COLUMN candidate_education.field_of_study IS 'Major or specialisation. NULL: not applicable (school certificates). e.g. Computer Science';
COMMENT ON COLUMN candidate_education.end_date IS 'Completion date. NULL: still studying. e.g. 2021-05-31';
COMMENT ON COLUMN candidate_education.grade_text IS 'Grade as awarded, kept as text because scales differ (CGPA, percentage, class). NULL: not given. e.g. 8.4 CGPA';

CREATE TABLE candidate_experience (
  id bigint GENERATED ALWAYS AS IDENTITY,
  candidate_profile_id bigint NOT NULL,
  employer_name varchar(200) NOT NULL,
  employer_organisation_id bigint,
  job_role_id bigint,
  title varchar(150) NOT NULL,
  start_date date NOT NULL,
  end_date date,
  is_current boolean NOT NULL DEFAULT false,
  description varchar(2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_candidate_experience PRIMARY KEY (id),
  CONSTRAINT fk_candidate_experience_candidate_profile_id FOREIGN KEY (candidate_profile_id) REFERENCES candidate_profile (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_candidate_experience_employer_organisation_id FOREIGN KEY (employer_organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE SET NULL,
  CONSTRAINT fk_candidate_experience_job_role_id FOREIGN KEY (job_role_id) REFERENCES job_role (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_candidate_experience_dates CHECK (end_date IS NULL OR end_date >= start_date),
  CONSTRAINT ck_candidate_experience_is_current CHECK (is_current = (end_date IS NULL))
);
CREATE INDEX idx_candidate_experience_candidate_profile_id ON candidate_experience (candidate_profile_id);
COMMENT ON TABLE candidate_experience IS 'A job a candidate has held. Deleted with the profile. {module:M02, delete:hard}';
COMMENT ON COLUMN candidate_experience.employer_name IS 'Employer as the candidate wrote it. e.g. Northwind Logistics';
COMMENT ON COLUMN candidate_experience.employer_organisation_id IS 'Same employer when on the platform; used for "hide from current employer". NULL: not on the platform. e.g. 77';
COMMENT ON COLUMN candidate_experience.job_role_id IS 'Standard role matched to the title. NULL: no match yet. e.g. backend_developer';
COMMENT ON COLUMN candidate_experience.end_date IS 'Last day. NULL exactly when is_current. e.g. 2024-03-31';
COMMENT ON COLUMN candidate_experience.description IS 'What the candidate did. NULL: not written. e.g. Built the billing service {class:personal, mask:none, retain:3y_inactive}';

CREATE TABLE candidate_skill (
  id bigint GENERATED ALWAYS AS IDENTITY,
  candidate_profile_id bigint NOT NULL,
  skill_id bigint NOT NULL,
  proficiency_level_id bigint NOT NULL,
  years_used numeric(3,1),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_candidate_skill PRIMARY KEY (id),
  CONSTRAINT uq_candidate_skill_candidate_profile_id_skill_id UNIQUE (candidate_profile_id, skill_id),
  CONSTRAINT fk_candidate_skill_candidate_profile_id FOREIGN KEY (candidate_profile_id) REFERENCES candidate_profile (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_candidate_skill_skill_id FOREIGN KEY (skill_id) REFERENCES skill (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_candidate_skill_proficiency_level_id FOREIGN KEY (proficiency_level_id) REFERENCES proficiency_level (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_candidate_skill_years_used CHECK (years_used BETWEEN 0 AND 60)
);
CREATE INDEX idx_candidate_skill_skill_id ON candidate_skill (skill_id, candidate_profile_id);
COMMENT ON TABLE candidate_skill IS 'A skill on a candidate profile (multi-valued attribute of the profile). {module:M02, delete:hard}';
COMMENT ON COLUMN candidate_skill.years_used IS 'Years of use. NULL: not stated. e.g. 3.5';

CREATE TABLE candidate_language (
  id bigint GENERATED ALWAYS AS IDENTITY,
  candidate_profile_id bigint NOT NULL,
  language_id bigint NOT NULL,
  proficiency_level_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_candidate_language PRIMARY KEY (id),
  CONSTRAINT uq_candidate_language_candidate_profile_id_language_id UNIQUE (candidate_profile_id, language_id),
  CONSTRAINT fk_candidate_language_candidate_profile_id FOREIGN KEY (candidate_profile_id) REFERENCES candidate_profile (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_candidate_language_language_id FOREIGN KEY (language_id) REFERENCES language (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_candidate_language_proficiency_level_id FOREIGN KEY (proficiency_level_id) REFERENCES proficiency_level (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
COMMENT ON TABLE candidate_language IS 'A language a candidate speaks, with proficiency. {module:M02, delete:hard}';

CREATE TABLE candidate_institution (
  id bigint GENERATED ALWAYS AS IDENTITY,
  candidate_profile_id bigint NOT NULL,
  institution_organisation_id bigint NOT NULL,
  enrolment_year smallint NOT NULL,
  graduation_year smallint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_candidate_institution PRIMARY KEY (id),
  CONSTRAINT uq_candidate_institution_profile_institution UNIQUE (candidate_profile_id, institution_organisation_id),
  CONSTRAINT fk_candidate_institution_candidate_profile_id FOREIGN KEY (candidate_profile_id) REFERENCES candidate_profile (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_candidate_institution_institution_organisation_id FOREIGN KEY (institution_organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_candidate_institution_years CHECK (enrolment_year BETWEEN 1950 AND 2100 AND graduation_year BETWEEN enrolment_year AND enrolment_year + 10)
);
CREATE INDEX idx_candidate_institution_institution_organisation_id ON candidate_institution (institution_organisation_id, graduation_year);
COMMENT ON TABLE candidate_institution IS 'A student''s link to an institution, which lets that institution''s placement officers see the student for campus hiring (ACT-09). {module:M02, delete:hard}';
COMMENT ON COLUMN candidate_institution.graduation_year IS 'Expected or actual passing-out year; campus drives filter on it. e.g. 2027';

CREATE TABLE resume_template (
  id bigint GENERATED ALWAYS AS IDENTITY,
  code varchar(60) NOT NULL,
  label_key_id bigint NOT NULL,
  language_id bigint NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_resume_template PRIMARY KEY (id),
  CONSTRAINT uq_resume_template_code UNIQUE (code),
  CONSTRAINT fk_resume_template_label_key_id FOREIGN KEY (label_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_resume_template_language_id FOREIGN KEY (language_id) REFERENCES language (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
COMMENT ON TABLE resume_template IS 'Resume layouts offered by the resume builder (Tier 2). {module:M02, tier:2, class:public, delete:hard}';
COMMENT ON COLUMN resume_template.code IS 'Template code. e.g. classic_one_page';

CREATE TABLE resume_version (
  id bigint GENERATED ALWAYS AS IDENTITY,
  candidate_profile_id bigint NOT NULL,
  version_no integer NOT NULL,
  resume_template_id bigint,
  language_id bigint NOT NULL,
  storage_reference varchar(300) NOT NULL,
  file_sha256 char(64) NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_resume_version PRIMARY KEY (id),
  CONSTRAINT uq_resume_version_candidate_profile_id_version_no UNIQUE (candidate_profile_id, version_no),
  CONSTRAINT fk_resume_version_candidate_profile_id FOREIGN KEY (candidate_profile_id) REFERENCES candidate_profile (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_resume_version_resume_template_id FOREIGN KEY (resume_template_id) REFERENCES resume_template (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_resume_version_language_id FOREIGN KEY (language_id) REFERENCES language (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_resume_version_version_no CHECK (version_no > 0),
  CONSTRAINT ck_resume_version_file_sha256 CHECK (file_sha256 ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX uq_resume_version_primary ON resume_version (candidate_profile_id) WHERE is_primary;
COMMENT ON TABLE resume_version IS 'One version of a candidate''s resume; the file lives in object storage. At most one primary version (Tier 2). {module:M02, tier:2, delete:hard}';
COMMENT ON COLUMN resume_version.resume_template_id IS 'Builder template used. NULL: an uploaded file, not built. e.g. classic_one_page';
COMMENT ON COLUMN resume_version.language_id IS 'Language the resume is written in (rule group 7: user content stored once with its language). e.g. en';
COMMENT ON COLUMN resume_version.storage_reference IS 'Object-storage key of the file. e.g. resumes/2026/12/3f2b8c1e-v3.pdf {class:personal, mask:none, retain:3y_inactive}';
COMMENT ON COLUMN resume_version.file_sha256 IS 'Hash of the file, to detect duplicates and tampering. e.g. 9b74c989...';

CREATE TABLE assessment (
  id bigint GENERATED ALWAYS AS IDENTITY,
  code varchar(60) NOT NULL,
  label_key_id bigint NOT NULL,
  skill_id bigint NOT NULL,
  max_score numeric(5,2) NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_assessment PRIMARY KEY (id),
  CONSTRAINT uq_assessment_code UNIQUE (code),
  CONSTRAINT fk_assessment_label_key_id FOREIGN KEY (label_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_assessment_skill_id FOREIGN KEY (skill_id) REFERENCES skill (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_assessment_max_score CHECK (max_score > 0)
);
COMMENT ON TABLE assessment IS 'A self-assessment test for one skill (Tier 2). {module:M02, tier:2, class:public, delete:hard}';
COMMENT ON COLUMN assessment.max_score IS 'Highest possible score. e.g. 100.00';

CREATE TABLE assessment_attempt (
  id bigint GENERATED ALWAYS AS IDENTITY,
  candidate_profile_id bigint NOT NULL,
  assessment_id bigint NOT NULL,
  score numeric(5,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_assessment_attempt PRIMARY KEY (id),
  CONSTRAINT fk_assessment_attempt_candidate_profile_id FOREIGN KEY (candidate_profile_id) REFERENCES candidate_profile (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_assessment_attempt_assessment_id FOREIGN KEY (assessment_id) REFERENCES assessment (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_assessment_attempt_score CHECK (score >= 0)
);
CREATE INDEX idx_assessment_attempt_candidate_profile_id ON assessment_attempt (candidate_profile_id, assessment_id);
COMMENT ON TABLE assessment_attempt IS 'One attempt at an assessment. Score may not exceed the assessment''s max_score (cross-table rule BR-030, trigger). {module:M02, tier:2, delete:hard}';
COMMENT ON COLUMN assessment_attempt.score IS 'Score achieved, 0 to the assessment''s max_score. e.g. 72.50 {class:personal, mask:none, retain:3y_inactive}';

CREATE TABLE course (
  id bigint GENERATED ALWAYS AS IDENTITY,
  code varchar(60) NOT NULL,
  label_key_id bigint NOT NULL,
  provider_name varchar(150) NOT NULL,
  skill_id bigint,
  duration_hours numeric(6,1) NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_course PRIMARY KEY (id),
  CONSTRAINT uq_course_code UNIQUE (code),
  CONSTRAINT fk_course_label_key_id FOREIGN KEY (label_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_course_skill_id FOREIGN KEY (skill_id) REFERENCES skill (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_course_duration_hours CHECK (duration_hours > 0)
);
COMMENT ON TABLE course IS 'A learning course candidates can enrol in (Tier 2). {module:M02, tier:2, class:public, delete:hard}';
COMMENT ON COLUMN course.skill_id IS 'Skill the course teaches. NULL: general course (for example interview preparation). e.g. postgresql';

CREATE TABLE course_enrolment (
  id bigint GENERATED ALWAYS AS IDENTITY,
  candidate_profile_id bigint NOT NULL,
  course_id bigint NOT NULL,
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_course_enrolment PRIMARY KEY (id),
  CONSTRAINT uq_course_enrolment_candidate_profile_id_course_id UNIQUE (candidate_profile_id, course_id),
  CONSTRAINT fk_course_enrolment_candidate_profile_id FOREIGN KEY (candidate_profile_id) REFERENCES candidate_profile (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_course_enrolment_course_id FOREIGN KEY (course_id) REFERENCES course (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_course_enrolment_completed_at CHECK (completed_at IS NULL OR completed_at >= enrolled_at)
);
COMMENT ON TABLE course_enrolment IS 'A candidate''s enrolment in a course (Tier 2). {module:M02, tier:2, delete:hard}';
COMMENT ON COLUMN course_enrolment.completed_at IS 'Completion time. NULL: not completed. e.g. 2026-10-12 18:00:00+00';

CREATE TABLE profile_view (
  id bigint GENERATED ALWAYS AS IDENTITY,
  candidate_profile_id bigint NOT NULL,
  viewer_user_account_id bigint NOT NULL,
  viewer_organisation_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_profile_view PRIMARY KEY (id),
  CONSTRAINT fk_profile_view_candidate_profile_id FOREIGN KEY (candidate_profile_id) REFERENCES candidate_profile (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_profile_view_viewer_user_account_id FOREIGN KEY (viewer_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_profile_view_viewer_organisation_id FOREIGN KEY (viewer_organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX idx_profile_view_candidate_profile_id ON profile_view (candidate_profile_id, created_at DESC);
COMMENT ON TABLE profile_view IS 'Append-only: who viewed which profile and when (REQ-062, rule group 10). The candidate can read their own rows. {module:M02, tier:2, delete:never, append_only:true, retain:2y}';
COMMENT ON COLUMN profile_view.viewer_organisation_id IS 'Organisation the viewer acted for. NULL: viewer acted for no organisation (platform staff). e.g. 77';

CREATE TABLE candidate_activity (
  id bigint GENERATED ALWAYS AS IDENTITY,
  candidate_profile_id bigint NOT NULL,
  candidate_activity_type_id bigint NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_candidate_activity PRIMARY KEY (id),
  CONSTRAINT fk_candidate_activity_candidate_profile_id FOREIGN KEY (candidate_profile_id) REFERENCES candidate_profile (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_candidate_activity_candidate_activity_type_id FOREIGN KEY (candidate_activity_type_id) REFERENCES candidate_activity_type (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_candidate_activity_detail CHECK (jsonb_typeof(detail) = 'object')
);
CREATE INDEX idx_candidate_activity_candidate_profile_id ON candidate_activity (candidate_profile_id, created_at DESC);
COMMENT ON TABLE candidate_activity IS 'Append-only candidate activity log: sign-ins, profile updates, resume downloads (REQ-064). Feeds the retention KPI. {module:M02, tier:2, delete:hard, append_only:true, retain:2y}';
COMMENT ON COLUMN candidate_activity.detail IS 'Event context, ids only. e.g. {"resume_version_id": 88}';
