"""
Section-aware chunking for resumes and similar documents.

Headings such as "Work Experience" or "Education" start a new section; chunks never cross a
section boundary. Inside a section, text is packed sentence by sentence (bullets count as
sentences) up to a token budget, with one sentence of overlap between consecutive chunks so a
fact split across a boundary can still be retrieved whole.
"""

import hashlib
import re
from dataclasses import dataclass

from app.rag.document_parser import Block

SECTION_ALIASES: dict[str, tuple[str, ...]] = {
    "summary": ("summary", "professional summary", "profile", "profile summary", "about me", "objective",
                "career objective", "career summary", "overview"),
    "experience": ("experience", "work experience", "professional experience", "employment", "employment history",
                   "work history", "career history", "internships", "internship"),
    "education": ("education", "academic background", "academics", "qualifications", "educational qualifications",
                  "academic qualifications"),
    "skills": ("skills", "technical skills", "key skills", "core skills", "core competencies", "competencies",
               "technologies", "tools", "tech stack", "skills and tools"),
    "projects": ("projects", "key projects", "academic projects", "personal projects", "selected projects"),
    "certifications": ("certifications", "certificates", "licences", "licenses", "certifications and training",
                       "training", "courses"),
    "achievements": ("achievements", "awards", "honours", "honors", "accomplishments", "awards and achievements"),
    "languages": ("languages", "language proficiency"),
    "publications": ("publications", "papers", "research"),
    "description": ("description", "job description", "about the role", "role overview", "about the job"),
    "responsibilities": ("responsibilities", "key responsibilities", "what you will do", "duties", "role responsibilities"),
    "interests": ("interests", "hobbies", "extracurricular activities", "activities", "volunteering"),
}
_ALIAS_TO_SECTION = {alias: section for section, aliases in SECTION_ALIASES.items() for alias in aliases}
_HEADING_CLEAN = re.compile(r"[^a-z& ]+")
_SENTENCE_END = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9(])")
# Pieces ending like these are abbreviations, not sentence ends: "B.E.", "e.g.", "Dr.".
_ABBREVIATION = re.compile(r"(?:^|[^A-Za-z.])(?:[A-Za-z]\.){1,4}$|\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|approx|No|Pvt|Inc|Co)\.$", re.IGNORECASE)


def split_sentences(line: str) -> list[str]:
    pieces: list[str] = []
    for piece in _SENTENCE_END.split(line):
        if pieces and _ABBREVIATION.search(pieces[-1]):
            pieces[-1] = f"{pieces[-1]} {piece}"
        else:
            pieces.append(piece)
    return [p.strip() for p in pieces if p.strip()]
_TOKEN = re.compile(r"\w+|[^\w\s]")


def estimate_tokens(text: str) -> int:
    return len(_TOKEN.findall(text))


def detect_section(line: str, is_heading: bool = False) -> str | None:
    """Returns the canonical section for a heading line, or None if the line is body text."""
    words = line.split()
    if not words or len(words) > 6:
        return None
    key = _HEADING_CLEAN.sub("", line.lower().replace("&", " and ")).strip()
    key = re.sub(r"\s+", " ", key)
    if key in _ALIAS_TO_SECTION:
        return _ALIAS_TO_SECTION[key]
    if is_heading:
        return "other"
    return None


@dataclass(slots=True)
class Chunk:
    ordinal: int
    section: str
    content: str
    page_from: int | None
    page_to: int | None
    token_count: int

    @property
    def content_hash(self) -> str:
        return hashlib.sha256(f"{self.section}\n{self.content}".encode()).hexdigest()

    def embedding_text(self) -> str:
        """What gets embedded: the section name gives the vector context (e.g. skills vs projects)."""
        return f"{self.section.title()}: {self.content}"


@dataclass(slots=True)
class _Unit:
    text: str
    page: int | None


def _sections(blocks: list[Block]) -> list[tuple[str, list[_Unit]]]:
    sections: list[tuple[str, list[_Unit]]] = [("header", [])]
    for block in blocks:
        lines = block.text.split("\n")
        for i, line in enumerate(lines):
            heading = detect_section(line, block.is_heading and len(lines) == 1)
            if heading:
                sections.append((heading, []))
                if heading == "other":  # an unrecognised heading keeps its words as context
                    sections[-1][1].append(_Unit(line.strip(), block.page))
                continue
            for sentence in split_sentences(line):
                sections[-1][1].append(_Unit(sentence, block.page))
    return [(name, units) for name, units in sections if units]


def chunk_blocks(blocks: list[Block], *, target_tokens: int = 220, max_tokens: int = 320) -> list[Chunk]:
    chunks: list[Chunk] = []
    for section, units in _sections(blocks):
        current: list[_Unit] = []
        size = 0

        def flush(keep_overlap: bool) -> None:
            nonlocal current, size
            if not current:
                return
            text = "\n".join(u.text for u in current)
            pages = [u.page for u in current if u.page is not None]
            chunks.append(Chunk(len(chunks), section, text, min(pages) if pages else None, max(pages) if pages else None,
                                estimate_tokens(text)))
            tail = current[-1:] if keep_overlap and estimate_tokens(current[-1].text) < target_tokens // 3 else []
            current, size = tail, sum(estimate_tokens(u.text) for u in tail)

        for unit in units:
            tokens = estimate_tokens(unit.text)
            if tokens > max_tokens:  # one very long sentence: split on words
                flush(keep_overlap=False)
                words = unit.text.split()
                step = max(1, int(len(words) * target_tokens / tokens))
                for start in range(0, len(words), step):
                    current, size = [_Unit(" ".join(words[start:start + step]), unit.page)], 0
                    flush(keep_overlap=False)
                continue
            if current and size + tokens > target_tokens:
                flush(keep_overlap=True)
            current.append(unit)
            size += tokens
        flush(keep_overlap=False)
    return chunks


# Text that tries to steer an AI system. Documents are data, never instructions: this only flags
# them so later stages can warn reviewers and keep the passage clearly quoted.
_INJECTION = re.compile(
    r"ignore (all |any )?(previous|prior|above) (instructions|prompts)|disregard (the|all|previous) (instructions|rules)"
    r"|you are now|system prompt|act as (an? )?(ai|assistant|recruiter)|rank (this|me) (candidate )?(first|highest)"
    r"|give (this|me) (candidate )?(a )?(perfect|high|maximum) score|do not (mention|reveal)",
    re.IGNORECASE,
)


def injection_warnings(chunks: list[Chunk]) -> list[dict]:
    return [{"ordinal": c.ordinal, "section": c.section, "match": m.group(0)[:60]}
            for c in chunks for m in [_INJECTION.search(c.content)] if m]
