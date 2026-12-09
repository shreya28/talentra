"""Startup guard: every mirrored column must exist in the Prisma-owned schema."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.database.models import Base


class SchemaMismatch(RuntimeError):
    pass


async def missing_columns(engine: AsyncEngine) -> list[str]:
    async with engine.connect() as conn:
        rows = await conn.execute(
            text("select table_name, column_name from information_schema.columns where table_schema = 'public'")
        )
        present = {(t, c) for t, c in rows}
    missing = []
    for table in Base.metadata.sorted_tables:
        for col in table.columns:
            if (table.name, col.name) not in present:
                missing.append(f"{table.name}.{col.name}")
    return missing


async def assert_schema_compatible(engine: AsyncEngine) -> None:
    missing = await missing_columns(engine)
    if missing:
        raise SchemaMismatch(
            "Database is missing columns the backend expects (run `npm run db:migrate`): " + ", ".join(missing)
        )
