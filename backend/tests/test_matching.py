"""
Matching (AI-06): scorer arithmetic, fairness (no protected or proxy attribute can reach the score),
stored scores and refresh, permissions per role, suggestions and the bias monitor.
"""

import dataclasses
import uuid
from datetime import UTC, date, datetime

import pytest
from sqlalchemy import delete, event, func, or_, select, update

from app.database.connection import get_engine
from app.database.models import (
    AiUsageRecord,
    Application,
    AuditLog,
    CandidateEducation,
    CandidateMatch,
    CandidateProfile,
    CandidateSkill,
    JobRequirement,
    JobRequirementSkill,
    OrganisationMember,
    RagDocument,
    Role,
    Skill,
    UserAccount,
)
from app.matching import facts
from app.matching.monitor import _groups, age_band
from app.matching.scorer import (
    CandidateFacts,
    ExperienceItem,
    JobFacts,
    RelatedSkill,
    SemanticEvidence,
    SkillRequirement,
    score_match,
)
from app.matching.service import inputs_hash, score_job, stale_jobs
from tests.conftest import APP_ORIGIN

FORBIDDEN = {"name", "full_name", "email", "phone", "gender", "date_of_birth", "dob", "age", "photo", "avatar",
             "marital_status", "religion", "caste", "institution", "institution_name", "institution_id"}


def auth(token: str) -> dict:
    return {"cookie": f"talentra_session={token}", "origin": APP_ORIGIN}


# --- scorer --------------------------------------------------------------------------------------

PY, SQL, AWS = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
CHENNAI, MADURAI, PUNE = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
TN, MH = uuid.uuid4(), uuid.uuid4()


def job(**kw) -> JobFacts:
    base = dict(job_id=uuid.uuid4(), title="Backend Engineer",
                skills=(SkillRequirement(PY, "Python", True), SkillRequirement(SQL, "SQL", True), SkillRequirement(AWS, "AWS", False)),
                experience_min_months=24, experience_max_months=72, qualification_level=30, qualification_names=("B.E. / B.Tech",),
                city_id=CHENNAI, state_id=TN, city_name="Chennai", work_type="onsite")
    return JobFacts(**{**base, **kw})


def cand(**kw) -> CandidateFacts:
    base = dict(candidate_profile_id=uuid.uuid4(), profile_skills={PY: "Python", SQL: "SQL"}, total_experience_months=48,
                experiences=(ExperienceItem("Backend Developer", 48),), qualification_level=30, qualification_name="B.E. / B.Tech",
                city_id=CHENNAI, state_id=TN, city_name="Chennai")
    return CandidateFacts(**{**base, **kw})


def part(result, key):
    return next(p for p in result.components if p["key"] == key)


def test_skill_credit_by_evidence():
    r = score_match(job(), cand(), semantic=None)
    assert part(r, "skills")["score"] == pytest.approx(4 / 5)  # two mandatory (weight 2) on profile, preferred missing
    r = score_match(job(), cand(profile_skills={PY: "Python"}, resume_skills={SQL: "SQL"}), semantic=None)
    assert part(r, "skills")["score"] == pytest.approx((2 + 2 * 0.75) / 5)
    r = score_match(job(), cand(profile_skills={PY: "Python"}), semantic=None, related={SQL: RelatedSkill("PostgreSQL", 0.7)})
    skills = part(r, "skills")
    assert skills["score"] == pytest.approx((2 + 1) / 5)
    assert {"skill": "SQL", "required": True, "match": "related: PostgreSQL", "credit": 0.5} in skills["evidence"]
    r = score_match(job(), cand(profile_skills={}), semantic=None)
    assert "missing required: Python, SQL" in part(r, "skills")["summary"]


def test_weights_rescale_when_a_part_does_not_apply():
    r = score_match(job(skills=(), qualification_level=None, qualification_names=()), cand(), semantic=None)
    counted = [p for p in r.components if p["score"] is not None]
    assert {p["key"] for p in counted} == {"experience", "location"}
    assert sum(p["effectiveWeight"] for p in counted) == pytest.approx(1.0)
    assert r.score == 100


def test_unstated_facts_are_neutral_not_failures():
    r = score_match(job(), cand(qualification_level=None, qualification_name=None, city_id=None, state_id=None, city_name=None), semantic=None)
    assert part(r, "qualification")["status"] == "no_data" and part(r, "qualification")["score"] == 0.5
    assert part(r, "location")["status"] == "no_data" and part(r, "location")["score"] == 0.5


