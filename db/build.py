"""Build the hackathon database from scratch inside the local talentra-db container.

    python db/build.py                 # schema + reference data + golden dataset
    python db/build.py --scale 0.01    # ... plus generated data at 1 % of laptop scale (10,000 profiles)
    python db/build.py --scale 1       # ... laptop scale: 1,000,000 profiles, 100,000 jobs, 5,000,000 applications
    python db/build.py --test          # ... then run db/tests/rule_tests.sql and regenerate docs/ddd from the catalogue

It drops and recreates ONLY the database named by --database (default talentra_hackathon). The
application's own databases in the same container are not touched. No credentials are needed:
psql runs inside the container as its local superuser.
"""
import argparse
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CONTAINER = "talentra-db"
DB_USER = "talentra"
REMOTE = "/tmp/talentra_db"


def run(cmd: list[str], **kw) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, check=True, text=True, encoding="utf-8", **kw)


def psql(database: str, *args: str, capture: bool = False) -> str:
    cmd = ["docker", "exec", "-e", "PGOPTIONS=--client-min-messages=warning", CONTAINER,
           "psql", "-X", "-q", "-U", DB_USER, "-d", database, "-v", "ON_ERROR_STOP=1", *args]
    res = run(cmd, capture_output=capture)
    return res.stdout if capture else ""


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--database", default="talentra_hackathon")
    ap.add_argument("--scale", type=float, default=0.0, help="fraction of laptop scale to generate (0 = none)")
    ap.add_argument("--test", action="store_true", help="run the rule tests and regenerate the model documents")
    ap.add_argument("--seed", type=float, default=0.42, help="random seed for the generator, -1 to 1")
    args = ap.parse_args()
    if args.database in ("talentra", "talentra_test", "postgres"):
        sys.exit("refusing to rebuild an application database")

    run([sys.executable, str(ROOT / "tools" / "build_lookups.py")])
    run(["docker", "exec", CONTAINER, "rm", "-rf", REMOTE])
    run(["docker", "cp", str(ROOT), f"{CONTAINER}:{REMOTE}"])

    t0 = time.time()
    psql("postgres", "-c", f'DROP DATABASE IF EXISTS "{args.database}" WITH (FORCE)')
    psql("postgres", "-c", f'CREATE DATABASE "{args.database}" ENCODING \'UTF8\' TEMPLATE template0')
    for f in sorted((ROOT / "schema").glob("*.sql")):
        print(f"schema  {f.name}")
        psql(args.database, "-f", f"{REMOTE}/schema/{f.name}")
    print("seed    00-02 (one transaction)")
    psql(args.database, "-1", "-f", f"{REMOTE}/seed/00_seed_helpers.sql", "-f", f"{REMOTE}/seed/01_lookup_data.sql",
         "-f", f"{REMOTE}/seed/02_reference_data.sql")
    for f in sorted((ROOT / "seed").glob("0[3-9]_*.sql")):
        print(f"seed    {f.name}")
        psql(args.database, "-1", "-f", f"{REMOTE}/seed/{f.name}")
    if args.scale > 0:
        print(f"generate scale={args.scale} seed={args.seed}")
        psql(args.database, "-v", f"scale={args.scale}", "-v", f"rseed={args.seed}", "-f", f"{REMOTE}/seed/10_generate.sql")
    psql(args.database, "-c", "VACUUM (ANALYZE)")
    print(f"built {args.database} in {time.time() - t0:.0f} s")
    if args.test:
        out = psql(args.database, "-f", f"{REMOTE}/tests/rule_tests.sql", capture=True)
        failed = [line for line in out.splitlines() if "| FAIL" in line]
        print("\n".join(failed) if failed else "all rule tests passed")
        print(out.strip().splitlines()[-1].strip())
        run([sys.executable, str(ROOT / "tools" / "build_docs.py"), "--database", args.database])
        if failed:
            sys.exit(1)


if __name__ == "__main__":
    main()
