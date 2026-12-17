"""Concurrency, throughput and recovery checks (REQ-099, REQ-111; NFR-04, NFR-06, NFR-07, NFR-08, NFR-10).

    python db/perf/ops_checks.py                # all checks, report in docs/ddd/evidence/concurrency-and-recovery.md
    python db/perf/ops_checks.py --skip-backup  # without the (long) backup and restore

Databases used:
  - talentra_check (golden data only, rebuilt by this script with db/build.py): the rule checks under
    concurrency (NFR-07, NFR-08) and committed insert throughput (NFR-06). The rules do not depend on volume,
    and committing test rows there leaves the seeded dataset untouched.
  - talentra_hackathon (laptop scale): status-change latency under 16 clients (NFR-04, rolled back) and the
    timed backup and restore (NFR-10).
pgbench runs inside the database container. Nothing here needs a password.
"""
from __future__ import annotations

import argparse
import math
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EVIDENCE = ROOT.parent / "docs" / "ddd" / "evidence"
CONTAINER, DB_USER = "talentra-db", "talentra"
CHECK_DB, MAIN_DB = "talentra_check", "talentra_hackathon"


def sh(*cmd: str, inp: str | None = None, env: dict | None = None) -> str:
    full = ["docker", "exec", "-i"]
    for k, v in (env or {}).items():
        full += ["-e", f"{k}={v}"]
    res = subprocess.run(full + [CONTAINER, *cmd], input=inp, text=True, encoding="utf-8", capture_output=True)
    if res.returncode:
        raise RuntimeError(f"{' '.join(cmd)}\n{res.stdout[-2000:]}\n{res.stderr[-3000:]}")
    return res.stdout + res.stderr


def sql(db: str, text: str) -> str:
    return sh("psql", "-X", "-q", "-At", "-U", DB_USER, "-d", db, "-v", "ON_ERROR_STOP=1", inp=text,
              env={"PGOPTIONS": "-c app.user_id=1 -c client_min_messages=warning"}).strip()


def pgbench(db: str, script: str, *args: str) -> str:
    sh("sh", "-c", "cat > /tmp/pgb_script.sql", inp=script)
    return sh("pgbench", "-n", "-U", DB_USER, "-f", "/tmp/pgb_script.sql", *args, db,
              env={"PGOPTIONS": "-c app.user_id=1 -c client_min_messages=warning"})


def pct(values: list[float], p: float) -> float:
    s = sorted(values)
    return s[max(0, math.ceil(p / 100 * len(s)) - 1)]


def device_limit() -> list[str]:
    """NFR-07: 1,000 login attempts from 50 parallel clients on one user with 10 devices; limit must hold."""
    uid = sql(CHECK_DB, "SELECT id FROM user_account WHERE email = 'arjun@golden.test'")
    lic = sql(CHECK_DB, f"SELECT licence_id FROM licence_seat WHERE user_account_id = {uid} AND released_at IS NULL")
    limit = sql(CHECK_DB, f"SELECT max_devices_per_user FROM licence WHERE id = {lic}")
    sql(CHECK_DB, f"""
SELECT revoke_session(id, 'logout') FROM user_session WHERE user_account_id = {uid} AND ended_at IS NULL;
INSERT INTO user_device (user_account_id, device_fingerprint_hash, device_platform_id, device_label)
SELECT {uid}, encode(sha256(convert_to('concurrency-device-' || g, 'UTF8')), 'hex'), lookup_id('device_platform', 'android'), 'Concurrency ' || g
FROM generate_series(1, 10) g;""")
    refused_before = int(sql(CHECK_DB, "SELECT count(*) FROM audit_event WHERE audit_action_id = lookup_id('audit_action', 'login_refused_device_limit')"))
    script = f"""\\set d random(1, 10)
SELECT start_session({uid}, (SELECT id FROM user_device WHERE user_account_id = {uid} AND device_label = 'Concurrency ' || :d), {lic},
                     md5(random()::text) || md5(random()::text));
"""
    t0 = time.time()
    out = pgbench(CHECK_DB, script, "-c", "50", "-j", "10", "-t", "20")
    secs = time.time() - t0
    done = re.search(r"number of transactions actually processed: (\d+)", out).group(1)
    live = sql(CHECK_DB, f"SELECT count(*) || '|' || count(DISTINCT user_device_id) FROM user_session WHERE user_account_id = {uid} AND ended_at IS NULL AND expires_at > now()")
    n_live, n_dev = map(int, live.split("|"))
    refused = int(sql(CHECK_DB, "SELECT count(*) FROM audit_event WHERE audit_action_id = lookup_id('audit_action', 'login_refused_device_limit')")) - refused_before
    ok = n_dev <= int(limit)   # the rule limits devices; signing in again on a device already in use is allowed (T-034)
    return ["## NFR-07 Device limit under concurrent logins (REQ-085, REQ-099)", "",
            f"- Setup: golden user `arjun@golden.test`, licence device limit **{limit}**, 10 registered devices, no live session at start.",
            f"- Load: pgbench, 50 parallel clients × 20 attempts = **{done}** `start_session` calls, each on a random device of the 10, in {secs:.1f} s.",
            f"- Result: live sessions **{n_live}** on **{n_dev}** distinct devices (limit {limit}); refusals audited: **{refused}**.",
            f"- Verdict: {'**pass**: the limit held; 0 sessions over the limit' if ok else '**FAIL**: the limit was exceeded'}.",
            "- Why it holds: `start_session` locks the user row (`SELECT ... FOR UPDATE`) before counting live devices,",
            "  so concurrent logins for one user are serialised; logins for different users do not wait on each other.", ""]


