"""Query set, latency baseline and index study for the hackathon database (REQ-103, REQ-105, REQ-106).

    python db/perf/bench.py                  # all three parts, results in docs/ddd/evidence/
    python db/perf/bench.py --only queries   # or: plans, indexes

Method (NFR-02): for each query, 3 warm-up runs then 30 measured runs, each run with a different
parameter drawn from the seeded data (fixed seed, so reruns use the same parameters). Times are psql
\\timing wall times inside the database container: parse + plan + execute + result transfer over the
local socket, no network. p50/p95/p99 are nearest-rank percentiles over the 30 runs.
Index study: the same 30 runs with the module's index dropped inside a transaction that is rolled
back (so nothing is lost and no rebuild is needed), then with the index present.
Read-only queries run as the owner unless marked as_app (then as talentra_app with a user context,
so row-level security is part of the measured cost). Writes run inside a transaction that is rolled back.
"""
from __future__ import annotations

import argparse
import math
import platform
import random
import re
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EVIDENCE = ROOT.parent / "docs" / "ddd" / "evidence"
CONTAINER, DB_USER = "talentra-db", "talentra"
WARMUP, RUNS = 3, 30


def psql(db: str, sql: str, *flags: str) -> str:
    cmd = ["docker", "exec", "-i", "-e", "PGOPTIONS=--client-min-messages=warning", CONTAINER, "psql", "-X", "-q",
           "-U", DB_USER, "-d", db, "-v", "ON_ERROR_STOP=1", *flags]
    res = subprocess.run(cmd, input=sql, text=True, encoding="utf-8", capture_output=True)
    if res.returncode:
        raise RuntimeError(res.stderr[-3000:])
    return res.stdout


def rows(db: str, sql: str) -> list[list[str]]:
    return [line.split("|") for line in psql(db, sql, "-At").splitlines() if line]


_LOOKUP = re.compile(r"lookup_id\('(\w+)', '(\w+)'\)")
_LOOKUP_CACHE: dict[tuple[str, str], str] = {}


def resolve_lookups(db: str, sql: str) -> str:
    """Replace lookup_id('table', 'code') in a measured statement by the id, as the application does: it reads
    lookup ids once and caches them. A constant also lets the planner apply a leakproof `=` before the
    row-level security policy, which lookup_id() (plpgsql, not leakproof) prevents."""
    def sub(m: re.Match) -> str:
        key = (m.group(1), m.group(2))
        if key not in _LOOKUP_CACHE:
            _LOOKUP_CACHE[key] = rows(db, f"SELECT lookup_id('{key[0]}', '{key[1]}')")[0][0]
        return _LOOKUP_CACHE[key]
    return _LOOKUP.sub(sub, sql)


@dataclass
class Query:
    qid: str
    module: str
    kind: str              # functional / transactional / lookup / performance
    title: str
    target_ms: float | None
    sql: str               # str.format template filled from one parameter dict per run
    params: str            # SQL returning parameter rows: column names become template keys
    as_app: bool = False   # run as talentra_app with app.user_id = {user_id}
    write: bool = False    # wrap in BEGIN ... ROLLBACK
    index: str | None = None   # index for the before/after study (REQ-106)
    notes: str = ""
    times: list[float] = field(default_factory=list)


