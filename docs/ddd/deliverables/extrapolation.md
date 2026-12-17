# Extrapolation to full scale (REQ-095, NFR-01)

> Claude-drafted, awaiting review (D-006). Measured figures come from `docs/ddd/evidence/`
> ([query latency](../evidence/query-latency.md), [plans](../evidence/query-plans.md),
> [index study](../evidence/index-study.md), [volumetrics](../evidence/volumetrics.md)), taken on 2026-12-17
> on one laptop (Intel Core Ultra 5 125H, 16 GB RAM, PostgreSQL 16 in Docker, settings in D-027). Full-scale
> figures are **estimates from a stated model, not measurements**.

## 1 The model

| Volume | Laptop (measured) | Full scale | Factor |
|---|---|---|---|
| Candidate profiles | 1,000,005 | 10,000,000 | ×10 |
| Job requirements | 100,003 | 1,000,000 | ×10 |
| Applications | 5,000,003 | 100,000,000 | ×20 |
| Applications per requirement (mean) | 50 | 100 | ×2 |
| Applications per candidate who applied (mean) | 8.8 | about 18 | ×2 |
| Organisations | 20,000 | 200,000 (assumed to grow with requirements) | ×10 |

**Rule used for each query.** A query's time grows with the number of rows it must touch *after* its index
narrows the search, not with the table size. An index lookup that returns a fixed number of rows grows only
with B-tree depth (one more level between 10 M and 100 M rows: about +0.1 ms when cached). A query that must
read every matching row before it can sort or count grows linearly with the number of matches. The plans in
the evidence show which case each query is.

**Storage.** Heap and index size grow with rows. Measured 13.8 GB → about **205 GB** at full scale
([volumetrics](../evidence/volumetrics.md)). That needs a server, not a laptop, and is why D-019 plans hash
partitioning of `job_application` (16 partitions on `job_requirement_id`) at full scale.

## 2 Per query

Measured p95 is from the run in [query latency](../evidence/query-latency.md) (30 runs per query, laptop quiet).
An earlier run the same day, while other work loaded the host CPU, was up to 4 times slower on the short
queries (Q05 p95 55 ms, Q12 1.4 s): on a shared laptop, p95 is sensitive to background load, and the
estimates below inherit that uncertainty.

| Query | Measured p50 / p95 | What grows | Factor | Estimated p95 at full scale | Target |
|---|---|---|---|---|---|
| Q01 Job search | 5.3 / 18.5 ms | Requirements in the category and city, filtered by keyword (two indexes combined, then sort by date) | ×10 | about 185 ms | 300 ms: met |
| Q02 Recruiter candidate search | 29.4 / 54.9 ms | Profiles read in ranking order until 50 pass the skill join and the policy (D-029) | ~×1 to ×2 | about 55–110 ms | 500 ms: met |
| Q03 Pipeline count | 1.2 / 22.6 ms | Applications of one requirement (index-only count) | ×2 | about 45 ms | 100 ms: met |
| Q04 My applications | 8.6 / 14.6 ms | One candidate's applications | ×2 | about 30 ms | — |
| Q05 Status change | 6.6 / 12.8 ms | Index depth only | ~×1 | about 13–15 ms | 50 ms: met |
| Q06 Download charge | 7.4 / 64.1 ms | Index depth only (wallet row lock) | ~×1 | about 65 ms | — |
| Q07 Start session | 13.0 / 29.6 ms | Index depth only (user row lock) | ~×1 | about 30 ms | — |
| Q08 Labels | 1.6 / 2.1 ms | Nothing (lookups are fixed) | ×1 | about 2 ms | — |
| Q09 Sign-in lookup | 1.4 / 3.1 ms | Index depth only | ~×1 | about 3 ms | — |
| Q10 Consultant workbench | 156.7 / 212.5 ms | Submissions per accepted request | ×2 | about 425 ms | — |
| Q11 Unread notifications | 0.5 / 0.8 ms | One user's unread rows (partial index) | ×2 | about 2 ms | — |
| Q12 Organisation dashboard | 22.9 / 108.5 ms | One organisation's facts in 90 days | ×2 | about 220 ms | — |

## 3 The query that degrades first, and why

**As first designed: Q02, the recruiter candidate search.** Its plan read every profile in the city through
`idx_candidate_profile_current_city_id` and evaluated the `candidate_profile` row-level security policy (blocks,
visibility, the recruiter's organisations) on each one before it could sort by completeness; `LIMIT 50` could
not stop the scan early because the order was not the index order. A large city holds about 114,000 profiles at
laptop scale and about 1.1 million at full scale, so the work grows ×10: measured p95 337 ms, estimated 3.4 s,
against a 500 ms target. Before two other fixes it was far worse: about 3 minutes per run with JIT compilation
(73 functions compiled per run), and 4.3 s while the query called `lookup_id()`, which is not leakproof and so
forced the policy to run on every profile in the city (D-027).

**Fix, built and measured (D-029):** `idx_candidate_profile_city_ranking (current_city_id, completion_score DESC
NULLS LAST, id)` for open, undeleted profiles. The scan reads profiles in ranking order and stops once 50 pass,
so the policy runs on tens of rows, and the work no longer grows with the size of the city. Index study:
337 ms without it, 11.4 ms with it ([index study](../evidence/index-study.md)); in the query set, p95 55 ms.

**With the fix: Q01, the job search, is now the first to approach its target.** It is the only targeted query
whose work grows with a full ×10: the requirements in one category and city. Estimated p95 about 185 ms against
300 ms. At full scale the full-text index carries more of the load: at laptop scale the category-and-city index
alone narrows a search to about 1,400 rows, so dropping the full-text index changes little (2.9 → 3.3 ms), but at
×10 the keyword filter does real work. If it nears the target: keep only published requirements in the search
index (partial GIN), or page by `published_at` with a keyset instead of sorting the whole match set.

**Largest absolute time: Q10, the consultant workbench** (about 425 ms estimated), which has no target. It counts
submissions per request; a counter on `consultant_request` kept by trigger would make it constant.

## 4 What the model does not cover

- **Indexes without a measured gain.** `idx_job_requirement_search_document` (M03, explained above) and
  `idx_organisation_member_user_account_id` (M05: 5.0 → 4.2 ms, organisations are small at laptop scale). Both
  are kept for full scale; neither is the module's justified index in REQ-106 terms.
- **Concurrency at full scale.** Concurrency was measured at laptop scale only
  ([concurrency report](../evidence/concurrency-and-recovery.md)); locks are per user or per wallet, so they do not
  grow with volume.
- **Cache size.** At 204 GB the working set no longer fits in memory on a 16 GB laptop. The estimates assume a
  server where the hot indexes stay cached. On the laptop itself, cold reads dominate, as the 24.5 s first run of
  a warm-1.7 s query showed (D-027).
- **Skew.** The busiest requirement has 36,515 applications at laptop scale. Q03 stays fast because it counts
  from the index, but a pipeline *list* for that requirement would need paging.
- **Maintenance.** VACUUM and index builds grow linearly; monthly partitions (D-019) keep them per month for the
  history, audit and delivery tables.