def wallet_debits() -> list[str]:
    """NFR-08: 1,000 parallel one-credit debits on one wallet; balance never negative, ledger = balance."""
    wid = sql(CHECK_DB, """SELECT w.id FROM wallet w JOIN customer_account a ON a.id = w.customer_account_id
JOIN organisation o ON o.id = a.organisation_id WHERE o.display_name = 'Northwind Logistics'""")
    before = int(sql(CHECK_DB, f"SELECT balance_credits FROM wallet WHERE id = {wid}"))
    n_before = int(sql(CHECK_DB, f"SELECT count(*) FROM wallet_ledger_entry WHERE wallet_id = {wid}"))
    script = f"""DO $$ BEGIN
  INSERT INTO wallet_ledger_entry (wallet_id, ledger_entry_type_id, credits, balance_after, entitlement_type_id)
  VALUES ({wid}, lookup_id('ledger_entry_type', 'consumption'), -1, 0, lookup_id('entitlement_type', 'profile_download'));
EXCEPTION WHEN check_violation THEN NULL;   -- BR-022 refusal: insufficient credits
END $$;
"""
    t0 = time.time()
    out = pgbench(CHECK_DB, script, "-c", "50", "-j", "10", "-t", "20")
    secs = time.time() - t0
    done = re.search(r"number of transactions actually processed: (\d+)", out).group(1)
    after = int(sql(CHECK_DB, f"SELECT balance_credits FROM wallet WHERE id = {wid}"))
    n_ok = int(sql(CHECK_DB, f"SELECT count(*) FROM wallet_ledger_entry WHERE wallet_id = {wid}")) - n_before
    ledger = int(sql(CHECK_DB, f"SELECT sum(credits) FROM wallet_ledger_entry WHERE wallet_id = {wid}"))
    neg = int(sql(CHECK_DB, f"SELECT count(*) FROM wallet_ledger_entry WHERE wallet_id = {wid} AND balance_after < 0"))
    ok = after >= 0 and ledger == after and n_ok == min(before, int(done)) and neg == 0
    return ["## NFR-08 Wallet balance under concurrent debits (REQ-087)", "",
            f"- Setup: golden wallet of Northwind Logistics, balance **{before}** credits.",
            f"- Load: pgbench, 50 parallel clients × 20 = **{done}** one-credit consumption entries, in {secs:.1f} s.",
            f"- Result: **{n_ok}** debits accepted, **{int(done) - n_ok}** refused (BR-022); balance after **{after}**;"
            f" ledger sum **{ledger}**; running balances below zero: **{neg}**.",
            f"- Verdict: {'**pass**: exactly the available credits were spent, never below zero, ledger equals balance' if ok else '**FAIL**'}.",
            "- Why it holds: the ledger trigger locks the wallet row before reading the balance (`FOR UPDATE`).", ""]


