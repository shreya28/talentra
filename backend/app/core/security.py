"""
Authentication for the FastAPI service.

Browser requests reach FastAPI only through the Next.js rewrite of /api/v1/*, carrying the same
`talentra_session` cookie. We validate it against the shared `session` table with exactly the rules
of getSessionUser() in src/lib/auth/session.ts. There is no second login system and no JWT.
"""

import hashlib
import hmac
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from urllib.parse import urlsplit

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ApiError, forbidden, unauthenticated
from app.core.logging import user_id_var
from app.core.permissions import SessionUser, has_permission
from app.database.connection import get_db
from app.database.models import CandidateProfile, OrganisationMember, Role, Session, UserAccount

SESSION_COOKIE = "talentra_session"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _origin(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}"


def assert_same_origin(request: Request) -> None:
    """CSRF defence for cookie-authenticated requests, mirroring the Next.js route() wrapper."""
    if request.method in SAFE_METHODS:
        return
    origin = request.headers.get("origin")
    if not origin or origin != _origin(get_settings().app_url):
        raise ApiError("FORBIDDEN", "Cross-origin request rejected")


async def load_session_user(db: AsyncSession, token: str) -> SessionUser | None:
    row = (
        await db.execute(
            select(Session.id, Session.expires_at, Session.revoked_at, UserAccount, Role.code)
            .join(UserAccount, UserAccount.id == Session.user_id)
            .join(Role, Role.id == UserAccount.role_id)
            .where(Session.token_hash == sha256_hex(token))
        )
    ).first()
    if row is None:
        return None
    session_id, expires_at, revoked_at, user, role_code = row
    if revoked_at is not None or expires_at <= datetime.now(UTC):
        return None
    if user.status != "active" or user.deleted_at is not None:
        return None

    org_id = await db.scalar(
        select(OrganisationMember.organisation_id)
        .where(OrganisationMember.user_id == user.id, OrganisationMember.is_active.is_(True))
        .order_by(OrganisationMember.joined_at.asc())
        .limit(1)
    )
    profile_id = await db.scalar(select(CandidateProfile.id).where(CandidateProfile.user_id == user.id))
    return SessionUser(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=role_code,
        session_id=session_id,
        organisation_id=org_id,
        candidate_profile_id=profile_id,
    )


async def optional_user(request: Request, db: AsyncSession = Depends(get_db)) -> SessionUser | None:
    token = request.cookies.get(SESSION_COOKIE)
    if not token or len(token) > 200:
        return None
    user = await load_session_user(db, token)
    if user:
        user_id_var.set(str(user.id))
        request.state.user = user
    return user


async def current_user(request: Request, user: SessionUser | None = Depends(optional_user)) -> SessionUser:
    if user is None:
        raise unauthenticated()
    assert_same_origin(request)
    return user


def require_permission(permission: str) -> Callable[..., Awaitable[SessionUser]]:
    async def dependency(user: SessionUser = Depends(current_user)) -> SessionUser:
        if not has_permission(user.role, permission):
            raise forbidden()
        return user

    return dependency


async def require_internal_service(request: Request) -> None:
    """Service-to-service calls: constant-time comparison against INTERNAL_SERVICE_TOKEN."""
    supplied = request.headers.get("x-internal-token", "")
    expected = get_settings().internal_service_token.get_secret_value()
    if not supplied or not hmac.compare_digest(supplied.encode(), expected.encode()):
        raise unauthenticated()
