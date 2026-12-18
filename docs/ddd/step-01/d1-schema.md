# Step 01 · Requirements analysis docket · schema (D1)

> **Claude-drafted, awaiting the author's review** (D-006). This is the frozen structure of the docket: every
> parameter with its definition, type and reason. It consolidates the Discover proposal in
> [claude-run-2-structure.md](discover/claude-run-2-structure.md), the author's Q1 decision (keep `req_type`)
> and the two changes the docket already uses (abbreviated type codes with `DEL`; module `X`).
> If the author changes any row, bump the version and record why in the decision log.

**Version:** 1.1-draft · **Levels:** 3 (section → parameter → allowed values) · **Size:** 8 sections, 44 parameters,
9 with fixed allowed values.

**Types used**
- `id`: text matching the stated pattern, unique within the docket.
- `text`: one plain sentence unless stated.
- `ref`: a pointer to the brief, `§n` for a section or `Bnn` for a backlog item, optionally with the sentence.
- `id-ref`: one or more IDs defined elsewhere in this docket or a later step.
- `code`: exactly one value from the allowed list.
- `number`: a decimal value, or `UNKNOWN` with the reason.

## S1 · Document control

| Parameter | Definition | Type | Allowed values | Reason |
|---|---|---|---|---|
| `docket_version` | Version of this docket. | text, semantic version `major.minor[-draft]` | — | Later steps (31–33) revise the docket; every artifact must say which version it used. |
| `source_document` | Title, issuer and coverage of each brief used. | text | — | Traceability starts here: every `source_ref` points into these documents. |
| `author` | Who produced this version. | text, name or role | — | The scorer must not be the author (gate rule). |
| `reviewer` | Who checked it, not the author. | text, name or `UNKNOWN` | — | Proves the independent review happened. |

## S2 · Goals

| Parameter | Definition | Type | Allowed values | Reason |
|---|---|---|---|---|
| `goal_id` | Identifier of a business goal. | id, `G-00` | — | Requirements link to goals, so each can be judged by the goal it serves. |
| `goal_statement` | The outcome the brief wants, in one sentence. | text | — | A requirement that serves no goal is a candidate to cut. |
| `source_ref` | Where the brief states the goal. | ref | — | Shows the goal is the client's, not invented. |

## S3 · Scope

| Parameter | Definition | Type | Allowed values | Reason |
|---|---|---|---|---|
| `scope_id` | Identifier of a scope line. | id, `IS-00` in scope or `OOS-00` out | — | Scope disputes are settled by pointing at a line. |
| `scope_type` | Whether the item is built, excluded or postponed. | code | `in` · `out` · `deferred` | "Deferred" (planned later) still shapes the schema; "out" does not. |
| `statement` | What is in or out, in one sentence. | text | — | The done-when test needs explicit lines, not implied ones. |
| `source_ref` | Where the brief says so. | ref | — | Stops scope creeping without a source. |
| `consequence` | What the design must still allow for. | text, or `—` when nothing follows | — | An out-of-scope item (for example the UI) can still constrain the database. |

## S4 · Requirements

