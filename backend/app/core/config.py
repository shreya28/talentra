"""Typed settings, read from the environment. Secrets are never logged or echoed."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=None, extra="ignore", case_sensitive=False)

    environment: Literal["development", "test", "production"] = "development"
    app_url: str = Field("http://localhost:3000", alias="APP_URL")

    # Database: components rather than a URL, so passwords with special characters are safe.
    db_host: str = "db"
    db_port: int = 5432
    db_name: str = Field(..., alias="POSTGRES_DB")
    db_user: str = Field(..., alias="POSTGRES_USER")
    db_password: SecretStr = Field(..., alias="POSTGRES_PASSWORD")
    db_pool_size: int = 10
    db_max_overflow: int = 10

    redis_url: str = "redis://redis:6379/0"

    # Service-to-service calls (Next.js or the worker -> FastAPI).
    internal_service_token: SecretStr = Field(..., alias="INTERNAL_SERVICE_TOKEN", min_length=32)

    # Requests per minute, per signed-in user (or per IP when anonymous).
    rate_limit_per_minute: int = 120

    log_level: str = "INFO"

    @property
    def is_production(self) -> bool:
        return self.environment == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