QUERIES = [
    Query("Q01", "M03", "performance", "Job search: keyword + city + category, newest 20 published", 300,
          """SELECT r.id, r.title, r.published_at FROM job_requirement r
WHERE r.published_at IS NOT NULL AND r.deleted_at IS NULL AND r.job_requirement_status_id = lookup_id('job_requirement_status', 'published')
  AND r.job_category_id = {category_id} AND r.city_id = {city_id} AND r.search_document @@ websearch_to_tsquery('simple', '{keyword}')
ORDER BY r.published_at DESC LIMIT 20;""",
          """SELECT r.job_category_id AS category_id, r.city_id, split_part(lower(r.title), ' ', 1) AS keyword
FROM job_requirement r WHERE r.city_id IS NOT NULL AND r.published_at IS NOT NULL ORDER BY random() LIMIT 40""",
          index="idx_job_requirement_search_document", notes="NFR-02 target 300 ms (A-18)."),
    Query("Q02", "M02", "performance", "Recruiter candidate search by skill and city (RLS + block filter), top 50", 500,
          """SELECT p.id, p.full_name, p.completion_score FROM candidate_profile p
JOIN candidate_skill s ON s.candidate_profile_id = p.id AND s.skill_id = {skill_id}
WHERE p.current_city_id = {city_id} AND p.deleted_at IS NULL AND p.is_open_to_work
  AND p.profile_visibility_id = lookup_id('profile_visibility', 'visible_to_all_employers')
  AND NOT EXISTS (SELECT 1 FROM user_block b WHERE b.blocker_user_account_id = p.user_account_id
                  AND b.blocked_organisation_id = {org_id} AND upper_inf(b.valid_during))
ORDER BY p.completion_score DESC NULLS LAST, p.id LIMIT 50;""",
          """SELECT s.skill_id, p.current_city_id AS city_id, m.organisation_id AS org_id, m.user_account_id AS user_id
FROM (SELECT * FROM candidate_skill ORDER BY random() LIMIT 40) s JOIN candidate_profile p ON p.id = s.candidate_profile_id
CROSS JOIN LATERAL (SELECT organisation_id, user_account_id FROM organisation_member om
  WHERE om.org_member_role_id = lookup_id('org_member_role', 'recruiter') AND upper_inf(om.valid_during)   AND s.skill_id > 0 ORDER BY random() LIMIT 1) m
WHERE p.current_city_id IS NOT NULL""",
          as_app=True, index="idx_candidate_profile_city_ranking", notes="NFR-03 target 500 ms (assumed)."),
    Query("Q03", "M03", "functional", "Pipeline count by status for one requirement", 100,
          """SELECT application_status_id, count(*) FROM job_application WHERE job_requirement_id = {req_id} GROUP BY 1;""",
          """SELECT job_requirement_id AS req_id FROM job_application TABLESAMPLE SYSTEM (1) REPEATABLE (42) ORDER BY random() LIMIT 40""",
          index="idx_job_application_job_requirement_id_status", notes="NFR-05 target 100 ms (assumed). Sampled per application, so busy requirements appear in proportion."),
    Query("Q04", "M03", "functional", "Candidate's own applications with title and status (as the candidate)", None,
          """SELECT a.id, r.title, ui_text(s.label_key_id, 'en') AS status, a.created_at FROM job_application a
JOIN job_requirement r ON r.id = a.job_requirement_id JOIN application_status s ON s.id = a.application_status_id
WHERE a.candidate_profile_id = {profile_id} ORDER BY a.created_at DESC LIMIT 20;""",
          """SELECT a.candidate_profile_id AS profile_id, p.user_account_id AS user_id FROM job_application a TABLESAMPLE SYSTEM (1) REPEATABLE (42)
JOIN candidate_profile p ON p.id = a.candidate_profile_id ORDER BY random() LIMIT 40""",
          as_app=True, index="idx_job_application_candidate_profile_id"),
    Query("Q05", "M03", "transactional", "Move one application to the next stage (trigger writes history and checks the transition)", 50,
          """UPDATE job_application SET application_status_id = lookup_id('application_status', 'shortlisted'), status_changed_at = now()
WHERE id = {app_id};""",
          """SELECT id AS app_id FROM job_application TABLESAMPLE SYSTEM (1) REPEATABLE (42)
WHERE application_status_id = lookup_id('application_status', 'applied') ORDER BY random() LIMIT 40""",
          write=True, notes="NFR-04 target 50 ms (assumed); single session here, the 16-client run is in the concurrency report."),
    Query("Q06", "M09", "transactional", "Charge a profile download (wallet lock, 30-day free check, ledger, audit)", None,
          """SELECT record_profile_download({profile_id}, {user_id}, {org_id});""",
          """SELECT p.id AS profile_id, m.user_account_id AS user_id, m.organisation_id AS org_id
FROM (SELECT * FROM candidate_profile ORDER BY random() LIMIT 40) p
CROSS JOIN LATERAL (SELECT om.user_account_id, om.organisation_id FROM organisation_member om JOIN wallet w ON w.customer_account_id = om.organisation_id
  WHERE w.balance_credits > 10 AND upper_inf(om.valid_during) AND om.org_member_role_id = lookup_id('org_member_role', 'recruiter')
  AND p.id > 0 ORDER BY random() LIMIT 1) m""",
          write=True, index="idx_profile_download_organisation_id"),
    Query("Q07", "M07", "transactional", "Start a session under the device limit (locks the user, counts live sessions)", None,
          """SELECT start_session({user_id}, {device_id}, NULL, md5(random()::text) || md5(random()::text));""",
          """SELECT d.user_account_id AS user_id, d.id AS device_id FROM user_device d
WHERE d.user_account_id > 10000 AND NOT EXISTS (SELECT 1 FROM licence_seat s WHERE s.user_account_id = d.user_account_id)
ORDER BY random() LIMIT 40""",
          write=True, index="idx_user_session_active"),
    Query("Q08", "M01", "lookup", "Status labels in Tamil with English fallback", None,
          """SELECT code, ui_text(label_key_id, '{lang}') FROM application_status ORDER BY sort_order;""",
          """SELECT code AS lang FROM language CROSS JOIN generate_series(1, 5) ORDER BY random() LIMIT 40"""),
    Query("Q09", "M04", "lookup", "Sign-in lookup: credential by login identifier with account status", None,
          """SELECT c.user_account_id, c.password_hash, u.account_status_id, c.locked_until FROM credential c
JOIN user_account u ON u.id = c.user_account_id WHERE c.login_identifier = '{ident}';""",
          """SELECT login_identifier AS ident FROM credential TABLESAMPLE SYSTEM (1) REPEATABLE (42) ORDER BY random() LIMIT 40"""),
    Query("Q10", "M08", "functional", "Consultant's workbench: requirements they were accepted on, with submission counts", None,
          """SELECT r.id, r.title, count(a.id) AS submitted FROM consultant_request q JOIN job_requirement r ON r.id = q.job_requirement_id
LEFT JOIN job_application a ON a.consultant_request_id = q.id
WHERE q.consultant_user_account_id = {user_id} AND q.consultant_request_status_id = lookup_id('consultant_request_status', 'accepted')
GROUP BY r.id, r.title ORDER BY r.id DESC LIMIT 50;""",
          """SELECT DISTINCT consultant_user_account_id AS user_id FROM consultant_request ORDER BY 1 LIMIT 40""",
          index="idx_job_application_consultant_request_id"),
    Query("Q11", "M10", "performance", "Unread notifications for a user: count and newest 20", None,
          """SELECT n.id, n.created_at, n.payload, count(*) OVER () AS unread FROM notification n
WHERE n.user_account_id = {user_id} AND n.read_at IS NULL ORDER BY n.created_at DESC LIMIT 20;""",
          """SELECT user_account_id AS user_id FROM notification TABLESAMPLE SYSTEM (1) REPEATABLE (42) ORDER BY random() LIMIT 40""",
          index="idx_notification_unread"),
    Query("Q12", "M11", "performance", "Organisation dashboard: applications by status for the last 90 days (fact table)", None,
          """SELECT f.current_status_code, count(*) FROM an_fact_application f JOIN an_dim_date d ON d.id = f.applied_date_id
WHERE f.an_dim_organisation_id IN (SELECT id FROM an_dim_organisation WHERE organisation_id = {org_id})
  AND d.calendar_date >= current_date - 90 GROUP BY 1;""",
          """SELECT r.organisation_id AS org_id FROM job_requirement r TABLESAMPLE SYSTEM (5) REPEATABLE (42) ORDER BY random() LIMIT 40""",
          index="idx_an_fact_application_an_dim_organisation_id"),
]

