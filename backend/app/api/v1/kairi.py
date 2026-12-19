"""
Kairi chat. The browser keeps the conversation (session storage) and sends the recent turns with
each message; nothing is stored here beyond the usual AI usage record (metadata only, never text).
"""

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.permissions import SessionUser
from app.core.security import require_permission
from app.database.connection import get_db
from app.kairi import service
from app.kairi.service import KairiTurn

router = APIRouter(prefix="/kairi", tags=["kairi"])
signed_in = require_permission("job:read_published")  # every role that can sign in


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class ChatBody(BaseModel):
    messages: list[Turn] = Field(min_length=1, max_length=40)
    path: str = Field(default="/app", max_length=200, pattern=r"^/[A-Za-z0-9/_\-\[\]]*$")
    page_title: str | None = Field(default=None, alias="pageTitle", max_length=120)
    mode: Literal["companion", "expert"] = "companion"

    model_config = {"populate_by_name": True}


@router.post("/chat", summary="One reply from Kairi, grounded in the platform guide")
async def chat(body: ChatBody, user: SessionUser = Depends(signed_in), db: AsyncSession = Depends(get_db)) -> dict:
    if body.messages[-1].role != "user":
        raise ApiError("VALIDATION_FAILED", "The last message must be from the user.")
    out = await service.reply(db, user, [KairiTurn(t.role, t.content) for t in body.messages],
                              path=body.path, page_title=body.page_title, mode=body.mode)
    return {"data": {"reply": out.reply, "expression": out.expression, "personalised": out.personalised}}
