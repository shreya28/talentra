"""Uploaded-file storage. Keys can never escape the storage root.

Two backends, chosen by the STORAGE_BACKEND setting:
- "disk" (default, local development): files under UPLOAD_DIR, shared with the worker by a volume.
- "supabase" (hosted deployment): a private Supabase Storage bucket, so files survive restarts of
  hosts whose disks are temporary. The service key stays on the server and is never logged.
"""

import os
import re
from pathlib import Path
from urllib.parse import quote

import httpx

from app.core.config import get_settings
from app.rag.document_parser import ParseError

_KEY = re.compile(r"^[A-Za-z0-9][A-Za-z0-9/_.-]{0,298}$")
_TIMEOUT = httpx.Timeout(30.0, connect=10.0)


def _check_key(storage_key: str) -> None:
    if not _KEY.match(storage_key) or ".." in storage_key.split("/"):
        raise ParseError("invalid_storage_key", "The stored file reference is invalid.")


def path_for(storage_key: str) -> Path:
    """Disk location of a key (disk backend only)."""
    _check_key(storage_key)
    root = Path(get_settings().upload_dir).resolve()
    path = (root / storage_key).resolve()
    if root not in path.parents:
        raise ParseError("invalid_storage_key", "The stored file reference is invalid.")
    return path


# --- Supabase Storage ------------------------------------------------------------------------------

def _client() -> httpx.Client:
    """Separate function so tests can substitute a mock transport."""
    return httpx.Client(timeout=_TIMEOUT)


def _headers(content_type: str | None = None) -> dict[str, str]:
    key = get_settings().supabase_service_key
    if not key:
        raise RuntimeError("SUPABASE_SERVICE_KEY is not set")
    # New-style secret keys (sb_secret_...) go in `apikey` only; legacy service-role JWTs also as a bearer token.
    headers = {"apikey": key}
    if not key.startswith("sb_"):
        headers["Authorization"] = f"Bearer {key}"
    if content_type:
        headers["Content-Type"] = content_type
    return headers


def _object_url(storage_key: str) -> str:
    s = get_settings()
    if not s.supabase_url:
        raise RuntimeError("SUPABASE_URL is not set")
    return f"{s.supabase_url.rstrip('/')}/storage/v1/object/{quote(s.supabase_bucket)}/{quote(storage_key)}"


def _ensure_bucket(client: httpx.Client) -> None:
    s = get_settings()
    r = client.post(f"{s.supabase_url.rstrip('/')}/storage/v1/bucket", headers=_headers("application/json"),
                    json={"id": s.supabase_bucket, "name": s.supabase_bucket, "public": False})
    if r.status_code not in (200, 201) and "already exists" not in r.text.lower():
        raise RuntimeError(f"Could not create the storage bucket (HTTP {r.status_code})")


def _bucket_missing(r: httpx.Response) -> bool:
    return r.status_code in (400, 404) and "bucket not found" in r.text.lower()


# --- Public interface -----------------------------------------------------------------------------

def write_file(storage_key: str, data: bytes, content_type: str = "application/octet-stream") -> None:
    """Stores a new file. Never overwrites an existing one."""
    _check_key(storage_key)
    if get_settings().storage_backend == "supabase":
        with _client() as client:
            r = client.post(_object_url(storage_key), headers={**_headers(content_type), "x-upsert": "false"}, content=data)
            if _bucket_missing(r):
                _ensure_bucket(client)
                r = client.post(_object_url(storage_key), headers={**_headers(content_type), "x-upsert": "false"}, content=data)
            if r.status_code not in (200, 201):
                raise RuntimeError(f"Could not store the file (HTTP {r.status_code})")
        return
    path = path_for(storage_key)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".part")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def read_file(storage_key: str) -> bytes:
    limit = get_settings().max_document_bytes
    if get_settings().storage_backend == "supabase":
        _check_key(storage_key)
        with _client() as client:
            r = client.get(_object_url(storage_key), headers=_headers())
        if r.status_code in (400, 404):
            raise ParseError("file_missing", "The uploaded file could not be found. Upload it again.")
        if r.status_code != 200:
            raise RuntimeError(f"Could not read the file (HTTP {r.status_code})")
        if len(r.content) > limit:
            raise ParseError("too_large", f"The file is larger than {limit // (1024 * 1024)} MB.")
        return r.content
    path = path_for(storage_key)
    if not path.is_file():
        raise ParseError("file_missing", "The uploaded file could not be found. Upload it again.")
    if path.stat().st_size > limit:
        raise ParseError("too_large", f"The file is larger than {limit // (1024 * 1024)} MB.")
    return path.read_bytes()


def delete_file(storage_key: str) -> None:
    """Removes a file if it exists; used to undo a failed upload."""
    if get_settings().storage_backend == "supabase":
        _check_key(storage_key)
        s = get_settings()
        with _client() as client:
            client.request("DELETE", f"{s.supabase_url.rstrip('/')}/storage/v1/object/{quote(s.supabase_bucket)}",
                           headers=_headers("application/json"), json={"prefixes": [storage_key]})
        return
    path_for(storage_key).unlink(missing_ok=True)