def notification_throughput() -> list[str]:
    """NFR-06: >= 2,000 delivery rows/s into the monthly-partitioned table."""
    sql(CHECK_DB, """INSERT INTO notification (user_account_id, notification_type_id, title_key_id, payload)
SELECT u.id, lookup_id('notification_type', 'application_status_changed'),
       (SELECT id FROM ui_text_key WHERE text_key = 'notification.application_status_changed.title'), '{}'::jsonb
FROM user_account u CROSS JOIN generate_series(1, 100) WHERE u.id > 100;""")
    nid = sql(CHECK_DB, "SELECT min(id) || '|' || max(id) FROM notification")
    lo, hi = nid.split("|")
    batch = sql(CHECK_DB, f"""\\timing on
BEGIN;
INSERT INTO notification_delivery (notification_id, notification_channel_id, delivery_status_id, attempt_count)
SELECT {lo} + (g % ({hi} - {lo} + 1)), lookup_id('notification_channel', 'email'), lookup_id('delivery_status', 'queued'), 0
FROM generate_series(1, 200000) g;
COMMIT;""")
    ms = sum(float(x) for x in re.findall(r"Time: ([0-9.]+) ms", batch))
    script = f"""\\set n random({lo}, {hi})
INSERT INTO notification_delivery (notification_id, notification_channel_id, delivery_status_id, attempt_count)
VALUES (:n, lookup_id('notification_channel', 'in_app'), lookup_id('delivery_status', 'queued'), 0);
"""
    out = pgbench(CHECK_DB, script, "-c", "16", "-j", "8", "-T", "20")
    tps = float(re.search(r"tps = ([0-9.]+)", out).group(1))
    ok = 200000 / (ms / 1000) >= 2000   # NFR-06 method: batch insert into the partitioned table
    ok_single = tps >= 2000
    return ["## NFR-06 Notification delivery write path (REQ-100)", "",
            f"- Batch path (the dispatcher writes a batch per run): 200,000 rows in one committed transaction in {ms / 1000:.1f} s"
            f" = **{200000 / (ms / 1000):,.0f} rows/s**.",
            f"- Single-row path: pgbench, 16 clients for 20 s, one committed row per transaction = **{tps:,.0f} rows/s**.",
            f"- Target ≥ 2,000 rows/s (T-05 peak), measured by the batch path as the NFR register states. "
            f"Verdict: {'**pass**' if ok else '**FAIL**'}.",
            f"- Single-row path against the same figure: {'meets it' if ok_single else '**below it**'}. Each one-row "
            "transaction waits for its own commit flush, so a dispatcher must write in batches; one row per "
            "transaction is not a supported design for this path.", ""]


def status_change_latency() -> list[str]:
    """NFR-04: application status change, 16 clients, p95 <= 50 ms, on the laptop-scale database."""
    sql(MAIN_DB, """DROP SCHEMA IF EXISTS perf CASCADE; CREATE SCHEMA perf;
CREATE TABLE perf.applied AS SELECT row_number() OVER () AS i, id FROM job_application
WHERE application_status_id = lookup_id('application_status', 'applied');
ALTER TABLE perf.applied ADD PRIMARY KEY (i);""")
    n = sql(MAIN_DB, "SELECT count(*) FROM perf.applied")
    script = f"""\\set i random(1, {n})
BEGIN;
UPDATE job_application SET application_status_id = lookup_id('application_status', 'shortlisted'), status_changed_at = now()
WHERE id = (SELECT id FROM perf.applied WHERE i = :i);
ROLLBACK;
"""
    sh("sh", "-c", "rm -f /tmp/pgb_nfr04*")
    out = pgbench(MAIN_DB, script, "-c", "16", "-j", "8", "-T", "30", "-l", "--log-prefix=/tmp/pgb_nfr04")
    tps = float(re.search(r"tps = ([0-9.]+)", out).group(1))
    log = sh("sh", "-c", "cat /tmp/pgb_nfr04*")
    lat = [int(line.split()[2]) / 1000 for line in log.splitlines() if line.strip()]
    sh("sh", "-c", "rm -f /tmp/pgb_nfr04*")
    sql(MAIN_DB, "DROP SCHEMA perf CASCADE;")
    p95 = pct(lat, 95)
    return ["## NFR-04 Application status change under 16 clients (REQ-040)", "",
            f"- Laptop-scale database; each transaction moves one random *applied* application to *shortlisted* (the trigger checks the",
            f"  transition and writes the history row), then rolls back so the dataset is unchanged. The commit flush is therefore not included.",
            f"- pgbench, 16 clients, 30 s: **{len(lat):,}** transactions, {tps:,.0f} per second.",
            f"- Latency per transaction: p50 **{pct(lat, 50):.1f} ms**, p95 **{p95:.1f} ms**, p99 **{pct(lat, 99):.1f} ms** (target p95 ≤ 50 ms).",
            f"- Verdict: {'**pass**' if p95 <= 50 else '**FAIL**'}.", ""]


