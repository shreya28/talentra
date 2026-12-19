"""
Async engine and session for the single Talentra PostgreSQL database (shared with Prisma).

asyncpg connections belong to the event loop that opened them. The API server has one loop, but
Celery tasks run each body in a fresh loop (and test workers run on other threads), so engines are
kept per event loop: a connection is never handed to a loop that does not own it.
"""

import asyncio
from collections.abc import AsyncIterator

from sqlalchemy import URL
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings

_engines: dict[int, tuple[AsyncEngine, async_sessionmaker[AsyncSession]]] = {}


def database_url() -> URL:
    s = get_settings()
    return URL.create(
        "postgresql+asyncpg",
        username=s.db_user,
        password=s.db_password.get_secret_value(),
        host=s.db_host,
        port=s.db_port,
        database=s.db_name,
    )


def _loop_key() -> int:
    try:
        return id(asyncio.get_running_loop())
    except RuntimeError:
        return 0


def _entry() -> tuple[AsyncEngine, async_sessionmaker[AsyncSession]]:
    key = _loop_key()
    if key not in _engines:
        s = get_settings()
        engine = create_async_engine(
            database_url(),
            pool_size=s.db_pool_size,
            max_overflow=s.db_max_overflow,
            pool_pre_ping=True,
            connect_args={"server_settings": {"application_name": "talentra-backend"},
                          **({"ssl": "require"} if s.db_ssl == "require" else {})},
        )
        _engines[key] = (engine, async_sessionmaker(engine, expire_on_commit=False))
    return _engines[key]


def get_engine() -> AsyncEngine:
    return _entry()[0]


def sessionmaker() -> async_sessionmaker[AsyncSession]:
    return _entry()[1]


async def dispose_engine() -> None:
    """Disposes the engine that belongs to the current event loop."""
    entry = _engines.pop(_loop_key(), None)
    if entry is not None:
        await entry[0].dispose()


async def get_db() -> AsyncIterator[AsyncSession]:
    """FastAPI dependency: one session per request, rolled back unless the handler commits."""
    async with sessionmaker()() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise
