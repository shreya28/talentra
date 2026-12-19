"""Uploaded-file storage: the Supabase backend speaks the Storage REST API correctly, and the disk
backend behaves as before. No network: the Supabase calls go to a mock transport."""

import httpx
import pytest

from app.core.config import get_settings
from app.rag import storage
from app.rag.document_parser import ParseError


@pytest.fixture
def supabase(monkeypatch):
    s = get_settings()
    for name, value in {"storage_backend": "supabase", "supabase_url": "https://example.supabase.co/",
                        "supabase_service_key": "sb_secret_test", "supabase_bucket": "uploads"}.items():
        monkeypatch.setattr(s, name, value)
    store: dict[str, bytes] = {}
    calls: list[httpx.Request] = []
    state = {"bucket": False}

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        path = request.url.path
        if path == "/storage/v1/bucket" and request.method == "POST":
            state["bucket"] = True
            return httpx.Response(200, json={"name": "uploads"})
        prefix = "/storage/v1/object/uploads"
        if not path.startswith(prefix):
            return httpx.Response(404)
        key = path[len(prefix) + 1:]
        if request.method == "POST":
            if not state["bucket"]:
                return httpx.Response(400, json={"error": "Bucket not found"})
            if key in store:
                return httpx.Response(409, json={"error": "Duplicate"})
            store[key] = request.content
            return httpx.Response(200, json={"Key": key})
        if request.method == "GET":
            return httpx.Response(200, content=store[key]) if key in store else httpx.Response(400, json={"error": "not_found"})
        if request.method == "DELETE":
            import json
            for k in json.loads(request.content)["prefixes"]:
                store.pop(k, None)
            return httpx.Response(200, json=[])
        return httpx.Response(405)

    monkeypatch.setattr(storage, "_client", lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    return {"store": store, "calls": calls}


def test_supabase_round_trip_creates_the_bucket_once_and_never_overwrites(supabase):
    storage.write_file("resumes/a/b.pdf", b"%PDF-1.4 sample", "application/pdf")
    assert storage.read_file("resumes/a/b.pdf") == b"%PDF-1.4 sample"
    with pytest.raises(RuntimeError):
        storage.write_file("resumes/a/b.pdf", b"replacement")  # x-upsert is false
    first = supabase["calls"][0]
    assert first.headers["apikey"] == "sb_secret_test"
    assert "authorization" not in first.headers  # new-style secret keys are not bearer tokens
    assert first.headers["x-upsert"] == "false"
    assert sum(1 for c in supabase["calls"] if c.url.path == "/storage/v1/bucket") == 1


def test_supabase_missing_and_deleted_files(supabase):
    with pytest.raises(ParseError) as exc:
        storage.read_file("resumes/none.pdf")
    assert exc.value.code == "file_missing"
    storage.write_file("resumes/x.docx", b"PK data")
    storage.delete_file("resumes/x.docx")
    assert "resumes/x.docx" not in supabase["store"]


def test_supabase_legacy_jwt_key_is_also_sent_as_bearer(supabase, monkeypatch):
    monkeypatch.setattr(get_settings(), "supabase_service_key", "eyJhbGciOi.legacy.jwt")
    storage.write_file("resumes/c.pdf", b"%PDF")
    assert supabase["calls"][-1].headers["authorization"] == "Bearer eyJhbGciOi.legacy.jwt"


@pytest.mark.parametrize("key", ["../etc/passwd", "resumes/../../secret", "/abs.pdf", ""])
def test_supabase_keys_are_checked_before_any_request(supabase, key):
    with pytest.raises(ParseError):
        storage.write_file(key, b"x")
    assert supabase["calls"] == []


def test_disk_backend_round_trip(tmp_path, monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "storage_backend", "disk")
    monkeypatch.setattr(s, "upload_dir", str(tmp_path))
    storage.write_file("resumes/d/e.pdf", b"%PDF disk")
    assert storage.read_file("resumes/d/e.pdf") == b"%PDF disk"
    storage.delete_file("resumes/d/e.pdf")
    assert not (tmp_path / "resumes/d/e.pdf").exists()
