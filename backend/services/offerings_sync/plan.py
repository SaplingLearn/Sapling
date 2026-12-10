"""Normalized sections + what the database holds -> the rows to write. Pure.

Rules the plan keeps, in order of importance:

1. **Nothing is ever deleted**, and a section the feed no longer lists is left
   exactly as it is.
2. **Every course in the feed has one class row for the term**, the row a
   student's enrolment attaches to (``services/academics.py::resolve_offering``).
   That is the sectionless offering (``section = ''``). The plan inserts it
   when the course has no row in the term at all, and otherwise never touches
   it: not its id, not its columns, and it is never turned into a section.
   A course whose class already lives on hand-made section rows (no
   sectionless row; Fall 2026 on staging) is the exception: the plan adds no
   sectionless row there, because the app would start filing new enrolments
   under it and split the class, and it leaves those hand-made rows exactly
   as they are (``class_rows_kept``). The app keeps resolving to the oldest.
3. **A section row is matched by the feed's own key first** (``source`` +
   ``source_ref``), then by ``(course_id, term_id, section)``. Matched rows get
   only the feed-owned columns updated (instructor, meeting times, location,
   component; plus the provenance pair when a hand-made row is first claimed).
4. **A value the feed does not have never erases one the row has.** Guests of
   the BU search see every room as TBA, so a room typed in by hand survives.
5. **Re-planning after applying is empty.** ``synced_at`` is stamped on rows
   the run writes and is not itself a reason to write.

Two feed sections can share a section code within one course (it happens:
the same "A1" under two class numbers). ``UNIQUE (course_id, term_id, section)``
allows one row, so the lowest class number wins, on every run, and the rest
are reported in ``duplicates_skipped``.
"""
from __future__ import annotations

import uuid
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field

#: Columns the feed owns on a section row.
MUTABLE_FIELDS = ("instructor_name", "meeting_times", "location", "component")

#: Every column a planned row carries. Updates are whole rows of these columns
#: (the writer is an upsert on ``id``, which checks NOT NULL on the candidate
#: row before it sees the conflict), and one key set per batch is what
#: PostgREST's bulk insert requires. Columns outside this list (the
#: timestamps) are never sent, so never changed.
ROW_COLUMNS = (
    "id",
    "course_id",
    "term_id",
    "section",
    *MUTABLE_FIELDS,
    "source",
    "source_ref",
    "synced_at",
)


@dataclass
class Plan:
    """What one sync run would write, and what it found."""

    term_id: str
    source: str
    courses_matched: int = 0
    courses_unmatched: list[str] = field(default_factory=list)
    #: New rows: sectionless anchors and sections, complete (``ROW_COLUMNS``).
    inserts: list[dict] = field(default_factory=list)
    #: Changed section rows, complete, carrying the existing ``id``.
    updates: list[dict] = field(default_factory=list)
    unchanged: int = 0
    duplicates_skipped: list[dict] = field(default_factory=list)
    sections_unmatched: int = 0
    #: Course codes whose class lives on hand-made section rows this term: no
    #: sectionless row was added and those rows were left untouched (rule 2).
    class_rows_kept: list[str] = field(default_factory=list)

    @property
    def sectionless_to_insert(self) -> int:
        return sum(1 for r in self.inserts if r["section"] == "")

    @property
    def nothing_to_do(self) -> bool:
        return not self.inserts and not self.updates

    def counts(self) -> dict:
        return {
            "courses_matched": self.courses_matched,
            "courses_unmatched": list(self.courses_unmatched),
            "offerings_to_insert": len(self.inserts),
            "sectionless_to_insert": self.sectionless_to_insert,
            "sections_to_insert": len(self.inserts) - self.sectionless_to_insert,
            "offerings_to_update": len(self.updates),
            "unchanged": self.unchanged,
            "duplicates_skipped": len(self.duplicates_skipped),
            "sections_unmatched": self.sections_unmatched,
            "class_rows_kept": len(self.class_rows_kept),
        }


def _class_number(section: Mapping) -> tuple[int, str]:
    ref = str(section.get("source_ref") or "")
    tail = ref.rsplit(":", 1)[-1]
    return (int(tail) if tail.isdigit() else 10**12, ref)


def _row(existing: Mapping | None, **values) -> dict:
    base = {c: (existing or {}).get(c) for c in ROW_COLUMNS}
    base.update(values)
    return base


@dataclass
class _Existing:
    """The term's existing rows, indexed the ways build_plan looks them up."""

    by_key: dict[tuple[str, str], Mapping] = field(default_factory=dict)
    by_ref: dict[str, Mapping] = field(default_factory=dict)
    handmade: dict[str, set[str]] = field(default_factory=dict)  # course_id -> ids of its section rows no feed owns
    class_rows: set[str] = field(default_factory=set)


def _index_existing(existing: Iterable[Mapping], *, term_id: str, source: str) -> _Existing:
    idx = _Existing()
    for row in existing:
        if row.get("term_id") not in (None, term_id):
            continue
        idx.by_key.setdefault((row["course_id"], row.get("section") or ""), row)
        if row.get("source") == source and row.get("source_ref"):
            idx.by_ref.setdefault(row["source_ref"], row)
        if (row.get("section") or "") and not row.get("source"):
            idx.handmade.setdefault(row["course_id"], set()).add(row["id"])
    # Rule 2's exception: no sectionless row, and hand-made section rows that
    # therefore carry the class. Those row ids are off limits to the feed.
    for course_id, ids in idx.handmade.items():
        if (course_id, "") not in idx.by_key:
            idx.class_rows |= ids
    return idx