@pytest.mark.parametrize("months,expected", [(12, 0.7 * 0.5 + 0.3 * 0.5), (48, 1.0), (100, 0.7 * 1.0 + 0.3), (200, 0.7 * 0.8 + 0.3)])
def test_experience_against_the_range(months, expected):
    c = cand(total_experience_months=months, experiences=(ExperienceItem("Backend Developer", months),))
    assert part(score_match(job(), c, semantic=None), "experience")["score"] == pytest.approx(expected, abs=1e-4)


def test_only_similar_role_titles_count_as_relevant():
    c = cand(experiences=(ExperienceItem("Senior Sales Manager", 48),))
    exp = part(score_match(job(), c, semantic=None), "experience")
    assert exp["evidence"] == [] and "0 mo in similar roles" in exp["summary"]


def test_qualification_and_location_rules():
    assert part(score_match(job(), cand(qualification_level=20, qualification_name="Diploma"), semantic=None), "qualification")["score"] == 0.5
    assert part(score_match(job(), cand(qualification_level=10, qualification_name="12th"), semantic=None), "qualification")["score"] == 0.0
    assert part(score_match(job(), cand(city_id=MADURAI, city_name="Madurai"), semantic=None), "location")["score"] == 0.6
    assert part(score_match(job(), cand(city_id=PUNE, state_id=MH, city_name="Pune"), semantic=None), "location")["score"] == 0.2
    assert part(score_match(job(work_type="remote"), cand(city_id=PUNE, state_id=MH), semantic=None), "location")["score"] == 1.0


def test_semantic_mapping_and_bounds():
    ev = lambda s: SemanticEvidence(s, ({"chunkId": "x", "section": "summary", "similarity": s},))
    assert part(score_match(job(), cand(), semantic=ev(0.30)), "semantic")["score"] == 0.0
    assert part(score_match(job(), cand(), semantic=ev(0.90)), "semantic")["score"] == 1.0
    assert part(score_match(job(), cand(), semantic=None), "semantic")["status"] == "not_applicable"
    worst = score_match(job(), cand(profile_skills={}, total_experience_months=0, experiences=(), qualification_level=10,
                                    qualification_name="12th", city_id=PUNE, state_id=MH), semantic=ev(0.1))
    assert 0 <= worst.score <= 100 and score_match(job(), cand(), semantic=ev(0.9)).score <= 100


# --- fairness ------------------------------------------------------------------------------------

def test_scorer_inputs_have_no_protected_or_proxy_fields():
    for cls in (CandidateFacts, ExperienceItem, SemanticEvidence):
        names = {f.name for f in dataclasses.fields(cls)}
        assert not names & FORBIDDEN, f"{cls.__name__} has {names & FORBIDDEN}"


async def test_fact_loader_never_reads_protected_columns(db):
    statements: list[str] = []
    sync_engine = get_engine().sync_engine

    def capture(conn, cursor, statement, *args):
        statements.append(statement.lower())

    event.listen(sync_engine, "before_cursor_execute", capture)
    try:
        ids = (await db.scalars(select(CandidateProfile.id).limit(25))).all()
        await facts.load_candidates(db, list(ids))
    finally:
        event.remove(sync_engine, "before_cursor_execute", capture)
    sql = " ".join(statements)
    for column in ("gender", "date_of_birth", "institution_name", "institution_id", "full_name", "email", "phone"):
        assert column not in sql, f"{column} was read for scoring"


async def test_changing_protected_fields_does_not_change_the_score(db):
    pid = await db.scalar(select(CandidateProfile.id).join(CandidateEducation, CandidateEducation.candidate_profile_id == CandidateProfile.id).limit(1))
    profile = await db.get(CandidateProfile, pid)
    edu = await db.scalar(select(CandidateEducation).where(CandidateEducation.candidate_profile_id == pid).limit(1))
    j = await facts.load_job(db, await db.scalar(select(JobRequirement.id).where(JobRequirement.deleted_at.is_(None)).limit(1)))
    before = (await facts.load_candidates(db, [pid]))[pid]
    saved = (profile.gender, profile.date_of_birth, edu.institution_name)
    try:
        profile.gender, profile.date_of_birth, edu.institution_name = "female", date(1960, 1, 1), "A Very Famous Institute"
        await db.commit()
        after = (await facts.load_candidates(db, [pid]))[pid]
        assert after == before
        assert inputs_hash(j, after, None, {}) == inputs_hash(j, before, None, {})
        assert score_match(j, after, semantic=None).score == score_match(j, before, semantic=None).score
    finally:
        profile.gender, profile.date_of_birth, edu.institution_name = saved
        await db.commit()


# --- stored scores -------------------------------------------------------------------------------

