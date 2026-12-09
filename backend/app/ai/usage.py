"""Records every model call in ai_usage_record. Counts and timings only, never text."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Literal
from uuid import UUID

from sqlalchemy import func, insert, select

from app.core.config import get_settings
from app.core.ids import uuid7
from app.core.logging import get_logger, request_id_var
from app.database.connection import sessionmaker
from app.database.models import AiUsageRecord

log = get_logger("talentra.ai.usage")


@dataclass(slots=True)
class UsageEvent:
    operation: Literal["chat", "embedding"]
    provider: str
    model: str
    purpose: str
    status: Literal["success", "error", "blocked"]
    user_id: UUID | None = None
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: int = 0
    error_code: str | None = None
    contains_personal_data: bool = False
    execution_id: UUID | None = None


def estimate_cost_usd(provider: str, model: str, input_tokens: int, output_tokens: int) -> Decimal | None:
    """Returns None when no price is configured: an unknown cost is never shown as zero."""
    if provider == "local":
        return Decimal("0")
    price = get_settings().ai_model_prices_usd.get(f"{provider}:{model}")
    if not price:
        return None
    total = (input_tokens * price.get("input", 0) + output_tokens * price.get("output", 0)) / 1_000_000
    return Decimal(str(round(total, 6)))


async def record_usage(event: UsageEvent) -> None:
    """Written in its own transaction, so usage is kept even when the caller's work rolls back."""
    try:
        async with sessionmaker()() as db:
            await db.execute(
                insert(AiUsageRecord).values(
                    id=uuid7(),
                    user_id=event.user_id,
                    operation=event.operation,
                    provider=event.provider,
                    model=event.model[:120],
                    purpose=event.purpose[:60],
                    input_tokens=event.input_tokens,
                    output_tokens=event.output_tokens,
                    latency_ms=event.latency_ms,
                    status=event.status,
                    error_code=event.error_code,
                    cost_usd=estimate_cost_usd(event.provider, event.model, event.input_tokens, event.output_tokens)
                    if event.status == "success" else None,
                    contains_personal_data=event.contains_personal_data,
                    request_id=request_id_var.get(),
                    execution_id=event.execution_id,
                )
            )
            await db.commit()
    except Exception:
        # Losing a usage row must be visible, but must not fail the user's request.
        log.error("could not record AI usage", exc_info=True)


async def tokens_used_today(user_id: UUID) -> int:
    since = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    async with sessionmaker()() as db:
        total = await db.scalar(
            select(func.coalesce(func.sum(AiUsageRecord.input_tokens + AiUsageRecord.output_tokens), 0)).where(
                AiUsageRecord.user_id == user_id,
                AiUsageRecord.operation == "chat",
                AiUsageRecord.created_at >= since,
                AiUsageRecord.created_at < since + timedelta(days=1),
            )
        )
    return int(total or 0)
