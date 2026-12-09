"""
Backend tests run against the seeded TEST database (talentra_test), never the dev database.
Run them with `npm run test:backend` from the repository root.
"""

import secrets
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from uuid import UUID

import httpx
import pytest
from sqlalchemy import delete, insert, select

from app.core.config import get_settings
from app.core.ids import uuid7
from app.core.security import sha256_hex
from app.database.connection import dispose_engine, sessionmaker
from app.database.models import Role, Session, UserAccount
from app.main import create_app

APP_ORIGIN = "http://localhost:3000"


def pytest_configure(config):
    name = get_settings().db_name
    if not name.endswith("_test"):
        raise pytest.UsageError(f'Refusing to run against "{name}": the test database name must end in _test.')


@pytest.fixture(scope="session", autouse=True)
async def _engine_lifecycle() -> AsyncIterator[None]:
    yield
    await dispose_engine()


@pytest.fixture
async def db():
    async with sessionmaker()() as s:
        yield s


@pytest.fixture(scope="session")
def app():
    return create_app()


@pytest.fixture
async def client(app) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://backend.test") as c:
        yield c


@pytest.fixture
async def sign_in(db):
    """Creates real session rows for seeded users (as the Next.js sign-in would) and removes them afterwards."""
    created: list[UUID] = []

    async def _sign_in(user_id: UUID, *, expires_in: timedelta = timedelta(days=1), revoked: bool = False) -> str:
        token = secrets.token_urlsafe(32)
        sid = uuid7()
        await db.execute(
            insert(Session).values(
                id=sid,
                user_id=user_id,
                token_hash=sha256_hex(token),
                expires_at=datetime.now(UTC) + expires_in,
                revoked_at=datetime.now(UTC) if revoked else None,
            )
        )
        await db.commit()
        created.append(sid)
        return token

    yield _sign_in
    if created:
        await db.execute(delete(Session).where(Session.id.in_(created)))
        await db.commit()


@pytest.fixture
async def user_by_role(db):
    async def _find(role: str, index: int = 0) -> UserAccount:
        rows = (
            await db.scalars(
                select(UserAccount)
                .join(Role, Role.id == UserAccount.role_id)
                .where(
                    Role.code == role,
                    UserAccount.status == "active",
                    UserAccount.deleted_at.is_(None),
                    UserAccount.email.endswith("@demo.talentra.test"),  # seeded accounts only
                )
                .order_by(UserAccount.email)
            )
        ).all()
        if len(rows) <= index:
            raise AssertionError(f"seed has no active demo {role} #{index}")
        return rows[index]

    return _find
