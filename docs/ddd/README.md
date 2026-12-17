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

Every file below is **Claude-drafted, awaiting review** (D-006). No step scorecard (D2, D4) has been run, so no
step is closed and no gate (G1–G8) is passed: those are the author's and the panel's calls. "Machine-checked"
means a script re-proves the content on every build; it is not a score.

| Step | Output | D2 / D4 scorecards | Machine-checked by | Status |
|---|---|---|---|---|
| 01 Requirement analysis docket | [requirements-docket.md](step-01/requirements-docket.md) | Not run | — | Drafted; Q-01 open (docket §8–12 not supplied) |
| 02 Stakeholders, personas and roles | [actors-and-roles.md](step-02/actors-and-roles.md) | Not run | — | Drafted |
| 03 Feature discovery | [feature-inventory.md](step-03/feature-inventory.md) | Not run | — | Drafted |
| 04 NFR register | [nfr-register.md](step-04/nfr-register.md) | Not run | — | Drafted |
| 05 Business workflows | [workflows.md](step-05/workflows.md) | Not run | — | Drafted |
| 06 Entity catalogue | [entity-catalogue.md](step-06/entity-catalogue.md) | Not run | generated from the catalogue | Drafted |
| 07 / 10 Data dictionary | [data-dictionary.md](step-07/data-dictionary.md) | Not run | generated from the catalogue | Drafted |
| 08 State machines | [state-machines.md](step-08/state-machines.md) | Not run | transition tables + tests T-010 to T-012 | Drafted |
| 09 Logical ER diagrams | [er-diagrams.md](step-09/er-diagrams.md) | Not run | generated from the catalogue | Drafted |
| 11 Data rules and traceability | [rule-traceability.md](step-11/rule-traceability.md) | Not run | `db/tests/rule_tests.sql` (89 tests) | Drafted |
| 12 Classification and privacy | [classification-register.md](step-12/classification-register.md) | Not run | generated from column tags | Drafted |

### Hackathon deliverables (docket §6)

| Deliverable | Requirement | Where | Status |
|---|---|---|---|
| Physical schema (DDL) | REQ-036 to REQ-067 | `db/schema/` | Drafted; builds clean |
| Rule compliance table | REQ-090 | [compliance-table.md](deliverables/compliance-table.md) | Drafted |
| Domain and audit-column check | REQ-075, REQ-076 | `db/tests/domain_check.sql` → [evidence](evidence/domain-check.md) | Drafted; 0 violations |
| Data generator | REQ-094, REQ-096 | `db/seed/10_generate.sql`; distributions in D-023 | Drafted |
| Seed validation | REQ-104 | `db/tests/validate_seed.sql` → `evidence/seed-validation-scale-*.md` | Drafted |
| Rule and access tests | REQ-110 | `db/tests/rule_tests.sql` → `evidence/rule-tests-*.md` | Drafted |
| Query set, latency, plans, index study | REQ-103, REQ-105, REQ-106 | `db/perf/bench.py` → `evidence/query-*.md`, `evidence/index-study.md` | Drafted |
| Volumetrics and extrapolation | REQ-095 | `db/perf/volumetrics.py` → [evidence](evidence/volumetrics.md); [extrapolation](deliverables/extrapolation.md) | Drafted |
| Concurrency, backup and restore | REQ-099, REQ-111 | `db/perf/ops_checks.py` → `evidence/concurrency-and-recovery.md` | Drafted |
| Retention and erasure | REQ-079, BR-042, BR-043 | `db/schema/92_retention.sql` | Drafted |
| Masking for copies | REQ-081, REQ-108 | `db/schema/93_masking.sql` | Drafted |
| Security design note, threat model, PII per module, sub-roles | REQ-108, REQ-109, REQ-112, REQ-113 | [security-design-note.md](deliverables/security-design-note.md) | Drafted |
| External boundaries and legacy sync | REQ-091 to REQ-093 | [integration-boundaries.md](deliverables/integration-boundaries.md) | Drafted; Q-03 open |

- [Decision log](decision-log.md)

## Note on existing code

Talentra already has working code (Next.js, PostgreSQL, Prisma) built before this lifecycle was adopted.
It is evidence to check against, not the specification (decision D-002).