| Parameter | Definition | Type | Allowed values | Reason |
|---|---|---|---|---|
| `req_id` | Identifier of one requirement. | id, `REQ-000` | — | Every later artifact (rules, tests, decisions) traces back to it. |
| `statement` | One testable requirement. | text, one sentence, one requirement | — | One sentence per requirement keeps each one provable on its own. |
| `req_type` | What kind of requirement it is. | code | `FUN` functional · `DAT` data · `BR` business rule · `PRV` privilege · `INT` integration · `NFR` non-functional · `STD` data standard · `DEL` deliverable | The type decides which later step owns it (author's Q1 answer). |
| `actor` | Who triggers it or is affected. | id-ref, one or more `ACT-00` | — | Gate G1 needs every requirement to name an actor; step 2 defines them. |
| `module` | The module that owns it. | code | `M01`–`M11` (brief §7) · `X` cross-cutting | The brief assigns ownership by module; `X` covers rules every module shares. |
| `priority` | How essential it is. | code | `must` · `should` · `could` · `wont` | Maps the brief's Tier 1 / 2 / 3 so scope can be cut in order. |
| `source_ref` | Where the brief states it. | ref | — | Accuracy and traceability is a critical dimension. |
| `goal_id` | The goal it serves. | id-ref, `G-00` | — | Links each requirement to a business outcome. |
| `ambiguity_note` | What is unclear, and which assumption or decision settles it. | text, or `—` when nothing is unclear | — | Makes hidden interpretation visible to the reviewer. |
| `verification` | How it will be proven. | code | `DBC` database constraint · `QRY` query · `TD` test data · `DOC` document · `PNL` panel | Decides the test type now; feeds the rule tests and step 15 onwards. |

## S5 · Quantified targets

| Parameter | Definition | Type | Allowed values | Reason |
|---|---|---|---|---|
| `target_id` | Identifier of a target. | id, `T-00` | — | NFRs in step 4 cite targets by ID. |
| `vague_phrase` | The brief's words before quantifying. | text, quoted | — | Shows what was turned into a number, so the number can be challenged. |
| `source_ref` | Where the phrase appears. | ref | — | Traceability. |
| `metric` | What is measured. | text | — | A number without a metric cannot be tested. |
| `value` | The target figure. | number | — | Makes the phrase testable. |
| `unit` | Unit of `value`. | text | — | The same number means different things in ms and s. |
| `basis` | Where the number comes from. | code | `given_in_brief` · `derived` · `assumed` | Tells the reviewer how far to trust it; assumed values link to an assumption. |

## S6 · Assumptions

| Parameter | Definition | Type | Allowed values | Reason |
|---|---|---|---|---|
| `assumption_id` | Identifier of an assumption. | id, `A-00` | — | Requirements and decisions cite assumptions by ID. |
| `statement` | What is taken as true without confirmation. | text | — | Makes a decision taken without the client visible. |
| `rationale` | Why it is a reasonable choice. | text | — | Lets the reviewer judge it, not just read it. |
| `risk_if_wrong` | What changes if it turns out false. | text, or `—` when nothing changes | — | Ranks which assumptions to confirm first. |
| `owner_to_confirm` | Who can confirm it. | text, a party | — | Every assumption has someone to ask. |

## S7 · Open questions

| Parameter | Definition | Type | Allowed values | Reason |
|---|---|---|---|---|
| `question_id` | Identifier of a question. | id, `Q-00` | — | The design can mark what waits on an answer. |
| `question` | What must be asked. | text | — | An unknown written as a question can be answered. |
| `raised_by` | The requirement or section it comes from. | id-ref or ref | — | Shows what is blocked by it. |
| `design_impact` | How much the answer could change the design. | code | `high` · `medium` · `low` | Decides what to ask first. |
| `addressed_to` | Who should answer. | text, a party | — | Questions without an addressee are never answered. |
| `status` | Where the question stands. | code | `open` · `answered` · `withdrawn` | Tracks closure. |
| `answer_ref` | Where the answer is recorded. | id-ref, or `—` while open | — | Links the answer to the decision it caused. |

## S8 · Source coverage

| Parameter | Definition | Type | Allowed values | Reason |
|---|---|---|---|---|
| `source_section` | A section of the brief. | ref | — | This table is the step's done-when test. |
| `covered_by` | IDs in this docket that cover it. | id-ref, a list | — | Proves nothing in the brief was skipped. |
| `coverage_status` | How fully it is covered. | code | `complete` · `partial` · `none` · `blocked` | `blocked` separates "not supplied" from "missed". |

## Changes from the Discover proposal

| Change | Reason |
|---|---|
| `req_type` uses short codes and adds `DEL` | The brief's backlog lists deliverables as well as requirements; codes keep the table readable. |
| `module` adds `X` | Standards and audit rules apply to every module. |
| `ambiguity_note`, `consequence`, `answer_ref` and `risk_if_wrong` allow `—` as an explicit "nothing here" | The docket already uses `—` this way. **Author's call:** accepting this changes how completeness is counted (91.6 % → 100 %), so decide it on its merits and record it, not to raise the score. |