def _ensure_class_row(plan: Plan, idx: _Existing, *, code: str, course_id: str,
                      term_id: str, new_id: Callable[[], str]) -> None:
    """A course's first matched section: make sure the class has its row."""
    if (course_id, "") in idx.by_key:
        return
    if idx.handmade.get(course_id):
        plan.class_rows_kept.append(code)
        return
    plan.inserts.append(_row(None, id=new_id(), course_id=course_id,
                             term_id=term_id, section=""))
    idx.by_key[(course_id, "")] = plan.inserts[-1]


def _row_for(s: Mapping, *, ref: str, key: tuple[str, str], idx: _Existing, source: str,
             feed_refs: set, claimed_rows: set[str]) -> tuple[Mapping | None, str | None]:
    """The existing row a section updates (None: insert), or why it is skipped."""
    row = idx.by_ref.get(ref)
    if row is not None and (row.get("section") or "") == "":
        row = None  # never the enrolment anchor, whatever it carries
    if row is None:
        row = idx.by_key.get(key)
        if (
            row is not None
            and row.get("source") == source
            and row.get("source_ref") in feed_refs
        ):
            # The row belongs to another class number that is still in the
            # feed: that one keeps it, so the winner never flips.
            return None, f"section code already used by {row.get('source_ref')}"
    if row is not None and row["id"] in idx.class_rows:
        return None, "section code is held by this term's class row, which is left as it is"
    if row is not None and row["id"] in claimed_rows:
        return None, "row already matched by another section"
    return row, None


def _plan_update(plan: Plan, s: Mapping, row: Mapping, *, ref: str, source: str, now: str) -> None:
    changes = {
        f: s[f] for f in MUTABLE_FIELDS
        if s.get(f) is not None and s.get(f) != row.get(f)
    }
    if row.get("source") != source or row.get("source_ref") != ref:
        # First time the feed claims a hand-made row, or the registrar gave
        # the section a new class number. `by_ref` was checked first, so no
        # other row holds this ref.
        changes.update(source=source, source_ref=ref)
    if changes:
        plan.updates.append(_row(row, **changes, synced_at=now))
    else:
        plan.unchanged += 1


def build_plan(
    sections: Iterable[Mapping],
    *,
    courses: Mapping[str, str],
    existing: Iterable[Mapping],
    term_id: str,
    source: str,
    now: str,
    new_id: Callable[[], str] = lambda: str(uuid.uuid4()),
) -> Plan:
    """Compute the writes for one term.

    ``courses`` is the school's catalog (course_code -> courses.id);
    ``existing`` is every ``course_offerings`` row of the term (other terms'
    rows are ignored if passed); ``now`` is the ISO timestamp written to
    ``synced_at``.
    """
    plan = Plan(term_id=term_id, source=source)
    idx = _index_existing(existing, term_id=term_id, source=source)

    ordered = sorted(
        sections,
        key=lambda s: (s.get("course_code") or "", s.get("section") or "", _class_number(s)),
    )

    feed_refs = {s.get("source_ref") for s in ordered if s.get("source_ref")}
    matched_courses: dict[str, str] = {}
    unmatched: set[str] = set()
    claimed_rows: set[str] = set()      # existing row ids a section already took
    claimed_keys: dict[tuple[str, str], str] = {}  # (course, section) -> source_ref

    for s in ordered:
        code = s.get("course_code") or ""
        course_id = courses.get(code)
        if not course_id:
            unmatched.add(code)
            plan.sections_unmatched += 1
            continue
        if code not in matched_courses:
            matched_courses[code] = course_id
            _ensure_class_row(plan, idx, code=code, course_id=course_id,
                              term_id=term_id, new_id=new_id)

        section = (s.get("section") or "").strip()
        ref = s.get("source_ref")
        key = (course_id, section)
        if not section or not ref:
            # A blank code would land on the sectionless row; no ref means the
            # next run could not recognise the row.
            plan.duplicates_skipped.append(_skip(s, "no section code or source key"))
            continue
        if key in claimed_keys:
            plan.duplicates_skipped.append(
                _skip(s, f"section code already used by {claimed_keys[key]}")
            )
            continue

        row, skipped = _row_for(s, ref=ref, key=key, idx=idx, source=source,
                                feed_refs=feed_refs, claimed_rows=claimed_rows)
        if skipped:
            plan.duplicates_skipped.append(_skip(s, skipped))
            continue
        claimed_keys[key] = ref
        if row is None:
            plan.inserts.append(_row(
                None, id=new_id(), course_id=course_id, term_id=term_id, section=section,
                source=source, source_ref=ref, synced_at=now,
                **{f: s.get(f) for f in MUTABLE_FIELDS},
            ))
            continue

        claimed_rows.add(row["id"])
        claimed_keys.setdefault((row["course_id"], row.get("section") or ""), ref)
        _plan_update(plan, s, row, ref=ref, source=source, now=now)

    plan.courses_matched = len(matched_courses)
    plan.courses_unmatched = sorted(unmatched)
    return plan


def _skip(section: Mapping, reason: str) -> dict:
    return {
        "course_code": section.get("course_code"),
        "section": section.get("section"),
        "source_ref": section.get("source_ref"),
        "reason": reason,
    }


def apply_plan_to_rows(plan: Plan, existing: Iterable[Mapping]) -> list[dict]:
    """The term's rows as they would be after the plan is written.

    What the database does with the plan, in memory: inserts are added, updates
    replace the planned columns of the row with the same id, nothing is removed.
    Used to check that a second run has nothing to do.
    """
    rows = {r["id"]: dict(r) for r in existing}
    for r in plan.inserts:
        rows.setdefault(r["id"], dict(r))
    for r in plan.updates:
        rows[r["id"]] = {**rows.get(r["id"], {}), **r}
    return list(rows.values())