# Extra index study rows for modules whose index is not exercised by Q01-Q12 (one per module, REQ-106).
EXTRA_INDEX_STUDY = [
    Query("X05", "M05", "lookup", "Organisations a user currently belongs to (drives every RLS check)", None,
          """SELECT organisation_id FROM organisation_member WHERE user_account_id = {user_id} AND valid_during @> now();""",
          """SELECT user_account_id AS user_id FROM organisation_member ORDER BY random() LIMIT 40""",
          index="idx_organisation_member_user_account_id"),
    Query("X06", "M06", "performance", "Open gigs for a skill in a city, by start time", None,
          """SELECT id, title, work_window FROM gig_request WHERE published_at IS NOT NULL AND skill_id = {skill_id} AND city_id = {city_id}
ORDER BY lower(work_window) LIMIT 20;""",
          """SELECT skill_id, city_id FROM gig_request ORDER BY random() LIMIT 40""",
          index="idx_gig_request_open"),
    Query("X04", "M04", "performance", "Erasure job: accounts inactive for three years (A-15)", None,
          """SELECT id FROM user_account WHERE last_active_at < now() - interval '{days} days' AND deleted_at IS NULL
AND NOT is_service_account AND anonymised_at IS NULL LIMIT 1000;""",
          """SELECT 1095 + g AS days FROM generate_series(0, 39) g""",
          index="idx_user_account_last_active_at"),
]


def percentile(values: list[float], p: float) -> float:
    s = sorted(values)
    return s[max(0, math.ceil(p / 100 * len(s)) - 1)]


