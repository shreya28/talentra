"""Audit trail writes into the shared, append-only audit_log table (same shape as src/lib/audit.ts)."""

import re
from typing import TYPE_CHECKING, Any, Literal
from uuid import UUID

from sqlalchemy import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.ids import uuid7
from app.database.models import AuditLog

if TYPE_CHECKING:
    from app.core.permissions import SessionUser

_REDACT = re.compile(r"pass(word)?|token|secret|otp|card|cvv|account_?number|ifsc|api_?key", re.IGNORECASE)


def scrub(value: Any) -> Any:
    if isinstance(value, list):
        return [scrub(v) for v in value]
    if isinstance(value, dict):
        return {k: ("[redacted]" if _REDACT.search(str(k)) else scrub(v)) for k, v in value.items()}
    return value


async def audit(
    db: AsyncSession,
    *,
    actor: "SessionUser | None",
    action: str,
    entity_type: str,
    entity_id: UUID | None = None,
    outcome: Literal["success", "denied", "failure"] = "success",
    metadata: dict | None = None,
    ip: str | None = None,
) -> None:
    """Adds an audit row to the caller's transaction. The caller commits."""
    await db.execute(
        insert(AuditLog).values(
            id=uuid7(),
            actor_id=actor.id if actor else None,
            actor_role=actor.role if actor else None,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            outcome=outcome,
            metadata_=scrub(metadata) if metadata else None,
            ip_address=ip,
        )
    )
