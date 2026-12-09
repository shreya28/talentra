"""
Secure document parsing: PDF (PyMuPDF), DOCX (python-docx) and plain text.

The file type is decided from the bytes, never from the name or the declared MIME type. Every
failure is a ParseError with a stable code that is stored on the document and shown to its owner.
"""

import io
import re
import unicodedata
import zipfile
from dataclasses import dataclass, field

from app.core.config import get_settings


class ParseError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(slots=True)
class Block:
    """A run of text with its page number and, when the format says so, that it is a heading."""

    text: str
    page: int | None = None
    is_heading: bool = False


@dataclass(slots=True)
class ParsedDocument:
    kind: str  # pdf | docx | txt
    mime_type: str
    blocks: list[Block] = field(default_factory=list)
    page_count: int | None = None

    @property
    def char_count(self) -> int:
        return sum(len(b.text) for b in self.blocks)


MIME = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "txt": "text/plain",
}


def sniff(data: bytes) -> str:
    if data[:5] == b"%PDF-":
        return "pdf"
    if data[:4] == b"PK\x03\x04":
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                names = set(z.namelist())
        except zipfile.BadZipFile as exc:
            raise ParseError("corrupt_file", "The file looks like a Word document but cannot be opened.") from exc
        if "word/document.xml" in names:
            if any(n.startswith("word/vbaProject") for n in names):
                raise ParseError("unsupported_type", "Word files with macros are not accepted.")
            return "docx"
        raise ParseError("unsupported_type", "Only PDF, Word (.docx) and plain-text files are accepted.")
    if b"\x00" in data[:4096]:
        raise ParseError("unsupported_type", "Only PDF, Word (.docx) and plain-text files are accepted.")
    return "txt"


def _parse_pdf(data: bytes, max_pages: int) -> ParsedDocument:
    import pymupdf

    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise ParseError("corrupt_file", "The PDF could not be opened. It may be damaged.") from exc
    with doc:
        if doc.needs_pass or doc.is_encrypted:
            raise ParseError("encrypted_file", "The PDF is password-protected. Upload a copy without a password.")
        if doc.page_count == 0:
            raise ParseError("empty_document", "The PDF has no pages.")
        if doc.page_count > max_pages:
            raise ParseError("too_many_pages", f"The document has {doc.page_count} pages; the limit is {max_pages}.")
        parsed = ParsedDocument("pdf", MIME["pdf"], page_count=doc.page_count)
        for number, page in enumerate(doc, start=1):
            # Blocks come back in reading order; each is (x0, y0, x1, y1, text, block_no, block_type).
            for b in page.get_text("blocks", sort=True):
                if b[6] != 0:  # 1 = image block
                    continue
                text = b[4].strip()
                if text:
                    parsed.blocks.append(Block(text, number))
    return parsed


def _parse_docx(data: bytes) -> ParsedDocument:
    import docx

    try:
        document = docx.Document(io.BytesIO(data))
    except Exception as exc:
        raise ParseError("corrupt_file", "The Word document could not be opened. It may be damaged.") from exc
    parsed = ParsedDocument("docx", MIME["docx"])
    for p in document.paragraphs:
        text = p.text.strip()
        if text:
            style = (p.style.name if p.style is not None else "") or ""
            parsed.blocks.append(Block(text, None, is_heading=style.lower().startswith("heading")))
    for table in document.tables:  # skills are often laid out in tables
        for row in table.rows:
            cells = [c.text.strip() for c in row.cells if c.text.strip()]
            if cells:
                parsed.blocks.append(Block(" | ".join(dict.fromkeys(cells))))
    return parsed


def _parse_txt(data: bytes) -> ParsedDocument:
    for encoding in ("utf-8-sig", "utf-16"):
        try:
            text = data.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise ParseError("unsupported_encoding", "The text file is not UTF-8 encoded.")
    parsed = ParsedDocument("txt", MIME["txt"])
    for para in re.split(r"\n\s*\n", text):
        if para.strip():
            parsed.blocks.append(Block(para.strip()))
    return parsed


def parse_document(data: bytes) -> ParsedDocument:
    s = get_settings()
    if not data:
        raise ParseError("empty_document", "The file is empty.")
    if len(data) > s.max_document_bytes:
        raise ParseError("too_large", f"The file is larger than {s.max_document_bytes // (1024 * 1024)} MB.")
    kind = sniff(data)
    parsed = {"pdf": lambda: _parse_pdf(data, s.max_document_pages), "docx": lambda: _parse_docx(data), "txt": lambda: _parse_txt(data)}[kind]()
    for block in parsed.blocks:
        block.text = normalise(block.text)
    parsed.blocks = [b for b in parsed.blocks if b.text]
    if parsed.char_count < 40:
        code = "no_text" if kind == "pdf" else "empty_document"
        hint = " It may be a scanned image; upload a text-based PDF or a Word file." if kind == "pdf" else ""
        raise ParseError(code, "No readable text was found in the document." + hint)
    return parsed


_SOFT_HYPHEN_BREAK = re.compile(r"(\w)-\n(\w)")
_SPACES = re.compile(r"[ \t\u00a0]+")
_BLANKS = re.compile(r"\n{3,}")
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]")
_BULLETS = re.compile(r"^[ \t]*[\u2022\u25aa\u25e6\u25cf\u25a0*\u2013\u2014-][ \t]+", re.MULTILINE)


def normalise(text: str) -> str:
    """NFKC, joined hyphenation, plain bullets, collapsed whitespace, and no control or bidi characters."""
    text = unicodedata.normalize("NFKC", text)
    text = _CONTROL.sub("", text)  # also removes invisible bidi overrides used to hide text
    text = _SOFT_HYPHEN_BREAK.sub(r"\1\2", text)
    text = _BULLETS.sub("- ", text)
    text = _SPACES.sub(" ", text)
    text = "\n".join(line.strip() for line in text.splitlines())
    return _BLANKS.sub("\n\n", text).strip()
