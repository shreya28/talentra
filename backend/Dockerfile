FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/opt/hf-cache \
    HF_HUB_DISABLE_TELEMETRY=1

WORKDIR /srv

# CPU-only PyTorch (the CUDA build is several GB larger and unused here).
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch
COPY requirements.txt requirements-ml.txt requirements-dev.txt ./
ARG INSTALL_DEV=false
RUN pip install -r requirements.txt -r requirements-ml.txt \
 && if [ "$INSTALL_DEV" = "true" ]; then pip install -r requirements-dev.txt; fi

# Bake the local embedding model into the image so embedding works offline.
ARG LOCAL_EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2
RUN python -c "from sentence_transformers import SentenceTransformer as S; S('${LOCAL_EMBEDDING_MODEL}', device='cpu')" \
 && chmod -R a+rX /opt/hf-cache
ENV HF_HUB_OFFLINE=1

COPY requirements-docs.txt ./
RUN pip install -r requirements-docs.txt

# Bake the local reranker (a cross-encoder) the same way, for offline reranking.
ARG LOCAL_RERANKER_MODEL=cross-encoder/ms-marco-MiniLM-L6-v2
RUN HF_HUB_OFFLINE=0 python -c "from sentence_transformers import CrossEncoder as C; C('${LOCAL_RERANKER_MODEL}', device='cpu')"  && chmod -R a+rX /opt/hf-cache

COPY requirements-agents.txt ./
RUN pip install -r requirements-agents.txt

COPY . .

# Never run as root.
RUN useradd --create-home --uid 10001 talentra
USER talentra

EXPOSE 8010
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8010/api/v1/health')"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8010", "--proxy-headers", "--forwarded-allow-ips", "*"]