@pytest.fixture
async def org_job(db):
    """A job of the first demo employer's organisation that has applicants, plus that employer."""
    employer_id, org_id = (await db.execute(
        select(UserAccount.id, OrganisationMember.organisation_id).join(Role, Role.id == UserAccount.role_id)
        .join(OrganisationMember, OrganisationMember.user_id == UserAccount.id)
        .where(Role.code == "employer", UserAccount.email.like("%@demo.talentra.test")).order_by(UserAccount.email).limit(1))).one()
    job_id = await db.scalar(select(Application.job_requirement_id).join(JobRequirement, JobRequirement.id == Application.job_requirement_id)
                             .where(JobRequirement.organisation_id == org_id, JobRequirement.deleted_at.is_(None))
                             .group_by(Application.job_requirement_id).order_by(func.count().desc()).limit(1))
    yield {"employer": employer_id, "org": org_id, "job": job_id}
    await db.execute(delete(CandidateMatch).where(CandidateMatch.job_requirement_id == job_id))
    await db.execute(delete(AiUsageRecord).where(AiUsageRecord.purpose.in_(("match.skills", "rag.index_profile", "rag.index_job"))))
    await db.commit()


async def test_scoring_stores_once_and_skips_unchanged_inputs(db, org_job):
    applicants = await db.scalar(select(func.count()).select_from(Application).where(Application.job_requirement_id == org_job["job"]))
    first = await score_job(org_job["job"])
    assert first["scored"] == applicants and first["status"] == "succeeded"
    second = await score_job(org_job["job"])
    assert second["scored"] == 0 and second["unchanged"] == applicants
    rows = (await db.scalars(select(CandidateMatch).where(CandidateMatch.job_requirement_id == org_job["job"]))).all()
    assert len(rows) == applicants and all(0 <= r.score <= 100 and len(r.components) == 5 for r in rows)
    assert org_job["job"] not in await stale_jobs(10_000)


async def test_a_profile_change_makes_the_job_stale_and_rescoring_picks_it_up(db, org_job):
    await score_job(org_job["job"])
    pid = await db.scalar(select(Application.candidate_profile_id).where(Application.job_requirement_id == org_job["job"]).limit(1))
    missing = await db.scalar(select(JobRequirementSkill.skill_id).where(
        JobRequirementSkill.job_requirement_id == org_job["job"],
        JobRequirementSkill.skill_id.not_in(select(CandidateSkill.skill_id).where(CandidateSkill.candidate_profile_id == pid))).limit(1))
    if missing is None:
        pytest.skip("candidate already has every listed skill")
    before = await db.scalar(select(CandidateMatch.score).where(CandidateMatch.job_requirement_id == org_job["job"],
                                                                CandidateMatch.candidate_profile_id == pid))
    db.add(CandidateSkill(candidate_profile_id=pid, skill_id=missing, proficiency=3, created_at=datetime.now(UTC)))
    await db.commit()
    try:
        assert org_job["job"] in await stale_jobs(10_000)
        result = await score_job(org_job["job"])
        assert result["scored"] == 1
        db.expire_all()
        after = await db.scalar(select(CandidateMatch.score).where(CandidateMatch.job_requirement_id == org_job["job"],
                                                                   CandidateMatch.candidate_profile_id == pid))
        assert after > before
    finally:
        await db.execute(delete(CandidateSkill).where(CandidateSkill.candidate_profile_id == pid, CandidateSkill.skill_id == missing))
        await db.commit()


# --- API permissions ----------------------------------------------------------------------------

async def test_employer_sees_explained_scores_for_their_applicants(client, db, org_job, sign_in):
    await score_job(org_job["job"])
    app_id = await db.scalar(select(Application.id).where(Application.job_requirement_id == org_job["job"]).limit(1))
    token = await sign_in(org_job["employer"])
    res = await client.get(f"/api/v1/match/applications/{app_id}", headers=auth(token))
    data = res.json()["data"]
    assert res.status_code == 200 and data["status"] == "scored" and data["current"]
    assert [c["key"] for c in data["components"]] == ["skills", "semantic", "experience", "qualification", "location"]
    assert "Advisory" in data["note"]
    listed = (await client.get(f"/api/v1/match/jobs/{org_job['job']}", headers=auth(token))).json()["data"]
    assert [x["score"] for x in listed] == sorted((x["score"] for x in listed), reverse=True)
    db.expire_all()
    assert await db.scalar(select(func.count()).select_from(AuditLog).where(AuditLog.action == "match.view", AuditLog.entity_id == app_id))


