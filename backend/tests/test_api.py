from datetime import timedelta
from uuid import UUID

import pytest
from fastapi import Request
from sqlalchemy import exists, func, select, text, update

from app.core.config import get_settings
from app.core.audit import scrub
from app.core.rate_limit import get_redis
from app.core.errors import ApiError
from app.core.ids import uuid7
from app.core.permissions import searchable_candidates, workable_applications, workable_jobs
from app.core.security import SESSION_COOKIE, assert_same_origin, load_session_user
from app.database.models import Application, CandidateProfile, JobRequirement, UserAccount
from tests.conftest import APP_ORIGIN


def cookies(token: str) -> dict:
    """Session cookie as a request header, the way the Next.js rewrite forwards it."""
    return {"cookie": f"{SESSION_COOKIE}={token}"}


# --- health and documentation -------------------------------------------------------------------

async def test_health(client):
    r = await client.get("/api/v1/health")
    assert r.status_code == 200 and r.json() == {"data": {"status": "ok"}}
    assert r.headers["x-request-id"]


async def test_readiness_reports_real_dependencies(client):
    r = await client.get("/api/v1/health/ready")
    body = r.json()["data"]
    assert r.status_code == 200, body
    assert body["checks"] == {"database": "ok", "pgvector": "available", "schema": "ok", "redis": "ok"}


async def test_openapi_lists_versioned_routes(client):
    paths = (await client.get("/api/v1/openapi.json")).json()["paths"]
    assert {"/api/v1/me", "/api/v1/jobs", "/api/v1/applications", "/api/v1/health/ready"} <= set(paths)


async def test_request_id_is_propagated_when_well_formed(client):
    r = await client.get("/api/v1/health", headers={"x-request-id": "abc123def456"})
    assert r.headers["x-request-id"] == "abc123def456"
    r = await client.get("/api/v1/health", headers={"x-request-id": "bad id\nwith newline"})
    assert r.headers["x-request-id"] != "bad id\nwith newline"


# --- authentication -------------------------------------------------------------------------------

async def test_no_cookie_is_unauthenticated(client):
    r = await client.get("/api/v1/me")
    assert r.status_code == 401
    assert r.json() == {"error": {"code": "UNAUTHENTICATED", "message": "Please sign in to continue"}}


async def test_unknown_token_is_unauthenticated(client):
    r = await client.get("/api/v1/me", headers=cookies("not-a-real-token"))
    assert r.status_code == 401


async def test_valid_session_resolves_user_without_email(client, sign_in, user_by_role):
    employer = await user_by_role("employer")
    r = await client.get("/api/v1/me", headers=cookies(await sign_in(employer.id)))
    assert r.status_code == 200
    data = r.json()["data"]
    assert data["id"] == str(employer.id) and data["role"] == "employer"
    assert data["organisationId"]
    assert "job:create" in data["permissions"]
    assert "email" not in data  # minimum personal data


async def test_expired_and_revoked_sessions_are_rejected(client, sign_in, user_by_role):
    user = await user_by_role("candidate")
    expired = await sign_in(user.id, expires_in=timedelta(seconds=-1))
    revoked = await sign_in(user.id, revoked=True)
    assert (await client.get("/api/v1/me", headers=cookies(expired))).status_code == 401
    assert (await client.get("/api/v1/me", headers=cookies(revoked))).status_code == 401


async def test_suspended_user_is_rejected(client, db, sign_in, user_by_role):
    user = await user_by_role("candidate", 3)
    token = await sign_in(user.id)
    await db.execute(update(UserAccount).where(UserAccount.id == user.id).values(status="suspended"))
    await db.commit()
    try:
        assert await load_session_user(db, token) is None
        assert (await client.get("/api/v1/me", headers=cookies(token))).status_code == 401
    finally:
        await db.execute(update(UserAccount).where(UserAccount.id == user.id).values(status="active"))
        await db.commit()


def _request(method: str, origin: str | None) -> Request:
    headers = [(b"origin", origin.encode())] if origin else []
    return Request({"type": "http", "method": method, "headers": headers, "path": "/", "query_string": b""})


def test_cross_origin_writes_are_rejected():
    assert_same_origin(_request("GET", "https://evil.example"))  # safe method: allowed
    assert_same_origin(_request("POST", APP_ORIGIN))
    for origin in ("https://evil.example", None, "http://localhost:3000.evil.example"):
        with pytest.raises(ApiError) as err:
            assert_same_origin(_request("POST", origin))
        assert err.value.code == "FORBIDDEN"


# --- authorisation and scoping ------------------------------------------------------------------

async def test_candidate_cannot_list_pipeline_data(client, sign_in, user_by_role):
    candidate = await user_by_role("candidate")
    token = await sign_in(candidate.id)
    assert (await client.get("/api/v1/jobs", headers=cookies(token))).status_code == 403
    assert (await client.get("/api/v1/applications", headers=cookies(token))).status_code == 403