def backup_restore() -> list[str]:
    """NFR-10 / REQ-111: timed pg_dump and pg_restore of the laptop-scale database against RTO 60 min (A-17)."""
    sh("sh", "-c", "rm -rf /tmp/backup_hackathon")
    sql("postgres", "DROP DATABASE IF EXISTS talentra_restore WITH (FORCE);")
    t0 = time.time()
    sh("pg_dump", "-U", DB_USER, "-Fd", "-j", "8", "-Z", "1", "-f", "/tmp/backup_hackathon", MAIN_DB)
    dump_s = time.time() - t0
    size = sh("du", "-sh", "/tmp/backup_hackathon").split()[0]
    sql("postgres", "CREATE DATABASE talentra_restore ENCODING 'UTF8' TEMPLATE template0;")
    t1 = time.time()
    sh("pg_restore", "-U", DB_USER, "-j", "8", "-d", "talentra_restore", "/tmp/backup_hackathon")
    restore_s = time.time() - t1
    t2 = time.time()
    sql("talentra_restore", "ANALYZE;")
    analyze_s = time.time() - t2
    check = """SELECT string_agg(format('%s=%s', t, n), ', ' ORDER BY t) FROM (
  SELECT 'candidate_profile' t, count(*) n FROM candidate_profile UNION ALL SELECT 'job_requirement', count(*) FROM job_requirement
  UNION ALL SELECT 'job_application', count(*) FROM job_application UNION ALL SELECT 'application_status_history', count(*) FROM application_status_history
  UNION ALL SELECT 'wallet_ledger_entry', count(*) FROM wallet_ledger_entry UNION ALL SELECT 'audit_event', count(*) FROM audit_event) x"""
    src, dst = sql(MAIN_DB, check), sql("talentra_restore", check)
    src_size = sql(MAIN_DB, "SELECT pg_size_pretty(pg_database_size(current_database()))")
    sql("postgres", "DROP DATABASE talentra_restore WITH (FORCE);")
    sh("sh", "-c", "rm -rf /tmp/backup_hackathon")
    total = restore_s + analyze_s
    return ["## NFR-10 Backup and restore against the recovery time objective (REQ-111)", "",
            f"- Source: `{MAIN_DB}`, {src_size}. Tools: `pg_dump -Fd -j 8 -Z 1` (directory format, 8 parallel jobs, light compression)"
            " and `pg_restore -j 8` into a new database, then `ANALYZE`.",
            f"- Backup: **{dump_s / 60:.1f} min**, dump size {size}.",
            f"- Restore: **{restore_s / 60:.1f} min** + ANALYZE {analyze_s / 60:.1f} min = **{total / 60:.1f} min** to a usable database"
            f" (RTO 60 min, A-17). Verdict: {'**pass**' if total <= 3600 else '**FAIL**'}.",
            f"- Row counts identical after restore: {'yes' if src == dst else '**no**'} ({dst}).",
            "- Production plan (NFR-11, RPO 15 min): nightly base backup plus continuous WAL archiving; restore = base backup + WAL replay.",
            "  The logical dump measured here is the worst case: it rebuilds every index during restore.", ""]


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--skip-backup", action="store_true")
    args = ap.parse_args()
    subprocess.run([sys.executable, "-E", "-P", str(ROOT / "build.py"), "--database", CHECK_DB], check=True,
                   capture_output=True, text=True)
    parts = ["# Concurrency, throughput and recovery checks", "",
             f"Generated by `db/perf/ops_checks.py` on {time.strftime('%Y-%m-%d %H:%M')}. Do not edit by hand; rerun the script.",
             "Hardware and settings: see [query-latency.md](query-latency.md#environment).", ""]
    for step in (device_limit, wallet_debits, notification_throughput, status_change_latency):
        print(f"running {step.__name__}")
        parts += step()
    if not args.skip_backup:
        print("running backup_restore")
        parts += backup_restore()
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "concurrency-and-recovery.md").write_text("\n".join(parts), encoding="utf-8")
    print("\n".join(parts))


if __name__ == "__main__":
    main()
