"""Read-only access to uploaded files in the shared storage root. Keys can never escape the root."""

import re
from pathlib import Path

from app.core.config import get_settings
from app.rag.document_parser import ParseError

_KEY = re.compile(r"^[A-Za-z0-9][A-Za-z0-9/_.-]{0,298}$")


def path_for(storage_key: str) -> Path:
    if not _KEY.match(storage_key) or ".." in storage_key.split("/"):
        raise ParseError("invalid_storage_key", "The stored file reference is invalid.")
    root = Path(get_settings().upload_dir).resolve()
    path = (root / storage_key).resolve()
    if root not in path.parents:
        raise ParseError("invalid_storage_key", "The stored file reference is invalid.")
    return path


def read_file(storage_key: str) -> bytes:
    path = path_for(storage_key)
    if not path.is_file():
        raise ParseError("file_missing", "The uploaded file could not be found. Upload it again.")
    limit = get_settings().max_document_bytes
    if path.stat().st_size > limit:
        raise ParseError("too_large", f"The file is larger than {limit // (1024 * 1024)} MB.")
    return path.read_bytes()
