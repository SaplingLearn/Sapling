"""Run the schema-drift check by hand, from backend/.

    python -m tests.schema_drift                    # inventory + unresolved pins (no database)
    python -m tests.schema_drift --db-url <url>     # also compare with that database's schema
    python -m tests.schema_drift --write-baseline   # re-pin the unresolved sites

``--db-url`` (or ``SCHEMA_DRIFT_DB_URL``) is only read from: four catalog
SELECTs. Point it at a database with every migration applied. The registry
checks and the SQL-function calls need the app's environment and run in the
integration lane only (``tests/integration/test_schema_drift_db.py``).
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path

from .allowlist import ALLOWLIST
from .compare import compare
from .inventory import inventory, unresolved_pins
from .pins import check_pins, load_baseline, write_baseline

BACKEND = Path(__file__).resolve().parents[2]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m tests.schema_drift", description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--db-url", default=os.getenv("SCHEMA_DRIFT_DB_URL"))
    parser.add_argument("--write-baseline", action="store_true")
    args = parser.parse_args(argv)

    started = time.perf_counter()
    sites = inventory(BACKEND)
    elapsed = time.perf_counter() - started
    pins = unresolved_pins(sites)
    resolved = sum(1 for s in sites if not s.unresolved)
    print(f"{len(sites)} call sites in {elapsed:.2f}s: {resolved} fully resolved, "
          f"{len(sites) - resolved} with an unresolved part ({sum(pins.values())} pinned lines)")

    if args.write_baseline:
        write_baseline(pins)
        print(f"wrote {len(pins)} pins")
        return 0

    problems = check_pins(pins, load_baseline())
    if args.db_url:
        import psycopg

        from .catalog import load_catalog

        with psycopg.connect(args.db_url) as conn:
            catalog = load_catalog(conn)
        problems += [f.render() for f in compare(sites, catalog, ALLOWLIST)]
    for line in problems:
        print(line)
    print(f"{len(problems)} problem(s)" + ("" if args.db_url else " (schema not compared: no --db-url)"))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
