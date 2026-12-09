"""
The Python access policy must match the TypeScript one exactly.

scripts/policy-snapshot.ts records what src/lib/auth/policy.ts allows for a sample of seeded users;
here the Python port answers the same questions against the same database. Any difference fails.
Sessions are created for each user so the identity loader (organisation, candidate profile) is
compared too, not just the policy functions.
"""

import json
from pathlib import Path
from uuid import UUID

import pytest
from sqlalchemy import select

from app.core.permissions import (
    ROLE_PERMISSIONS,
    manageable_jobs,
    searchable_candidates,
    viewable_candidates,
    workable_applications,
    workable_jobs,
)
from app.core.security import load_session_user
from app.database.models import Application, CandidateProfile, JobRequirement

SNAPSHOT = Path(__file__).parent / "fixtures" / "policy_snapshot.json"


@pytest.fixture(scope="module")
def snapshot() -> dict:
    if not SNAPSHOT.exists():
        pytest.fail("Policy snapshot missing. Run `npm run test:backend` from the repository root, which generates it first.")
    return json.loads(SNAPSHOT.read_text())


def test_role_permission_maps_match(snapshot):
    python = {role: sorted(perms) for role, perms in ROLE_PERMISSIONS.items()}
    assert python == snapshot["rolePermissions"]


def test_snapshot_covers_every_scoped_role(snapshot):
    roles = {u["role"] for u in snapshot["users"]}
    for role in ("employer", "recruiter", "consultant", "candidate", "admin", "super_admin", "placement_officer"):
        assert role in roles, f"snapshot has no {role}; parity for that role is unverified"


async def _ids(db, stmt) -> list[str]:
    return sorted(str(i) for i in (await db.scalars(stmt)).all())


async def test_policy_results_match_typescript(snapshot, db, sign_in):
    mismatches = []
    for expected in snapshot["users"]:
        token = await sign_in(UUID(expected["id"]))
        user = await load_session_user(db, token)
        assert user is not None, f"session for {expected['role']} {expected['id']} did not resolve"

        identity = {
            "organisationId": str(user.organisation_id) if user.organisation_id else None,
            "candidateProfileId": str(user.candidate_profile_id) if user.candidate_profile_id else None,
        }
        for key, value in identity.items():
            if value != expected[key]:
                mismatches.append(f"{expected['role']} {expected['id']}: {key} {value} != {expected[key]}")

        actual = {
            "workableJobs": await _ids(db, select(JobRequirement.id).where(workable_jobs(user))),
            "manageableJobs": await _ids(db, select(JobRequirement.id).where(manageable_jobs(user))),
            "workableApplications": await _ids(db, select(Application.id).where(workable_applications(user))),
            "searchableCandidates": await _ids(db, select(CandidateProfile.id).where(searchable_candidates(user))),
            "viewableCandidates": await _ids(db, select(CandidateProfile.id).where(viewable_candidates(user))),
        }
        for key, ids in actual.items():
            if ids != expected[key]:
                extra = set(ids) - set(expected[key])
                missing = set(expected[key]) - set(ids)
                mismatches.append(f"{expected['role']} {expected['id']}: {key} +{len(extra)} -{len(missing)}")

    assert not mismatches, "Python policy differs from TypeScript:\n" + "\n".join(mismatches)


async def test_scopes_are_not_trivially_empty(snapshot):
    """Guards against a parity test that passes only because both sides return nothing."""
    by_role = {u["role"]: u for u in snapshot["users"]}
    assert by_role["employer"]["workableJobs"]
    assert by_role["employer"]["workableApplications"]
    assert by_role["consultant"]["workableJobs"]
    assert by_role["employer"]["searchableCandidates"]
    assert by_role["employer"]["viewableCandidates"]
    assert not by_role["candidate"]["workableJobs"]
