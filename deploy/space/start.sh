#!/bin/sh
# Starts Redis, the Celery worker (with its scheduler) and the API. If any of them stops, the
# container exits so Hugging Face restarts the whole Space rather than leaving it half-working.
set -e

redis-server --port 6379 --bind 127.0.0.1 --save "" --appendonly no --dir /tmp --loglevel warning &
REDIS_PID=$!

celery -A app.workers.celery_app:celery worker --loglevel=INFO --concurrency=2 -n worker@space -B -s /tmp/celerybeat-schedule &
WORKER_PID=$!

uvicorn app.main:app --host 0.0.0.0 --port 7860 --proxy-headers --forwarded-allow-ips "*" &
API_PID=$!

# Exit as soon as any process exits.
while kill -0 "$REDIS_PID" 2>/dev/null && kill -0 "$WORKER_PID" 2>/dev/null && kill -0 "$API_PID" 2>/dev/null; do
  sleep 5
done
echo "A Talentra process stopped; exiting so the Space restarts." >&2
exit 1
