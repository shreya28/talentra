# Step 4 · NFR register

> **Claude-drafted, awaiting review** (D-006).
> The docket's Section 10 (performance method, RTO) is missing (Q-01). Targets marked *assumed* are
> starting values to replace when it arrives. Targets marked *given* come from the docket.

**Done when:** every NFR has a number and a test method.

## Volumes the targets are derived from

| Table group | Laptop scale (measured) | Full scale (extrapolated) | Basis |
|---|---|---|---|
| Candidate profiles | 1,000,000 | 10,000,000 | given (§6) |
| Job requirements | 100,000 | 1,000,000 | given (§6) |
| Job applications | 5,000,000 | 100,000,000 | given (§6) |
| Applications per profile | 5 | 10 | derived from the two rows above |
| Notification deliveries per month | 6,000,000 | 60,000,000 | derived (T-05): profiles × 30 % monthly active × 20 |
| Audit events per month | 2,000,000 | 20,000,000 | derived: about 2 sensitive actions per active user per day at 30 % monthly active, 10 % daily active |
| Sessions active at peak | 30,000 | 300,000 | derived: 3 % of profiles concurrently, plus staff |

## Register

| ID | Category | Metric | Target | How it is measured | Basis | Traces to |
|---|---|---|---|---|---|---|
| NFR-01 | Scale | Rows held without schema change | 10 M profiles, 1 M requirements, 100 M applications | Extrapolation model from laptop measurements | given | REQ-094, REQ-095 |
| NFR-02 | Performance | Job search (keyword + city + category, first 20 rows), p95 | ≤ 300 ms at laptop scale | 30 runs after 3 warm-up runs; p50/p95/p99 reported (B70) | assumed (A-18) | REQ-105 |
| NFR-03 | Performance | Candidate search by skill and city for a recruiter, with block and RLS filters, p95 | ≤ 500 ms at laptop scale | As NFR-02 | assumed | REQ-031, REQ-033 |
| NFR-04 | Performance | Single application status change (transaction incl. history and audit), p95 | ≤ 50 ms | pgbench custom script, 16 clients | assumed | REQ-040 |
| NFR-05 | Performance | Pipeline count by status for one requirement, p95 | ≤ 100 ms | As NFR-02 | assumed | REQ-040 |
| NFR-06 | Throughput | Notification delivery inserts | ≥ 2,000 rows/s sustained | Batch insert test into the partitioned table | derived from T-05 peak (5 × average) | REQ-100 |
| NFR-07 | Concurrency | Device limit under concurrent logins | 0 sessions over the limit in 1,000 parallel attempts on one user | Concurrent test harness (B45) | given (rule) | REQ-085, REQ-099 |
| NFR-08 | Concurrency | Wallet balance under concurrent debits | Never negative; ledger sum = balance after 1,000 parallel debits | Concurrent test | given (rule) | REQ-087 |
| NFR-09 | Integrity | Overlapping gig assignments or subscription periods accepted | 0 | Negative tests against exclusion constraints | given | REQ-009, REQ-088 |
| NFR-10 | Availability | Recovery time objective, laptop-scale restore | ≤ 60 min | Timed `pg_dump` / `pg_restore` (B80) | assumed (A-17) | REQ-111 |
| NFR-11 | Availability | Recovery point objective | ≤ 15 min | Design statement: WAL archiving every 15 min in production | assumed | REQ-111 |
| NFR-12 | Security | Personal and sensitive columns without a protection rule | 0 | Data classification register check | given (RG6) | REQ-081 |
| NFR-13 | Security | Cross-role read or write succeeding in access tests | 0 | Access test suite per role (B79) | given | REQ-110 |
| NFR-14 | Security | Passwords stored | Argon2id hashes only; 0 reversible | Schema review + test | given (B78) | REQ-109 |
| NFR-15 | Privacy | Erasure request completed | ≤ 30 days; personal columns nulled or anonymised, history kept without identity | Scheduled job test on sample data | DPDP Act 2023; period assumed | REQ-079 |
| NFR-16 | Privacy | Inactive candidate data retained | ≤ 3 years after last activity | Retention job test | assumed (A-15) | REQ-079 |
| NFR-17 | Audit | Sensitive actions without an audit row | 0 | Test each action in A-14 | given | REQ-035 |
| NFR-18 | Audit | Audit rows updated or deleted by an application role | 0 (refused) | Negative test | given (RG4) | REQ-078 |
| NFR-19 | Multilingual | UI keys without a default-language string | 0 | Query on translation table | given (RG7) | REQ-082 |
| NFR-20 | Multilingual | Names in non-Latin scripts stored and searched correctly | 100 % of Tamil, Hindi and Latin test names round-trip | Seed contains multilingual names (B60); query test | given | REQ-082, REQ-096 |
| NFR-21 | Storage | Laptop-scale database size | ≤ 60 GB including indexes | `pg_database_size` after seeding | derived from the 512 GB laptop minimum | REQ-094 |
| NFR-22 | Analytics | Mart freshness | ≤ 24 h behind source | Refresh log check | assumed | REQ-101 |
| NFR-23 | Accessibility | UI text length budget held in data | Translation values ≤ 500 characters | Check constraint | assumed; UI itself out of scope | REQ-082 |

## Regulations that apply

| Regulation | Why | Where it shows up |
|---|---|---|
| Digital Personal Data Protection Act, 2023 (India) | Candidates' and workers' personal data | Consent records, purpose, retention, erasure, breach-ready audit (NFR-12, 15, 16, 17) |
| Information Technology Act, 2000 and its reasonable-security-practices rules | Sensitive personal data such as passwords and financial references | Hashing and tokenisation (NFR-14) |
| GST rules on invoices | Invoices for subscriptions and recharges | Invoice and tax columns (M09); exact rules to confirm |
| Payment Card Industry rules (via the gateway) | Card data | Never stored (REQ-092) |

Every NFR has a numeric target and a test method.
