# Step 01 · Requirements analysis docket · output scorecard (D4)

> Scoring sheet for the **author** and then a **peer** who did not write the docket. The **Claude** column is an
> evaluation by the model that drafted the docket, filled in at the author's request on 2026-12-18. It is **not**
> an independent score and cannot accept the step on its own (D-006, the playbook's rule that work never grades
> itself); the author and a peer still score.

**Deviation to record before scoring.** The playbook defines the scorecard in Define and freezes it *before*
the output is generated. Here the docket (D3) was drafted first, so this scorecard is defined afterwards. Decide
whether to log this as a decision and keep the weights below unchanged, so the target does not move to fit the
result.

## Scale and decision rule (Control the Output v2, pages 12–13)

- Score each dimension **0 to 5**. For percentage dimensions: 5 ≥ 98 %, 4 = 90–97 %, 3 = 75–89 %, 2 = 50–74 %,
  1 = 1–49 %, 0 = 0 % or missing. Judgement dimensions are scored on written evidence, never impression.
- **Score = Σ (weight × score ÷ 5)**, out of 100.
- **Accept:** score ≥ 90 and every critical dimension ≥ 4. **Refine:** 75–89, or a critical dimension below 4.
  **Rework:** below 75.
- Author scores first, then the peer independently. A gap of more than one point is discussed with the evidence.

## Core dimensions

| # | Dimension | Critical | Weight | How it is measured | Evidence | Claude | Author | Peer |
|---|---|---|---|---|---|---|---|---|
| 1 | Structure conformance | yes | 15 | Output fields matching the schema ÷ all output fields | Every table uses the 44 parameters of the schema in `discover/claude-run-2-structure.md`. Two documented changes: `req_type` codes are abbreviated and add `DEL` (deliverable); `module` allows `X` (cross-cutting). Decide whether these are schema changes that need a new D1 version. | 4 | | |
| 2 | Completeness | no | 15 | Fields with a value or an explicit UNKNOWN ÷ all fields; every section covered | All 8 sections present; source coverage S8 is complete for §1–§7 and blocked for §8–§12 (Q-01). Measured over 160 rows and 1,383 cells: 0 blank, 1 UNKNOWN (`reviewer`), 116 `—`. The rule asks for a value or an explicit UNKNOWN, so `—` is not counted: 1,267 of 1,383 = 91.6 % → 4. If the author decides `—` means "none", this is 5. | 4 | | |
| 3 | Definition clarity | no | 10 | Parameters with definition, type and reason ÷ all parameters | The schema gives a one-line definition for every section and most parameters, and a reason for many, but several (`statement`, `source_ref`, the S5–S8 fields) have no stated reason or type. Counted: about 9 of the 44 parameters have all three (for example `goal_id`, `req_type`, `verification`); 22 % → 1. Since then, [d1-schema.md](../step-01/d1-schema.md) drafts a definition, type and reason for all 44; once the author accepts it, re-score (44 of 44 → 5). | 1 | | |
| 4 | Accuracy and traceability | yes | 20 | Items traced to the source or marked as assumptions ÷ all items | Every requirement, goal, scope line and target has a `source_ref` to a docket section or backlog item. 16 assumptions (A-01, A-04 to A-18) and 2 decisions are cited where a requirement goes beyond the brief. All 113 requirements have a `source_ref` (0 missing). Scored 4, not 5, because no one other than the drafter has checked that each reference says what its row claims: sample at least 10 rows against the docket. | 4 | | |
| 5 | Consistency across runs | no | 10 | Parameters whose values agree across runs ÷ parameters compared | Only Claude runs exist (run 1 uncontrolled, run 2 structure). The GPT and Gemini runs in the step README are still "to do", so nothing has been compared: 0 (missing). | 0 | | |
| 6 | Structure and depth | no | 10 | Levels justified; no parent with too many children; every leaf atomic | Three levels, a fourth only for coded values; 8 sections, 44 parameters, largest section S4 with 10 parameters. Check whether any requirement statement holds two requirements. | 4 | | |
| 7 | Fitness for the next step | no | 10 | Inputs the next step needs that this output provides ÷ inputs needed | Step 2 (actors) uses the `actor` column; steps 4, 5, 6 and 11 used the requirement types. Steps 2 to 12 were drafted from this docket; check the decision log and step files for any input they had to find elsewhere. | 4 | | |
| 8 | Author understanding | yes | 10 | Sample questions answered correctly by the author ÷ questions asked | Recorded so far: one answer (Q1, keep `req_type`). Asked on 2026-12-18: 3 answered unaided, 2 correct (verification column; T-05 method), 1 half right (gig profile separation); 2 more were taught, not answered. 2 of 3 = 67 % → 2. Re-ask before the author scores. | 2 | | |
| | **Total** | | **100** | | | **62** | | |

The playbook allows one to three dimensions specific to this deliverable, re-weighted so the total stays 100.
A candidate for the docket: **Source coverage** (every brief section mapped to IDs, as in S8). Add it only
before you start scoring.

## Author understanding: sample questions

Answer each in one or two sentences, without looking, then check against the docket. Count correct answers.

1. Why does the docket have a `verification` column, and what does `DBC` mean for a requirement?
2. What is the difference between an assumption and an open question? Give one of each from this docket.
3. Why is §8–§12 "blocked" in source coverage, and which two targets are only assumed because of it?
4. Where does the 60,000,000 deliveries per month figure (T-05) come from?
5. Why is a gig worker profile separate from a candidate profile, and what is still unconfirmed about it?
6. What does `priority` = must / should / could map to in the brief?
7. Why does `scope_type` have a `deferred` value as well as `out`?
8. Name two requirements that became database constraints and how.
9. Why does the docket keep `req_type` at step 1 (your Q1 answer)?
10. Which open question has the highest design impact, and what would change if it were answered?

## Result

| | Claude evaluation | Author |
|---|---|---|
| Weighted score | 62 (Claude) | |
| Any critical dimension below 4? | Yes: author understanding (2) | |
| Decision (accept / refine / rework) | Rework (below 75) | |
| Lowest dimensions and the stage to go back to | Consistency across runs 0 → Analyse (do the GPT and Gemini structure runs); definition clarity 1 → Define (give every schema parameter a type and reason); author understanding 2 → Discover (re-ask the ten questions) | |

Arithmetic: 15×4/5 + 15×4/5 + 10×1/5 + 20×4/5 + 10×0/5 + 10×4/5 + 10×4/5 + 10×2/5 = 12 + 12 + 2 + 16 + 0 + 8 + 8 + 4 = 62.