def run_script(db: str, q: Query, params: list[dict], drop_index: bool = False) -> list[float]:
    """One psql session: optional DROP INDEX inside a transaction, 3 warm-ups, 30 timed runs.
    A line `@@RUN` precedes each measured statement; its time is the next `Time:` line."""
    lines = ["BEGIN;", f"DROP INDEX {q.index};"] if drop_index else []
    if q.as_app:
        lines.append("SET ROLE talentra_app;")
    else:   # the owner still needs an acting user: audit columns default to app_user_id() (BR-001); 1 = system user
        lines.append("SELECT set_config('app.user_id', '1', false) \\g /dev/null")
    lines.append("\\timing on")
    for i, p in enumerate((params * 2)[: WARMUP + RUNS]):
        if q.as_app:
            lines.append(f"SELECT set_config('app.user_id', '{p['user_id']}', false) \\g /dev/null")
        if q.write:
            lines.append("SAVEPOINT s;" if drop_index else "BEGIN;")
        if i >= WARMUP:
            lines.append("\\echo @@RUN")
        lines.append(resolve_lookups(db, q.sql).format(**p).strip() + " \\g /dev/null")
        if q.write:
            lines.append("ROLLBACK TO SAVEPOINT s;" if drop_index else "ROLLBACK;")
    if drop_index:
        lines.append("ROLLBACK;")
    out = psql(db, "\n".join(lines) + "\n").splitlines()
    times, waiting = [], False
    for line in out:
        if line.strip() == "@@RUN":
            waiting = True
        elif waiting and line.startswith("Time: "):
            times.append(float(line.split()[1]))
            waiting = False
    if len(times) != RUNS:
        raise RuntimeError(f"{q.qid}: expected {RUNS} timings, got {len(times)}")
    return times


def load_params(db: str, q: Query) -> list[dict]:
    out = psql(db, f"SELECT setseed(0.42) \\g /dev/null\nCOPY ({q.params}) TO STDOUT WITH (FORMAT csv, HEADER true);\n")
    lines = [line for line in out.splitlines() if line.strip()]
    header = lines[0].split(",")
    vals = [dict(zip(header, line.split(","))) for line in lines[1:]]
    if not vals:
        raise RuntimeError(f"{q.qid}: no parameters found")
    return vals


def hardware(db: str) -> str:
    cpu = subprocess.run(["powershell", "-NoProfile", "-Command", "(Get-CimInstance Win32_Processor).Name"],
                         capture_output=True, text=True).stdout.strip()
    ram = subprocess.run(["powershell", "-NoProfile", "-Command",
                          "[math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory/1GB)"],
                         capture_output=True, text=True).stdout.strip()
    vm = subprocess.run(["docker", "info", "--format", "{{.NCPU}} CPUs, {{.MemTotal}} bytes"], capture_output=True, text=True).stdout.strip()
    settings = rows(db, "SELECT name || '=' || setting || coalesce(unit, '') FROM pg_settings WHERE name IN "
                        "('shared_buffers','work_mem','effective_cache_size','max_parallel_workers_per_gather','random_page_cost','jit')")
    ver = rows(db, "SELECT version()")[0][0]
    size = rows(db, "SELECT pg_size_pretty(pg_database_size(current_database()))")[0][0]
    counts = rows(db, "SELECT (SELECT count(*) FROM candidate_profile), (SELECT count(*) FROM job_requirement), (SELECT count(*) FROM job_application)")[0]
    others = subprocess.run(["docker", "ps", "--format", "{{.Names}}"], capture_output=True, text=True).stdout.split()
    return "\n".join([
        f"- Host: {platform.system()} {platform.release()}, {cpu}, {ram} GB RAM",
        f"- Docker VM: {vm.replace(' bytes', '')} bytes of memory; PostgreSQL in container `{CONTAINER}`",
        f"- Engine: {ver}",
        f"- Settings (tuned from container defaults, D-027): {', '.join(r[0] for r in settings)}",
        f"- Dataset: {int(counts[0]):,} candidate profiles, {int(counts[1]):,} job requirements, {int(counts[2]):,} applications; database {size}",
        f"- Other containers running during the measurement (shared CPU and disk): {', '.join(o for o in others if o != CONTAINER) or 'none'}",
        f"- Measured {time.strftime('%Y-%m-%d %H:%M')}, {WARMUP} warm-up + {RUNS} measured runs per query",
    ])


