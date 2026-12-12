#!/usr/bin/env python3
"""Sync one school's course offerings for one term. Rerunnable.

Two steps, so the slow, polite read of the registrar and the database write
are separate and the file between them can be inspected:

    # 1. Read the registrar's public class search into a JSON file (no database).
    python scripts/sync_offerings.py scrape --school boston-university --term spring-2027
        [--out PATH] [--subjects CASCS,CASMA]

    # 2. Plan the writes against the database. DRY RUN unless --apply.
    python scripts/sync_offerings.py import --school boston-university --term spring-2027
        [--in PATH] [--apply] [--create-missing-courses] [--allow-remote]

Run from ``backend/``. The file defaults to
``data/offerings_<school>_<term>.json`` (gitignored); a rerun of ``scrape``
replaces it in one rename.

``import`` writes ``course_offerings`` only (and ``courses`` with
``--create-missing-courses``): one sectionless row per course, which is what
enrolments attach to, plus one row per section. It never deletes, and a second
run with the same file prints "Nothing to do". It refuses a database that is
not on this machine unless ``--allow-remote`` is given, and needs the
``course_offerings`` sync columns (``python -m db.migrate``).

The logic is ``services/offerings_sync``; a new school is an adapter there.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from services.offerings_sync import (  # noqa: E402
    Plan,
    build_plan,
    get_source,
    is_well_formed_code,
    recode_sections,
    term_from_id,
)
from services.offerings_sync.errors import OfferingsSyncError  # noqa: E402

DATA_DIR = BACKEND_DIR / "data"
BATCH = 500
LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
OFFERING_COLUMNS = (
    "id,course_id,term_id,section,instructor_name,meeting_times,location,"
    "component,source,source_ref,synced_at"
)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def default_path(school: str, term_id: str) -> Path:
    """``data/offerings_<school>_<term>.json``: flat, because the repo ignores
    ``backend/data/*.json`` and that pattern does not reach a subdirectory."""
    return DATA_DIR / f"offerings_{school}_{term_id}.json"


def write_json_atomic(path: Path, payload: dict) -> None:
    """Write beside the target, then rename over it: a reader (or a crash)
    sees the old file or the new one, never half of either."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=1, ensure_ascii=False)
            f.write("\n")
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


# -- scrape ---------------------------------------------------------------------


def cmd_scrape(args: argparse.Namespace) -> int:
    term = term_from_id(args.term)
    subjects = [s for s in (args.subjects or "").split(",") if s.strip()] or None
    out = Path(args.out) if args.out else default_path(args.school, term["id"])
    source = get_source(args.school, on_progress=lambda line: print(line, flush=True))
    try:
        source_term = source.resolve_term(term)
        print(f"{args.school} {term['label']} -> source term {source_term}", flush=True)
        sections = list(source.iter_sections(source_term, subjects))
    finally:
        close = getattr(source, "close", None)
        if close:
            close()
    stats = {k: (dict(v) if hasattr(v, "items") else v)
             for k, v in getattr(source, "stats", {}).items()}
    write_json_atomic(out, {
        "school": args.school,
        "term": term["id"],
        "term_label": term["label"],
        "source": source.name,
        "source_term": source_term,
        "scraped_at": _now(),
        "subjects": subjects or "all",
        "count": len(sections),
        "stats": stats,
        "sections": sections,
    })
    print(f"Wrote {len(sections):,} sections -> {out}")
    print(f"  {stats}")
    return 0


# -- import ---------------------------------------------------------------------


def is_local_url(url: str) -> bool:
    return (urlparse(url or "").hostname or "") in LOCAL_HOSTS


def supabase_url() -> str:
    """The URL ``db.connection`` will actually talk to (it reads ``.env``)."""
    from db.connection import SUPABASE_URL

    return SUPABASE_URL


def require_local(url: str, allow_remote: bool) -> None:
    """Stop unless the database is on this machine or the operator said so."""
    if is_local_url(url) or allow_remote:
        return
    host = urlparse(url or "").hostname or "(SUPABASE_URL is not set)"
    raise SystemExit(
        f"Refusing to run against a non-local database ({host}). "
        "Pass --allow-remote if that is really the one you mean."
    )


def load_scrape(path: Path, school: str, term_id: str) -> dict:
    if not path.exists():
        raise SystemExit(f"Missing {path}. Run the `scrape` step first.")
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("school") != school or data.get("term") != term_id:
        raise SystemExit(
            f"{path.name} is {data.get('school')} / {data.get('term')}, "
            f"not {school} / {term_id}."
        )
    return data


def _table(name: str):
    from db.connection import table

    return table(name)


def _all(name: str, columns: str, filters: dict) -> list[dict]:
    from db.connection import page_all

    return list(page_all(_table(name), columns, filters=filters, order="id.asc"))


def find_school(slug: str) -> dict:
    rows = _table("schools").select("id,name,slug", filters={"slug": f"eq.{slug}"}, limit=1)
    if not rows:
        raise SystemExit(f"No school with slug {slug!r} in `schools`.")
    return rows[0]


def find_term(term: str) -> dict:
    """The ``terms`` row by id ("spring-2027") or label ("Spring 2027")."""
    for column in ("id", "label"):
        rows = _table("terms").select("id,label", filters={column: f"eq.{term}"}, limit=1)
        if rows:
            return rows[0]
    raise SystemExit(
        f"No term {term!r} in `terms` (matched by id and by label). "
        "Add the term row with a migration first."
    )


def read_offerings(term_id: str) -> list[dict]:
    import httpx

    try:
        return _all("course_offerings", OFFERING_COLUMNS, {"term_id": f"eq.{term_id}"})
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 400:
            raise SystemExit(
                "course_offerings is missing the sync columns (component, source, "
                "source_ref, synced_at). Apply migrations first: python -m db.migrate"
            ) from exc
        raise


def missing_course_rows(sections: list[dict], unmatched: list[str], school_id: str) -> list[dict]:
    """Catalog rows for unmatched, well-formed codes: the title and the first
    whole, non-zero unit count any of the course's sections carries."""
    wanted = {c for c in unmatched if is_well_formed_code(c)}
    rows: dict[str, dict] = {}
    for s in sections:
        code = s.get("course_code")
        if code not in wanted:
            continue
        row = rows.setdefault(code, {
            "id": str(uuid.uuid4()),
            "school_id": school_id,
            "course_code": code,
            "course_name": s.get("title") or code,
            "department": code.split()[1],
            "credits": None,
        })
        if row["credits"] is None and s.get("credits"):
            row["credits"] = s["credits"]
    return [rows[c] for c in sorted(rows)]


def write_batches(name: str, rows: list[dict], *, on_conflict: str, ignore_duplicates: bool) -> None:
    for i in range(0, len(rows), BATCH):
        _table(name).upsert(
            rows[i : i + BATCH], on_conflict=on_conflict, ignore_duplicates=ignore_duplicates
        )
        print(f"  {name}: {min(i + BATCH, len(rows)):,}/{len(rows):,}", flush=True)


def apply_plan(plan: Plan) -> None:
    # New rows: DO NOTHING on the natural key, so a row the app (or a second
    # operator) created since the read is kept, not fought over.
    write_batches("course_offerings", plan.inserts,
                  on_conflict="course_id,term_id,section", ignore_duplicates=True)
    write_batches("course_offerings", plan.updates, on_conflict="id", ignore_duplicates=False)


def print_plan(plan: Plan, new_courses: list[dict], create_missing: bool) -> None:
    counts = plan.counts()
    unmatched = counts.pop("courses_unmatched")
    malformed = [c for c in unmatched if not is_well_formed_code(c)]
    for key, value in counts.items():
        print(f"  {key:24} {value:,}")
    print(f"  {'courses_unmatched':24} {len(unmatched):,}  ({len(malformed):,} malformed)")
    if unmatched:
        print(f"    e.g. {', '.join(unmatched[:12])}")
        if not create_missing:
            print("    (not in the catalog: pass --create-missing-courses to add them)")
    if create_missing:
        print(f"  {'courses_to_create':24} {len(new_courses):,}")
    if plan.class_rows_kept:
        print("    class on a hand-made section row, so no sectionless row was added: "
              f"{', '.join(plan.class_rows_kept[:12])}")
    for d in plan.duplicates_skipped[:10]:
        print(f"    skipped {d['course_code']} {d['section']} ({d['source_ref']}): {d['reason']}")


def cmd_import(args: argparse.Namespace) -> int:
    require_local(supabase_url(), args.allow_remote)
    source_name = get_source(args.school).name
    school = find_school(args.school)
    term = find_term(args.term)
    path = Path(args.infile) if args.infile else default_path(args.school, term["id"])
    data = load_scrape(path, args.school, term["id"])

    def read_catalog() -> dict[str, str]:
        rows = _all("courses", "id,course_code", {"school_id": f"eq.{school['id']}", "owner_user_id": "is.null"})
        return {r["course_code"]: r["id"] for r in rows}

    def plan_now(catalog: dict[str, str], existing: list[dict]) -> tuple[Plan, list[dict]]:
        sections = recode_sections(data["sections"], catalog)
        return (
            build_plan(sections, courses=catalog, existing=existing, term_id=term["id"],
                       source=source_name, now=_now()),
            sections,
        )

    catalog = read_catalog()
    existing = read_offerings(term["id"])
    plan, sections = plan_now(catalog, existing)
    new_courses: list[dict] = []
    if args.create_missing_courses:
        new_courses = missing_course_rows(sections, plan.courses_unmatched, school["id"])
        if new_courses and args.apply:
            write_batches("courses", new_courses,
                          on_conflict="school_id,course_code", ignore_duplicates=True)
            catalog = read_catalog()
        elif new_courses:
            catalog = {**catalog, **{r["course_code"]: r["id"] for r in new_courses}}
        plan, sections = plan_now(catalog, existing)

    mode = "APPLY" if args.apply else "DRY RUN"
    print(f"{mode}: {school['name']} / {term['label']} from {path.name} "
          f"({len(sections):,} sections, scraped {data.get('scraped_at')})")
    print_plan(plan, new_courses, args.create_missing_courses)

    if plan.nothing_to_do:
        print("Nothing to do.")
        return 0
    if not args.apply:
        print("Dry run: nothing written. Re-run with --apply to write.")
        return 0
    apply_plan(plan)
    again, _ = plan_now(read_catalog(), read_offerings(term["id"]))
    if again.nothing_to_do:
        print("Done. Checked: a rerun has nothing to do.")
        return 0
    print(f"Done, but a rerun would still write {len(again.inserts)} inserts / "
          f"{len(again.updates)} updates. Run again and look at the plan.")
    return 1


# -- CLI ------------------------------------------------------------------------


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)

    scrape = sub.add_parser("scrape", help="read the registrar feed into a JSON file")
    scrape.add_argument("--school", required=True, help="school slug, e.g. boston-university")
    scrape.add_argument("--term", required=True, help="term id, e.g. spring-2027")
    scrape.add_argument("--out", help="output file (default data/offerings_<school>_<term>.json)")
    scrape.add_argument("--subjects", help="comma-separated feed subjects, e.g. CASCS,CASMA")
    scrape.set_defaults(run=cmd_scrape)

    imp = sub.add_parser("import", help="plan (and with --apply, write) the offerings")
    imp.add_argument("--school", required=True)
    imp.add_argument("--term", required=True, help="term id or label")
    imp.add_argument("--in", dest="infile", help="scrape file (default as for scrape)")
    imp.add_argument("--apply", action="store_true", help="write; without it, dry run")
    imp.add_argument("--create-missing-courses", action="store_true",
                     help="add catalog courses for codes the catalog lacks")
    imp.add_argument("--allow-remote", action="store_true",
                     help="permit a database that is not on this machine")
    imp.set_defaults(run=cmd_import)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return args.run(args)
    except (OfferingsSyncError, ValueError) as exc:
        raise SystemExit(f"error: {exc}") from exc


if __name__ == "__main__":
    sys.exit(main())
