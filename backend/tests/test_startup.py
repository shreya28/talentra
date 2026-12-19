"""Start-up waits for a database that is still starting, but never retries a schema mismatch."""

import asyncpg
import pytest

from app import main
from app.database.schema_check import SchemaMismatch


async def test_startup_retries_until_the_database_accepts_connections(monkeypatch):
    calls = {"n": 0}

    async def flaky(_engine):
        calls["n"] += 1
        if calls["n"] < 3:
            raise asyncpg.exceptions.CannotConnectNowError("the database system is starting up")

    monkeypatch.setattr(main, "assert_schema_compatible", flaky)
    await main._wait_for_database(attempts=5, delay=0)
    assert calls["n"] == 3


async def test_startup_gives_up_after_the_last_attempt(monkeypatch):
    async def down(_engine):
        raise ConnectionRefusedError("refused")

    monkeypatch.setattr(main, "assert_schema_compatible", down)
    with pytest.raises(ConnectionRefusedError):
        await main._wait_for_database(attempts=2, delay=0)


async def test_a_schema_mismatch_fails_at_once(monkeypatch):
    calls = {"n": 0}

    async def mismatch(_engine):
        calls["n"] += 1
        raise SchemaMismatch("missing columns")

    monkeypatch.setattr(main, "assert_schema_compatible", mismatch)
    with pytest.raises(SchemaMismatch):
        await main._wait_for_database(attempts=5, delay=0)
    assert calls["n"] == 1
