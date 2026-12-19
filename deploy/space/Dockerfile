# Talentra API + background worker + Redis in one container, for a Hugging Face Docker Space.
# Built by .github/workflows/deploy-space.yml from backend/ plus the files in deploy/space/.
# Settings and secrets come from the Space's "Variables and secrets"; see docs/HANDOVER.md.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/opt/hf-cache \
    HF_HUB_DISABLE_TELEMETRY=1

# Redis runs inside the container: it only holds the job queue and short-lived cache.
RUN apt-get update \
 && apt-get install -y --no-install-recommends redis-server \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /srv

RUN pip install --index-url https://download.pytorch.org/whl/cpu torch
COPY requirements.txt requirements-ml.txt ./
RUN pip install -r requirements.txt -r requirements-ml.txt

ARG LOCAL_EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2
RUN python -c "from sentence_transformers import SentenceTransformer as S; S('${LOCAL_EMBEDDING_MODEL}', device='cpu')" \
 && chmod -R a+rX /opt/hf-cache
ENV HF_HUB_OFFLINE=1

COPY requirements-docs.txt ./
RUN pip install -r requirements-docs.txt

ARG LOCAL_RERANKER_MODEL=cross-encoder/ms-marco-MiniLM-L6-v2
RUN HF_HUB_OFFLINE=0 python -c "from sentence_transformers import CrossEncoder as C; C('${LOCAL_RERANKER_MODEL}', device='cpu')" && chmod -R a+rX /opt/hf-cache

COPY requirements-agents.txt ./
RUN pip install -r requirements-agents.txt

COPY . .

# Hugging Face runs Spaces as user 1000.
RUN useradd --create-home --uid 1000 talentra && chmod +x /srv/start.sh
USER talentra

ENV ENVIRONMENT=production \
    STORAGE_BACKEND=supabase \
    DB_SSL=require \
    DB_PORT=5432 \
    DB_POOL_SIZE=3 \
    DB_MAX_OVERFLOW=2 \
    REDIS_URL=redis://127.0.0.1:6379/0 \
    CELERY_BROKER_URL=redis://127.0.0.1:6379/1 \
    CELERY_RESULT_BACKEND=redis://127.0.0.1:6379/2 \
    EMBEDDING_PROVIDER=local \
    RERANKER_PROVIDER=local \
    AI_ALLOW_PERSONAL_DATA_TO_PROVIDERS=false

EXPOSE 7860
CMD ["/srv/start.sh"]
