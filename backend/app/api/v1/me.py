from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.core.permissions import ROLE_PERMISSIONS, SessionUser
from app.core.security import current_user

router = APIRouter(tags=["identity"])


class Me(BaseModel):
    id: UUID
    full_name: str = Field(serialization_alias="fullName")
    role: str
    organisation_id: UUID | None = Field(serialization_alias="organisationId")
    permissions: list[str]


@router.get("/me", summary="The signed-in user as the backend sees them", response_model_by_alias=True)
async def me(user: SessionUser = Depends(current_user)) -> dict:
    # Email is deliberately omitted: the backend returns the minimum personal data it needs to.
    body = Me(
        id=user.id,
        full_name=user.full_name,
        role=user.role,
        organisation_id=user.organisation_id,
        permissions=sorted(ROLE_PERMISSIONS[user.role]),
    )
    return {"data": body.model_dump(by_alias=True, mode="json")}