@pytest.mark.parametrize("role", ["employer", "recruiter", "consultant", "admin"])
async def test_job_list_is_scoped_and_paginated(client, db, sign_in, user_by_role, role):
    seeded = await user_by_role(role)
    token = await sign_in(seeded.id)
    user = await load_session_user(db, token)
    expected = await db.scalar(select(func.count()).select_from(JobRequirement).where(workable_jobs(user)))

    r = await client.get("/api/v1/jobs", params={"pageSize": 5}, headers=cookies(token))
    assert r.status_code == 200
    body = r.json()
    assert body["meta"]["total"] == expected
    assert body["meta"]["pageSize"] == 5
    assert len(body["data"]) == min(5, expected)
    if user.role in ("employer", "recruiter"):
        allowed = set(
            str(i) for i in (await db.scalars(select(JobRequirement.id).where(workable_jobs(user)))).all()
        )
        assert {j["id"] for j in body["data"]} <= allowed


async def test_consultant_sees_only_own_submissions(client, db, sign_in, user_by_role):
    """Creates one submission by the consultancy, then checks it is visible and no direct applicant is."""
    consultant = await user_by_role("consultant")
    token = await sign_in(consultant.id)
    user = await load_session_user(db, token)

    # A consultant-open job that already has direct applicants, and a candidate who has not applied to it.
    job_id = await db.scalar(
        select(JobRequirement.id)
        .where(workable_jobs(user), exists().where(Application.job_requirement_id == JobRequirement.id))
        .order_by(JobRequirement.id).limit(1)
    )
    assert job_id, "seed has a consultant-open job with applicants"
    candidate_id = await db.scalar(
        select(CandidateProfile.id)
        .where(searchable_candidates(user), ~exists().where(
            Application.candidate_profile_id == CandidateProfile.id, Application.job_requirement_id == job_id))
        .order_by(CandidateProfile.id).limit(1)
    )
    submission_id = uuid7()
    await db.execute(text(
        "insert into application (id, job_requirement_id, candidate_profile_id, source, sourced_by_id, updated_at) "
        "values (:id, :job, :cand, 'consultant', :by, now())"
    ), {"id": submission_id, "job": job_id, "cand": candidate_id, "by": consultant.id})
    await db.commit()
    try:
        r = await client.get("/api/v1/applications", params={"jobId": str(job_id), "pageSize": 100}, headers=cookies(token))
        assert r.status_code == 200
        assert [a["id"] for a in r.json()["data"]] == [str(submission_id)]  # direct applicants hidden

        r = await client.get("/api/v1/applications", params={"pageSize": 100}, headers=cookies(token))
        sourced = (await db.scalars(
            select(Application.sourced_by_id).where(Application.id.in_([UUID(a["id"]) for a in r.json()["data"]]))
        )).all()
        assert sourced and None not in sourced
        expected = await db.scalar(select(func.count()).select_from(Application).where(workable_applications(user)))
        assert r.json()["meta"]["total"] == expected
    finally:
        await db.execute(text("delete from application where id = :id"), {"id": submission_id})
        await db.commit()


async def test_job_filter_cannot_widen_scope(client, db, sign_in, user_by_role):
    """Asking for another organisation's job by id returns nothing rather than its applications."""
    employer = await user_by_role("employer")
    token = await sign_in(employer.id)
    user = await load_session_user(db, token)
    other_job = await db.scalar(
        select(JobRequirement.id).where(JobRequirement.organisation_id != user.organisation_id).limit(1)
    )
    r = await client.get("/api/v1/applications", params={"jobId": str(other_job)}, headers=cookies(token))
    assert r.status_code == 200 and r.json()["meta"]["total"] == 0


# --- validation, errors, rate limits ------------------------------------------------------------

async def test_validation_errors_use_the_shared_envelope(client, sign_in, user_by_role):
    token = await sign_in((await user_by_role("employer")).id)
    r = await client.get("/api/v1/jobs", params={"pageSize": 500, "status": "nonsense"}, headers=cookies(token))
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "VALIDATION_FAILED"
    assert {d["path"] for d in err["details"]} == {"pageSize", "status"}


async def test_unknown_route_is_404_envelope(client):
    r = await client.get("/api/v1/does-not-exist")
    assert r.status_code == 404 and r.json()["error"]["code"] == "NOT_FOUND"


async def test_rate_limit_blocks_after_the_limit(client, sign_in, user_by_role, monkeypatch):
    monkeypatch.setattr(get_settings(), "rate_limit_per_minute", 3)
    user = await user_by_role("employer", 1)
    async for key in get_redis().scan_iter(f"talentra:rl:u:{user.id}:*"):  # fresh window for reruns
        await get_redis().delete(key)
    token = await sign_in(user.id)
    codes = [(await client.get("/api/v1/me", headers=cookies(token))).status_code for _ in range(5)]
    assert codes[:3] == [200, 200, 200]
    assert codes[3] == 429
    r = await client.get("/api/v1/me", headers=cookies(token))
    assert r.json()["error"]["code"] == "RATE_LIMITED" and int(r.headers["retry-after"]) > 0


# --- helpers ------------------------------------------------------------------------------------

def test_uuid7_is_version_7_and_time_ordered():
    a, b = uuid7(), uuid7()
    assert a.version == 7 and b.version == 7
    assert a.int >> 80 <= b.int >> 80


def test_audit_scrub_redacts_secrets_recursively():
    out = scrub({"reason": "x", "apiKey": "k", "nested": [{"password": "p", "ok": 1}]})
    assert out == {"reason": "x", "apiKey": "[redacted]", "nested": [{"password": "[redacted]", "ok": 1}]}
