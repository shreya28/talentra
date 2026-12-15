# Talentra: Data-Driven Development workbook

Artifacts for the Talentra hackathon, produced with the three Talencia Global playbooks:

| Playbook | Answers | Used for |
|---|---|---|
| Data-Driven Development Lifecycle | *What* we do | The 46 steps, 8 phases and gates G1–G8 |
| Control the Output (v2) | *How* we do each step | Discover → Define → Generate → Analyse → Validate → Refine, scored |
| DDD Agentic Roadmap | *Who* does the work | Quad model (D1–D4) per step; Level 1: evaluator agents only |

- **Brief:** Northbridge Workforce Systems, *Talentra: Database Design Hackathon* docket
  (confidential, participants only; kept outside the repository and never sent to outside LLMs).
- **Rule:** people define every schema and scorecard and own every gate. LLMs propose structure,
  fill a frozen schema, and never judge work they helped write.

## ID scheme

| Prefix | Meaning | Created at step |
|---|---|---|
| `G-` | Goal | 1 |
| `REQ-` | Requirement | 1 |
| `Q-` | Open question | 1 |
| `ACT-` | Actor / persona | 2 |
| `FEAT-` | Feature | 3 |
| `NFR-` | Non-functional requirement | 4 |
| `WF-` | Workflow | 5 |
| `ENT-` | Entity | 6 |
| `BR-` | Data or business rule | 11, 18 |
| `TC-` | Test case | 15 onwards |
| `KPI-` | Key performance indicator | 29 |
| `D-` | Decision (decision log) | every step |

## Gate tracker

| Step | D1 schema | D2 schema scorecard | D3 output | D4 output scorecard | Step status |
|---|---|---|---|---|---|
| [01 Requirement analysis docket](step-01/README.md) | Discover | Not started | Not started | Not started | Open |
| 02 Stakeholders, personas and roles | — | — | — | — | Not started |

- [Decision log](decision-log.md)

## Note on existing code

Talentra already has working code (Next.js, PostgreSQL, Prisma) built before this lifecycle was adopted.
It is evidence to check against, not the specification (decision D-002).
