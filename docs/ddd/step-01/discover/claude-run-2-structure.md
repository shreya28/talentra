# Discover · Claude run 2 · candidate schema tree (structure only)

**Deliverable:** requirements analysis docket (lifecycle step 1).
**Context given:** a database-design hackathon brief for a job search and demand management platform.
**Rule followed:** structure only. No requirements, no content. Every item has a one-line definition
and a reason, so you can question it.
**Status:** a proposal from one LLM. Compare it with runs from two other LLMs before you decide (Define).

## Recommended depth

Three levels, with a fourth only for allowed values that need a code, label and sort order.
Reason: two levels would put 44 parameters under 8 parents (too flat to review); a fifth
level would split atomic fields.

## Level 1 · sections (8)

| # | Section | Definition | Reason to include |
|---|---|---|---|
| S1 | Document control | Version, date, authors, source documents and their versions. | Every later artifact traces back to *which* docket version. |
| S2 | Goals | The business outcomes the brief wants. | Requirements are judged by whether they serve a goal. |
| S3 | Scope | What is in and out, each line sourced. | The done-when test needs explicit out-of-scope lines. |
| S4 | Requirements | One testable statement per row. | The core of the step. |
| S5 | Quantified targets | Vague words turned into numbers. | The playbook's "go deeper" for step 1; feeds step 4 (NFRs). |
| S6 | Assumptions | Things taken as true without confirmation. | Makes hidden decisions visible and reviewable. |
| S7 | Open questions | Unknowns ranked by design impact. | Tells you what to ask the client first. |
| S8 | Source coverage | Brief section → IDs that cover it. | This *is* the done-when test, so it should be in the document. |

## Level 2 · parameters, Level 3 · allowed values

**S1 Document control**
- `docket_version`: semantic version. Reason: steps 31–33 update the docket.
- `source_document`: title and version of each brief used. Reason: traceability.
- `author`, `reviewer`: names. Reason: work never grades itself (gate rule).

**S2 Goals**
- `goal_id`: pattern `G-00`. Reason: requirements link to goals.
- `goal_statement`: one sentence.
- `source_ref`: brief section and sentence.

**S3 Scope**
- `scope_id`: pattern `IS-00` / `OOS-00`.
- `scope_type`: L3 values `in` · `out` · `deferred`. Reason: "deferred" (for example ETL, issued later) is not the same as "out".
- `statement`, `source_ref`.
- `consequence`: what the design must still allow for. Reason: an out-of-scope item can still constrain the schema.

**S4 Requirements**
- `req_id`: pattern `REQ-000`, unique.
- `statement`: one testable sentence.
- `req_type`: L3 values `functional` · `data` · `business_rule` · `privilege` · `integration` · `nfr` · `standard`. Reason: the brief mixes all of these; type decides which later step owns it.
- `actor`: who triggers or is affected. Reason: G1 requires every requirement to name an actor (step 2 completes this).
- `module`: L3 values = the 11 modules in the brief §7. Reason: the brief assigns ownership by module.
- `priority`: L3 values `must` · `should` · `could` · `wont`. Reason: the brief's Tier 1 / 2 / 3 maps onto this.
- `source_ref`: section and sentence.
- `goal_id`: the goal it serves.
- `ambiguity_note`: what is unclear.
- `verification`: L3 values `db_constraint` · `query` · `test_data` · `document` · `panel`. Reason: how it will be proven; feeds step 15 onwards.

**S5 Quantified targets**
- `target_id`, `vague_phrase`, `source_ref`, `metric`, `value`, `unit`, `basis` (L3: `given_in_brief` · `derived` · `assumed`).

**S6 Assumptions**
- `assumption_id`, `statement`, `rationale`, `risk_if_wrong`, `owner_to_confirm`.

**S7 Open questions**
- `question_id`, `question`, `raised_by` (requirement or section), `design_impact` (L3: `high` · `medium` · `low`), `addressed_to`, `status` (L3: `open` · `answered` · `withdrawn`), `answer_ref`.

**S8 Source coverage**
- `source_section`, `covered_by` (list of IDs), `coverage_status` (L3: `complete` · `partial` · `none` · `blocked`).

## Measured size of this proposal

| Level | Count |
|---|---|
| L1 sections | 8 |
| L2 parameters | 44 |
| L3 parameters with allowed values | 9 |

## Questions to challenge before you Define

1. Is `req_type` worth having in step 1, or does it duplicate steps 4 (NFRs) and 11 (rules)?
2. Should `module` be fixed now, when the brief says the team decides which workflows are central?
3. Is `verification` premature at step 1, or does it help step 15?
4. Is S1 a section, or metadata that belongs outside the document?
5. What did the uncontrolled run 1 have that this tree lacks? (Hint: it had no Document control,
   and no `req_type` or `verification`. Which of those differences matter?)