def write(name: str, text: str) -> None:
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / name).write_text(text, encoding="utf-8")
    print(f"wrote docs/ddd/evidence/{name}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--database", default="talentra_hackathon")
    ap.add_argument("--only", choices=["queries", "plans", "indexes"])
    args = ap.parse_args()
    db = args.database
    random.seed(42)
    params = {q.qid: load_params(db, q) for q in QUERIES + EXTRA_INDEX_STUDY}
    hw = hardware(db)

    if args.only in (None, "queries", "plans"):
        for q in QUERIES:
            q.times = run_script(db, q, params[q.qid])
            print(f"{q.qid} p50 {percentile(q.times, 50):.1f} ms  p95 {percentile(q.times, 95):.1f} ms")
        lines = ["# Query set and latency baseline (REQ-103, REQ-105)", "",
                 "Generated by `db/perf/bench.py`. Do not edit by hand; rerun the script.", "", "## Environment", "", hw, "",
                 "## Results", "",
                 "| Query | Module | Kind | What it does | Runs | p50 ms | p95 ms | p99 ms | Target p95 | Met |",
                 "|---|---|---|---|---|---|---|---|---|---|"]
        for q in QUERIES:
            p95 = percentile(q.times, 95)
            met = "—" if q.target_ms is None else ("yes" if p95 <= q.target_ms else "**no**")
            lines.append(f"| {q.qid} | {q.module} | {q.kind} | {q.title} | {len(q.times)} | {percentile(q.times, 50):.1f} | "
                         f"{p95:.1f} | {percentile(q.times, 99):.1f} | {'' if q.target_ms is None else q.target_ms:g} | {met} |"
                         if q.target_ms is not None else
                         f"| {q.qid} | {q.module} | {q.kind} | {q.title} | {len(q.times)} | {percentile(q.times, 50):.1f} | "
                         f"{p95:.1f} | {percentile(q.times, 99):.1f} | — | — |")
        lines += ["", "## Query text", ""]
        for q in QUERIES:
            lines += [f"### {q.qid} {q.title}", "", (q.notes + " ") if q.notes else "",
                      f"Runs as: {'talentra_app with app.user_id set (RLS applies)' if q.as_app else 'owner'}"
                      f"{'; inside a transaction that is rolled back' if q.write else ''}.", "",
                      "```sql", q.sql.strip(), "```", "", "Parameters drawn from:", "", "```sql", q.params.strip(), "```", ""]
        write("query-latency.md", "\n".join(lines))

        # Plans for the ten slowest by p95 (REQ-103).
        top = sorted(QUERIES, key=lambda q: percentile(q.times, 95), reverse=True)[:10]
        plan_lines = ["# Execution plans: top ten queries by p95 (REQ-103)", "",
                      "Generated by `db/perf/bench.py` with `EXPLAIN (ANALYZE, BUFFERS)` on the first parameter set.", ""]
        for q in top:
            p = params[q.qid][0]
            pre = (f"SET ROLE talentra_app; SELECT set_config('app.user_id', '{p['user_id']}', false) \\g /dev/null\n" if q.as_app
                   else "SELECT set_config('app.user_id', '1', false) \\g /dev/null\n")
            body = f"BEGIN;\n{pre}EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON) {resolve_lookups(db, q.sql).format(**p).rstrip(';')};\nROLLBACK;\n"
            plan = psql(db, body)
            plan_lines += [f"## {q.qid} {q.title} (p95 {percentile(q.times, 95):.1f} ms)", "", "```text", plan.strip(), "```", ""]
        write("query-plans.md", "\n".join(plan_lines))

    if args.only in (None, "indexes"):
        lines = ["# Index study: one index per module, before and after (REQ-106)", "",
                 "Generated by `db/perf/bench.py`. *Before* = the index dropped inside a transaction that is rolled back;",
                 "*after* = the index in place. Same 30 parameter sets both times.", "", "## Environment", "", hw, "",
                 "| Module | Index | Query | Before p50 ms | Before p95 ms | After p50 ms | After p95 ms | Speed-up at p95 |",
                 "|---|---|---|---|---|---|---|---|"]
        studies = [q for q in QUERIES + EXTRA_INDEX_STUDY if q.index]
        for q in sorted(studies, key=lambda x: x.module):
            before = run_script(db, q, params[q.qid], drop_index=True)
            after = run_script(db, q, params[q.qid])
            b95, a95 = percentile(before, 95), percentile(after, 95)
            print(f"{q.module} {q.index}: {b95:.1f} -> {a95:.1f} ms")
            lines.append(f"| {q.module} | `{q.index}` | {q.qid} {q.title} | {percentile(before, 50):.1f} | {b95:.1f} | "
                         f"{percentile(after, 50):.1f} | {a95:.1f} | {b95 / a95 if a95 else float('inf'):.1f}× |")
        lines += ["", "Module M01 (localisation and master data) has only small lookup tables (tens to hundreds of rows);",
                  "its indexes are the unique keys on codes and translation keys, which a sequential scan matches at this size.",
                  "No secondary index is justified there, and the study records that rather than inventing one."]
        write("index-study.md", "\n".join(lines))


if __name__ == "__main__":
    main()
