"""
Skill extraction by matching the platform's own skill catalogue (the `skill` table) against text.
Deterministic and explainable: every match records where it was found. No model is involved.
"""

import re
from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database.models import Skill
from app.rag.chunking import Chunk


@dataclass(slots=True)
class SkillPattern:
    id: UUID
    name: str
    pattern: re.Pattern[str]


def _pattern(name: str) -> re.Pattern[str]:
    # Boundaries that work for names like "C++", "C#", ".NET" and "Node.js".
    escaped = re.escape(name.strip()).replace(r"\ ", r"[\s-]+")
    return re.compile(rf"(?<![\w+#.]){escaped}(?![\w+#])", re.IGNORECASE)


async def load_skill_patterns(db: AsyncSession) -> list[SkillPattern]:
    rows = (await db.execute(select(Skill.id, Skill.name).where(Skill.is_active.is_(True)))).all()
    # Longer names first so "Machine Learning" is preferred over a shorter overlapping name.
    return [SkillPattern(i, n, _pattern(n)) for i, n in sorted(rows, key=lambda r: -len(r[1])) if len(n.strip()) >= 1]


def match_skills(chunks: list[Chunk], patterns: list[SkillPattern]) -> list[dict]:
    found: dict[UUID, dict] = {}
    for chunk in chunks:
        for p in patterns:
            hits = len(p.pattern.findall(chunk.content))
            if not hits:
                continue
            entry = found.setdefault(p.id, {"skillId": str(p.id), "name": p.name, "mentions": 0, "sections": []})
            entry["mentions"] += hits
            if chunk.section not in entry["sections"]:
                entry["sections"].append(chunk.section)
    return sorted(found.values(), key=lambda e: (-e["mentions"], e["name"]))