async def test_scores_are_hidden_outside_the_viewers_scope(client, db, org_job, sign_in, user_by_role):
    await score_job(org_job["job"])
    app_id = await db.scalar(select(Application.id).where(Application.job_requirement_id == org_job["job"]).limit(1))
    other = await db.scalar(select(UserAccount.id).join(Role, Role.id == UserAccount.role_id)
                            .join(OrganisationMember, OrganisationMember.user_id == UserAccount.id)
                            .where(Role.code == "employer", OrganisationMember.organisation_id != org_job["org"]).limit(1))
    res = await client.get(f"/api/v1/match/applications/{app_id}", headers=auth(await sign_in(other)))
    assert res.status_code == 404
    assert (await client.get(f"/api/v1/match/jobs/{org_job['job']}", headers=auth(await sign_in(other)))).status_code == 404
    candidate = await user_by_role("candidate")
    assert (await client.get(f"/api/v1/match/applications/{app_id}", headers=auth(await sign_in(candidate.id)))).status_code == 403


async def test_consultancies_never_see_scores_for_direct_applicants(client, db, sign_in, user_by_role):
    consultant = await user_by_role("consultant")
    direct = await db.scalar(select(Application.id).where(Application.sourced_by_id.is_(None)).limit(1))  # not submitted by a consultancy
    res = await client.get(f"/api/v1/match/applications/{direct}", headers=auth(await sign_in(consultant.id)))
    assert res.status_code == 404


async def test_monitor_is_admin_only_and_reports_missing_data_honestly(client, sign_in, user_by_role, org_job):
    await score_job(org_job["job"])
    employer = await sign_in(org_job["employer"])
    assert (await client.get("/api/v1/match/monitor", headers=auth(employer))).status_code == 403
    admin = await sign_in((await user_by_role("admin")).id)
    data = (await client.get("/api/v1/match/monitor", headers=auth(admin))).json()["data"]
    assert data["matches"] > 0 and "never used" in data["note"]
    assert data["gender"]["status"] in {"ok", "insufficient_data"}


def test_monitor_groups_suppress_small_groups_and_flag_low_ratios():
    rows = [("a", 80)] * 6 + [("b", 30)] * 3 + [("b", 70)] * 3 + [("c", 90)] * 2 + [(None, 50)] * 4
    g = _groups(rows)
    assert set(g["groups"]) == {"a", "b"} and g["suppressedSmallGroups"] == 2 and g["notStated"] == 4
    assert g["groups"]["a"]["strongShare"] == 1.0 and g["groups"]["b"]["strongShare"] == 0.5
    assert g["groups"]["b"]["flag"] and not g["groups"]["a"]["flag"]
    assert _groups([("a", 80)] * 6)["status"] == "insufficient_data"
    assert age_band(date(2000, 6, 1), date(2026, 12, 9)) == "25–34" and age_band(None, date.today()) is None


# --- suggestions ---------------------------------------------------------------------------------

async def test_suggestions_only_include_searchable_candidates_who_have_not_applied(client, db, org_job, sign_in, user_by_role):
    from app.rag.indexing import index_source

    applicant = await db.scalar(select(Application.candidate_profile_id).where(Application.job_requirement_id == org_job["job"]).limit(1))
    applied = select(Application.candidate_profile_id).where(Application.job_requirement_id == org_job["job"])
    private = await db.scalar(select(CandidateProfile.id).where(CandidateProfile.visibility == "private", CandidateProfile.id.not_in(applied)).limit(1))
    searchable = (await db.scalars(select(CandidateProfile.id).where(CandidateProfile.visibility != "private", CandidateProfile.open_to_work.is_(True),
                                                                    CandidateProfile.id.not_in(applied)).limit(3))).all()
    indexed = [applicant, private, *searchable]
    try:
        await index_source("job", org_job["job"])
        for pid in indexed:
            await index_source("profile", pid)
        token = await sign_in(org_job["employer"])
        res = await client.get(f"/api/v1/match/jobs/{org_job['job']}/suggestions", headers=auth(token))
        assert res.status_code == 200
        got = {s["candidateProfileId"] for s in res.json()["data"]}
        assert got and got <= {str(p) for p in searchable}
        assert str(applicant) not in got and str(private) not in got
        assert all("name" not in s for s in res.json()["data"])
        candidate = await user_by_role("candidate")
        assert (await client.get(f"/api/v1/match/jobs/{org_job['job']}/suggestions",
                                 headers=auth(await sign_in(candidate.id)))).status_code == 403
    finally:
        await db.execute(delete(RagDocument).where(or_(RagDocument.job_requirement_id == org_job["job"],
                                                       (RagDocument.candidate_profile_id.in_(indexed)) & RagDocument.resume_id.is_(None))))
        await db.commit()
