"""Build docs/ddd/site/index.html: one page with the hackathon design documents and measured evidence.

The docket itself (step-01) is left out: it is confidential to participants (D-005).
Run: python -E -P docs/ddd/site/build_site.py
"""
import json
import re
from pathlib import Path

DDD = Path(__file__).resolve().parent.parent
OUT = Path(__file__).resolve().parent / "index.html"

DOCS = [  # key, group, title, file
    ("tracker", "Overview", "Gate tracker", "README.md"),
    ("extrapolation", "Deliverables", "Extrapolation", "deliverables/extrapolation.md"),
    ("compliance", "Deliverables", "Compliance table", "deliverables/compliance-table.md"),
    ("security", "Deliverables", "Security design note", "deliverables/security-design-note.md"),
    ("integration", "Deliverables", "Integration boundaries", "deliverables/integration-boundaries.md"),
    ("decisions", "Deliverables", "Decision log", "decision-log.md"),
    ("latency", "Evidence", "Query latency", "evidence/query-latency.md"),
    ("indexes", "Evidence", "Index study", "evidence/index-study.md"),
    ("plans", "Evidence", "Query plans", "evidence/query-plans.md"),
    ("concurrency", "Evidence", "Concurrency and recovery", "evidence/concurrency-and-recovery.md"),
    ("volumetrics", "Evidence", "Volumetrics", "evidence/volumetrics.md"),
    ("seed", "Evidence", "Seed validation", "evidence/seed-validation-scale-1.md"),
    ("domain", "Evidence", "Domain check", "evidence/domain-check.md"),
    ("tests", "Evidence", "Rule and access tests", "evidence/rule-tests-talentra_hackathon.md"),
    ("generator", "Evidence", "Generator log", "evidence/generator-log-scale-1.md"),
]
BY_FILE = {Path(f).name: k for k, _, _, f in DOCS}


def relink(md: str) -> str:
    """Links to documents on this page become #key; links to files not on it become plain text."""
    def sub(m):
        text, target = m.group(1), m.group(2)
        if re.match(r"https?://", target):
            return m.group(0)
        name = Path(target.split("#")[0]).name
        return f"[{text}](#{BY_FILE[name]})" if name in BY_FILE else text
    return re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", sub, md)


def clean(md: str) -> str:
    md = re.sub(r"^- Other containers running.*\n", "", md, flags=re.M)  # names of unrelated local projects
    return relink(md)


docs = [{"k": k, "g": g, "t": t, "md": clean((DDD / f).read_text(encoding="utf-8"))} for k, g, t, f in DOCS]
data = json.dumps(docs, ensure_ascii=False).replace("</", "<\\/")
html = (Path(__file__).resolve().parent / "template.html").read_text(encoding="utf-8").replace("/*DOCS*/[]", data)
OUT.write_text(html, encoding="utf-8")
print(f"wrote {OUT} ({OUT.stat().st_size:,} bytes, {len(docs)} documents)")
