# Discover input · Claude run 1 (uncontrolled, v0.1)

> **This is not the step 1 output.** Claude chose its sections and columns, and wrote its content,
> before any person had defined a schema. Under *Control the Output* that makes it a Discover input:
> one LLM's view of what a requirements docket *could* contain. The team still has to decide what it
> *will* contain (D1), how it is judged (D2), and only then generate the docket (D3) and score it (D4).
>
> Measured: 7 Level 1 sections, 28 Level 2 parameters (table columns), 36 rows of content
> (10 of them requirements), 0 chosen by a person.

# Step 1 · Requirement analysis docket

**Purpose.** Turn the raw brief into a structured, unambiguous problem statement.
**Done when.** Every sentence of the brief maps to a requirement ID or an explicit out-of-scope line.
**Source.** Northbridge *Talentra: Database Design Hackathon* docket, Sections 1–7 (cited as §n).

> Status: **in progress.** Worked examples are filled in for §1 and the gig rules in §2.
> The rest is marked *To do* for the team.

## 1. Goals

| ID | Goal | Source |
|---|---|---|
| G-01 | One operational and analytical database for job search and demand management, serving 9 actor types. | §1 Purpose |
| G-02 | Replace inconsistent legacy formats with a single, consistent model and a single view of the hiring pipeline. | §1 Problem statement |
| G-03 | Prove the design meets its non-functional requirements at 10 million candidate profiles. | §1 Purpose |
| G-04 | Improve candidate retention. *(How the database contributes is an open question: Q-04.)* | §1 Problem statement |

## 2. Scope

**In scope** (§1): logical and physical data model; seed data generation; performance validation;
security design; analytics layer; licence and device management; payments and subscriptions;
multilingual UI data; panel defence.

**Out of scope** (§1), each kept as an explicit line so nothing is silently dropped:

| ID | Out of scope | Source | Consequence for the design |
|---|---|---|---|
| OOS-01 | Building the user interface | §1 | Deliverables are schema, data, queries and documents. Existing UI code is not assessed. |
| OOS-02 | Live integrations with external services | §1 | Integrations are modelled as boundaries (§6), not called. |
| OOS-03 | Loading 10 million profiles on a laptop | §1, §6 | Measure at 1 million, then extrapolate. |
| OOS-04 | ETL and data migration | §1 | Issued later; the design must still leave room for legacy sync (§6). |
| OOS-05 | Sub-roles inside an employer organisation | §3 | Must be noted with an extension plan. |

## 3. Requirements

Columns: **ID**, **statement** (one testable sentence), **source**, **priority** (Must / Should / Could),
**ambiguity note** (what is unclear or needs a number).

### 3.1 Gig marketplace rules (§2) · worked example

| ID | Requirement | Source | Priority | Ambiguity note |
|---|---|---|---|---|
| REQ-001 | A gig request has a start and end window, and the end is not earlier than the start. | §2 Gig | Must | Is the window a date or a timestamp? Time zone of the requester? |
| REQ-002 | A gig request has a defined price, either fixed or rate-based, with a currency. | §2 Gig, §5 RG3 | Must | Rate per what unit (hour, day)? Can a rate have a cap? |
| REQ-003 | Gig workers apply to gig requests; the requester accepts or rejects. Workers cannot be invited to bid. | §2 Gig | Must | Can a worker withdraw? Can the requester reopen after rejecting? |
| REQ-004 | A gig worker has a profile separate from the candidate profile, with availability, services offered and charge rates. | §2 Gig | Must | Can one person be both candidate and gig worker? (Q-02) |
| REQ-005 | A requester can keep favourite and blacklisted gig workers. | §2 Gig | Must | Can a worker be both? Does blacklisting hide their applications? |
| REQ-006 | After acceptance, the platform stores the external fulfilment handoff reference and reconciles its status. It does not run fulfilment. | §2 Gig, §6 | Must | Which statuses come back? How often is reconciliation run? |
| REQ-007 | Estimated, total and projected earnings come from the external fulfilment system and are stored as reconciled references, not calculated. | §2 Gig, §6 | Must | Refresh frequency; what if the source is late? |
| REQ-008 | A requester can rate a completed gig. | §2 Gig | Must | Rating scale? One rating per gig? Can it be changed? |
| REQ-009 | A gig worker cannot hold two gig assignments whose windows overlap. | §7 B35 | Must | Overlap at the boundary (one ends 17:00, next starts 17:00)? |
| REQ-010 | The design states whether gigs share the core job and application model or sit in a separate subsystem, with trade-offs for reporting, integrity and future change. | §2 Gig | Must | This is a decision (log it as D-), not only a requirement. |

### 3.2 Actors and privilege rules (§3) · **your exercise**

*To do.* Turn each rule in §3 into one requirement. Hint: there are at least six, and the sentence
"Describe where and how" applies to all of them.

| ID | Requirement | Source | Priority | Ambiguity note |
|---|---|---|---|---|
| REQ-011 | | §3 | | |

### 3.3 Business context and core workflows (§2) · *To do*
### 3.4 Data domains, tiers 1–3 and competitor benchmark (§4) · *To do*
### 3.5 Data standards, rule groups 1–10 (§5) · *To do*
### 3.6 Integration boundaries and sizing (§6) · *To do*
### 3.7 Delivery plan and modules (§7) · *To do*

## 4. Vague words turned into numbers

| Vague phrase | Source | Proposed number | Basis |
|---|---|---|---|
| "at a scale of 10 million candidate profiles" | §1 | 10,000,000 profiles; 1,000,000 job requirements; 100,000,000 applications | §6 full-scale target (already numeric) |
| "low" candidate retention | §1 | *To do* | No baseline given: open question Q-04 |
| "high-volume write path for deliveries" | §7 B57 | *To do* | Derive from users × alerts per day (step 4) |

## 5. Assumptions

| ID | Assumption | Why it is reasonable | Risk if wrong |
|---|---|---|---|
| A-01 | The team size is fixed for the whole hackathon and modules are assigned as in §7. | §7 assigns Member A/B/C. | Re-plan module ownership. |

## 6. Open questions, ranked by design impact

| ID | Question | Raised by | Design impact | Who answers |
|---|---|---|---|---|
| Q-01 | Sections 8–12 are referenced (KPIs §8, performance method and RTO §10, laptop limits §12) but missing from the docket copy we have. Where are they? | §4, §7 B49 B70 B80 | **High**: KPIs drive the analytics schema; NFR targets drive indexing and partitioning. | Northbridge / organisers |
| Q-02 | Can one person be both a candidate and a gig worker under one login? | REQ-004 | High: identity model and reporting. | *To do* |
| Q-03 | Are applications to the same job by the same candidate allowed more than once (for example after withdrawal)? | §2 workflows | Medium: unique constraint shape. | *To do* |
| Q-04 | How is "candidate retention" defined and measured today? | §1 | Medium: KPI and activity-log design. | Northbridge |

## 7. Coverage check (done-when test)

Every docket section must map to requirement IDs or out-of-scope lines.

| Docket section | Mapped to | Complete? |
|---|---|---|
| §1 Overview | G-01–G-04, OOS-01–04 | Yes |
| §2 Gig rules | REQ-001–010 | Yes |
| §2 Job categories, core workflows | — | No |
| §3 Actors and privileges | OOS-05 | No |
| §4 Data elements | — | No |
| §5 Data standards | — | No |
| §6 Integrations, sizing | OOS-02, OOS-03 | No |
| §7 Delivery plan | REQ-009 | No |
| §8–§12 | Q-01 | Blocked |
