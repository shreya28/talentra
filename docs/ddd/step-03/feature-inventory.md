# Step 3 · Feature discovery and competitor coverage

> **Claude-drafted, awaiting review** (D-006).
> **Competitor columns are based on general public knowledge of each product, not on a dated review
> of their sites.** Before the panel, check each ✓/✗ against the live public pages and record the date
> checked (open item F-Q1). Nothing here comes from any private or paid source.

**Done when:** every feature traces to a requirement or is flagged as a new insight.

## Feature inventory

Classes: **M** must-have · **S** should-have · **D** differentiator.

| ID | Feature | Class | Traces to | Naukri | Monster | LinkedIn | Talentra design |
|---|---|---|---|---|---|---|---|
| FEAT-01 | Candidate profile: personal, contact, education, experience, skills, languages | M | REQ-013, REQ-037 | ✓ | ✓ | ✓ | ✓ |
| FEAT-02 | Multiple resume versions and templates | S | REQ-014, REQ-055 | partial | partial | ✗ | ✓ versioned, with template and language |
| FEAT-03 | Self-assessment scores on the profile | S | REQ-015, REQ-057 | partial | ✗ | partial (skill badges) | ✓ |
| FEAT-04 | Job search with filters and saved search alerts | M | REQ-016, REQ-026 | ✓ | ✓ | ✓ | ✓ |
| FEAT-05 | Apply with screening questionnaire | M | REQ-017, REQ-020 | ✓ | ✓ | ✓ | ✓ |
| FEAT-06 | Application status tracking through the full pipeline | M | REQ-040 | partial | partial | partial | ✓ applied → joined, with history |
| FEAT-07 | Employer verification (tax and registration identifiers) | M | REQ-018, REQ-038 | ✓ | partial | partial | ✓ verification status and tokenised identifiers |
| FEAT-08 | Recruiter mapping to companies, effective-dated | M | REQ-031, REQ-098 | partial | partial | ✓ | ✓ with date ranges |
| FEAT-09 | Bulk outreach to sourced candidates | M | REQ-021 | ✓ | ✓ | ✓ | ✓ batches and recipients |
| FEAT-10 | Consultant marketplace: freelance recruiters request to source, employer accepts | D | REQ-022, REQ-032 | ✗ | ✗ | ✗ | ✓ |
| FEAT-11 | Candidate blocks employers, recruiters and consultants | M | REQ-033 | partial (company block) | ✗ | partial (member block) | ✓ person and organisation, enforced in the database |
| FEAT-12 | Credit wallet for postings, downloads and outreach | M | REQ-024, REQ-025 | ✓ (credits) | ✓ | partial (InMail credits) | ✓ append-only ledger |
| FEAT-13 | Profile download history with the credit used | D | REQ-054 | ✗ | ✗ | ✗ | ✓ visible to the candidate too |
| FEAT-14 | "Who viewed my profile" | S | REQ-062 | ✓ | ✗ | ✓ | ✓ append-only, respects blocks |
| FEAT-15 | Gig marketplace with windows, pricing, favourites, blacklists, ratings | D | REQ-001–REQ-010 | ✗ | ✗ | ✗ | ✓ |
| FEAT-16 | Licences with seat and per-user device limits | M | REQ-047, REQ-084 | partial | partial | partial | ✓ enforced at login in the database |
| FEAT-17 | Subscriptions with non-overlapping periods and entitlements | M | REQ-049, REQ-088 | ✓ | ✓ | ✓ | ✓ exclusion constraint |
| FEAT-18 | Campus and fresher hiring through placement officers | D | REQ-011, ACT-09 | partial | ✗ | ✗ | ✓ |
| FEAT-19 | Multilingual UI and content language | S | REQ-082 | partial | partial | ✓ | ✓ per-key translations with fallback |
| FEAT-20 | Notifications with delivery status and preferences | M | REQ-026, REQ-052 | ✓ | ✓ | ✓ | ✓ |
| FEAT-21 | Community posts and reactions | S | REQ-056 | ✗ | ✗ | ✓ | ✓ (basic) |
| FEAT-22 | Support tickets and FAQs | S | REQ-027, REQ-058 | ✓ | ✓ | ✓ | ✓ |
| FEAT-23 | Referral tracking | S | REQ-059 | ✗ | ✗ | partial | ✓ |
| FEAT-24 | Profile completion score | S | REQ-061 | ✓ | partial | ✓ | ✓ with rule version |
| FEAT-25 | Consent records and erasure on request (DPDP) | M | REQ-036, REQ-079 | partial | partial | partial | ✓ per purpose, with retention per entity |
| FEAT-26 | Executive analytics: funnel, time-to-hire, credit usage | D | IS-05, REQ-101 | ✗ (not public) | ✗ | partial (recruiter analytics) | ✓ star schema |

## Gaps competitors leave, and why they matter (go deeper)

1. **Download and view accountability (FEAT-13, FEAT-14).** Mainstream boards charge for downloads but
   do not show candidates who took their data. Under the DPDP Act a candidate can ask what was done
   with their data; storing actor, subject, time and credit answers that directly.
2. **Blocking enforced in the database (FEAT-11).** A UI-only block leaks through exports, search APIs
   and recruiter tools. Row-level security makes it hold everywhere.
3. **Consultant marketplace with employer consent (FEAT-10).** Freelance recruiters today work
   off-platform; an accepted request gives the employer control and an audit trail.
4. **Gig work alongside staffing (FEAT-15).** Gig is the docket's primary revenue category, and none of
   the three is built for it.

## Coverage summary

| | Naukri | Monster | LinkedIn | Talentra |
|---|---|---|---|---|
| ✓ full | 11 | 8 | 12 | 26 |
| partial | 9 | 8 | 9 | 0 |
| ✗ | 6 | 10 | 5 | 0 |

Every feature traces to a requirement; FEAT-26 traces to scope line IS-05 and REQ-101.

**Open item F-Q1:** verify the competitor columns against public pages, with the date checked.
