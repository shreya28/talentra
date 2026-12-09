"""Response envelope shared with the Next.js API: {"data": ..., "meta": {...}}."""

from typing import Generic, TypeVar

from fastapi import Query
from pydantic import BaseModel, ConfigDict, Field

T = TypeVar("T")


class Envelope(BaseModel, Generic[T]):
    data: T
    meta: dict | None = None


class PageMeta(BaseModel):
    page: int
    page_size: int = Field(serialization_alias="pageSize")
    total: int
    pages: int


class Page(BaseModel, Generic[T]):
    model_config = ConfigDict(populate_by_name=True)
    data: list[T]
    meta: PageMeta


class PageParams(BaseModel):
    page: int
    page_size: int

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.page_size


def page_params(
    page: int = Query(1, ge=1, le=10_000),
    page_size: int = Query(20, ge=1, le=100, alias="pageSize"),
) -> PageParams:
    return PageParams(page=page, page_size=page_size)


def page_meta(params: PageParams, total: int) -> PageMeta:
    return PageMeta(page=params.page, page_size=params.page_size, total=total, pages=max(1, -(-total // params.page_size)))
