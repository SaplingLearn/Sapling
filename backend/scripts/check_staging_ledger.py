"""Does this database's migration ledger match backend/db/migrations/? (#651)

    SUPABASE_DB_URL=... python scripts/check_staging_ledger.py [--wait SECONDS]

`.github/workflows/staging-ledger.yml` runs this after every merge to `main`.
It checks the outcome, not the attempt: the migrate job can be green, red or
absent, and this still fails while a migration file in the repo has no row in
staging's `schema_migrations`.

It compares FILENAMES. A file edited after it was applied, or DDL run by hand
without a ledger row, is not visible here.

Read-only. The migrate job starts on the same push, so pending files are
re-checked until --wait runs out; an orphan or a missing ledger does not fix
itself and fails at once.

Exit codes: 0 match, 1 pending / orphan / no ledger, 2 no SUPABASE_DB_URL. An
unreachable database raises, which is nonzero too.
"""
from __future__ import annotations

import argparse
import os
import pathlib
import sys
import time

import psycopg

# Run as a script, sys.path[0] is scripts/: put backend/ there, like
# migration_drift_report.py.
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

from db.migrate import MIGRATIONS_DIR, discover_migrations  # noqa: E402
from promotion.preflight import (  # noqa: E402
    NO_LEDGER_REMEDIATION,
    ledger_diff,
    ledger_exists,
    recorded_filenames,
)

POLL_SECONDS = 15


def read_ledger(url: str) -> set[str] | None:
    """Every filename the ledger records, or None when there is no ledger."""
    with psycopg.connect(url, connect_timeout=15) as conn:
        conn.read_only = True
        return recorded_filenames(conn) if ledger_exists(conn) else None


def check(url: str, files: list[str], wait: float) -> int:
    deadline = time.monotonic() + wait
    while True:
        recorded = read_ledger(url)
        if recorded is None:
            print("::error::schema_migrations does not exist on this database. "
                  + NO_LEDGER_REMEDIATION.replace("\n", " "))
            return 1
        pending, orphans = ledger_diff(files, recorded)
        print(f"on disk: {len(files)} | recorded: {len(recorded)} | "
              f"pending: {len(pending)} | orphans: {len(orphans)}", flush=True)
        if orphans:
            for name in orphans:
                print(f"::error::recorded on staging but not in the repo: {name}")
        if not pending:
            return 1 if orphans else 0
        if orphans or time.monotonic() >= deadline:
            for name in pending:
                print(f"::error::pending on staging: {name}. Deployed code may already "
                      "need it: see the latest 'Migrate (staging)' run.")
            return 1
        time.sleep(POLL_SECONDS)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--wait", type=float, default=0,
                        help="seconds to keep re-checking while files are pending")
    args = parser.parse_args(argv)
    url = os.environ.get("SUPABASE_DB_URL", "").strip()
    if not url:
        print("::error::SUPABASE_DB_URL is not set, so the staging ledger was not checked. "
              "In CI it comes from STAGING_SUPABASE_DB_URL, a secret of the 'staging' "
              "environment (see migrate-staging.yml).")
        return 2
    return check(url, [p.name for p in discover_migrations(MIGRATIONS_DIR)], args.wait)


if __name__ == "__main__":
    raise SystemExit(main())
