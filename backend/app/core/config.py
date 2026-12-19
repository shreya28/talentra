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
    # "require" for hosted databases such as Supabase (use its session pooler, port 5432).
    db_ssl: Literal["disable", "require"] = "disable"

    redis_url: str = "redis://redis:6379/0"

    # Service-to-service calls (Next.js or the worker -> FastAPI).
    internal_service_token: SecretStr = Field(..., alias="INTERNAL_SERVICE_TOKEN", min_length=32)

    # Requests per minute, per signed-in user (or per IP when anonymous).
    rate_limit_per_minute: int = 120

    log_level: str = "INFO"

    # --- Language models (OpenAI-compatible chat APIs) --------------------------------------
    # Blank key = provider not configured. Blank model = configured but unusable until chosen
    # (GET /api/v1/ai/providers/{provider}/models lists what a key can use).
    llm_provider: Literal["gemini", "xai", "openai", "none"] = "none"
    gemini_api_key: SecretStr | None = None
    xai_api_key: SecretStr | None = None
    openai_api_key: SecretStr | None = None
    gemini_model: str = ""
    xai_model: str = ""
    openai_model: str = ""
    llm_timeout_seconds: float = 45.0
    llm_max_retries: int = 3

    # Personal data never leaves for an external provider unless this is explicitly true.
    ai_allow_personal_data_to_providers: bool = False
    # Per-user daily cap on language-model tokens (input + output). 0 disables the cap.
    ai_daily_token_budget_per_user: int = 200_000
    # Optional prices for cost estimates, USD per million tokens:
    # {"openai:<model>": {"input": 0.15, "output": 0.6}}. Unpriced calls record cost as unknown.
    ai_model_prices_usd: dict[str, dict[str, float]] = {}

    # --- Embeddings ----------------------------------------------------------------------------
    embedding_provider: Literal["local", "openai", "gemini"] = "local"
    embedding_dimensions: int = 384  # fixed: it is the width of the pgvector columns
    local_embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    openai_embedding_model: str = ""
    gemini_embedding_model: str = ""

    # --- Retrieval ------------------------------------------------------------------------------
    # "local" reranks with the cross-encoder baked into the image; "none" keeps the fused order.
    reranker_provider: Literal["local", "none"] = "local"
    local_reranker_model: str = "cross-encoder/ms-marco-MiniLM-L6-v2"
    retrieval_candidates: int = 40  # per retriever, before fusion
    rerank_candidates: int = 30  # fused results passed to the reranker
    rag_sync_interval_seconds: int = 120
    match_sync_interval_seconds: int = 180
    # Agents (AI-07): hard limits for every run.
    agent_max_steps: int = 12
    agent_timeout_seconds: int = 120
    agent_max_tokens: int = 20_000  # model tokens (input + output) one run may use
    agent_approval_ttl_hours: int = 72
    # Data pipelines (AI-08): how often the scheduler checks for due pipelines, and the default interval.
    pipeline_check_interval_seconds: int = 300
    pipeline_default_schedule_seconds: int = 900
    # Active provider health checks send a tiny prompt (a few tokens) to each routable provider.
    # 0 = off: passive health from real traffic is always available and costs nothing.
    ai_health_check_interval_seconds: int = 0

    # --- Documents --------------------------------------------------------------------------
    # Root of the shared upload storage (mounted read-only into the containers).
    upload_dir: str = "/data/uploads"
    # "disk" for local development; "supabase" when the host's disk is temporary (see docs/HANDOVER.md).
    storage_backend: Literal["disk", "supabase"] = "disk"
    supabase_url: str = ""
    supabase_service_key: str = ""  # server-side secret; never sent to browsers or logged
    supabase_bucket: str = "uploads"
    max_document_bytes: int = 5 * 1024 * 1024  # matches the resume_size_chk constraint
    max_document_pages: int = 20
    chunk_target_tokens: int = 220
    chunk_max_tokens: int = 320

    # --- Background worker ---------------------------------------------------------------------
    celery_broker_url: str = "redis://redis:6379/1"
    celery_result_backend: str = "redis://redis:6379/2"

    @property
    def is_production(self) -> bool:
        return self.environment == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
