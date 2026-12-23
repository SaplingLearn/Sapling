"""Courses a student typed themselves, and the chunk partition of any course.

A student not at a catalog school types their school's name; any student may
type a course of their own: an optional code and a name (owner decision
2026-12-11). Such a course is an OWNED course: a `courses` row with
`owner_user_id` set (migration 20261212032606_custom_school_courses.sql).

It is private to its owner, everywhere:

* nobody else can find it (the catalog search skips owned rows), join it
  (`graph_service.add_course` answers "not found", and the database's
  `trg_enrollments_owned_course` refuses any other enrollment) or read it
  (the `courses` SELECT policy);
* it has no school (`school_id` NULL, a CHECK), so the one-school rule and the
  school directory never meet it;
* its chunks are never shared and its index partition is its own
  (:func:`chunk_partition`): ``custom:<course id>``, never the typed code,
  which would land in BU's catalog partition for "CAS CS 111" or in another
  student's pool for the same text.

Two students typing "CHEM 101" get two courses. One student typing it twice
gets the same course back (:func:`ensure_owned_course`, code + name ignoring
letter case; a unique index holds it). Linking these to a real catalog later
goes through the owner: `owner_user_id` -> `user_profiles.school_name` (🔒).
The typed code and name stay plaintext, like every `courses` column: SQL
joins and RLS read them.
"""
from __future__ import annotations

import logging
import re
import uuid
from db.connection import is_unique_violation, like_literal, page_all, pg_quote_value, table
from db.scope import service_scope

logger = logging.getLogger(__name__)

#: Bounds of what a student types (the API's validation mirrors them).
COURSE_CODE_MAX = 32
COURSE_NAME_MAX = 120
SCHOOL_NAME_MAX = 120  # user_profiles.school_name

#: The `course_chunks.course_id` prefix of an owned course's partition.
CUSTOM_PARTITION_PREFIX = "custom:"

#: The `courses` columns :func:`chunk_partition` reads.
PARTITION_COLUMNS = "id,course_code,owner_user_id"

# ── The chunk partition (one rule for every reader and writer) ─────────────


def chunk_partition(row: dict | None) -> str | None:
    """The `course_chunks.course_id` partition of one `courses` row.

    A catalog course is partitioned by its course code (the BU catalog's and
    every upload's shared key), or by its id when it has no code; an owned
    course by ``custom:<its id>``, unique to it. The ONE rule: the indexer
    writes and every reader reads through it. None only when the row is
    missing (or names neither a code nor an id)."""
    if not row:
        return None
    if row.get("owner_user_id"):
        return f"{CUSTOM_PARTITION_PREFIX}{row['id']}" if row.get("id") else None
    return row.get("course_code") or row.get("id") or None


def is_custom_partition(key: str | None) -> bool:
    """Whether a partition key names an owned course (no catalog, never shared)."""
    return bool(key) and str(key).startswith(CUSTOM_PARTITION_PREFIX)


def offering_is_owned(offering_id: str | None) -> bool:
    """Whether an offering is of a course a student typed (so: private). A
    failed read answers yes, the private side."""
    if not offering_id:
        return False
    from services.academics import offering_course_id

    try:
        course_id = offering_course_id(offering_id)
        if not course_id:
            return False
        rows = table("courses").select(
            "owner_user_id", filters={"id": f"eq.{course_id}"}, limit=1,
        ) or []
    except Exception:  # noqa: BLE001 — unknown reads as private (fail closed)
        logger.warning("custom courses: owner read failed for offering=%s", offering_id, exc_info=True)
        return True
    return bool(rows and rows[0].get("owner_user_id"))


#: Ids per `in.(…)` read below (quoted uuids; chunk_visibility's bound).
_ID_BATCH = 50


def _in(ids: list[str]) -> str:
    return f"in.({','.join(pg_quote_value(i) for i in ids)})"


def offering_courses(offering_ids) -> dict[str, tuple[str, str | None]]:
    """{offering id: (its course id, the course's owner or None)} for the
    offerings found. Read as the service role (another student's typed course
    is hidden from a student token). Raises on a failed read."""
    ids = sorted({o for o in offering_ids or () if o})
    out: dict[str, tuple[str, str | None]] = {}
    with service_scope():
        for start in range(0, len(ids), _ID_BATCH):
            for row in table("course_offerings").select(
                "id,course_id,courses(owner_user_id)",
                filters={"id": _in(ids[start:start + _ID_BATCH])},
            ) or []:
                course = row.get("courses") if isinstance(row.get("courses"), dict) else {}
                if row.get("id") and row.get("course_id"):
                    out[row["id"]] = (row["course_id"], course.get("owner_user_id") or None)
    return out


class OwnershipUnavailable(RuntimeError):
    """The ownership read failed: neither "owned" nor "not owned" is known
    (`owner_confirmed_course(strict=True)`)."""


def owner_confirmed_course(
    offering_id: str | None, user_id: str | None, *, strict: bool = False,
) -> str | None:
    """The course id of ``offering_id`` when it is a course ``user_id`` typed
    themselves, POSITIVELY confirmed by a read; None otherwise — including
    when the read fails, unless ``strict``: then a failed read raises
    OwnershipUnavailable, for a caller that must not take "unknown" for
    either answer (A172 drafting: an unknown is neither the private path nor
    the shared fallback, and stays retryable). The opposite failure direction
    from :func:`offering_is_owned`: callers use a yes here to OPEN a
    private-chunk path (spec §13 A172), so an unknown answer keeps it shut."""
    if not offering_id or not user_id:
        return None
    try:
        found = offering_courses([offering_id]).get(offering_id)
    except Exception as exc:  # noqa: BLE001 — unknown is "not confirmed"
        logger.warning("custom courses: owner read failed for offering=%s", offering_id, exc_info=True)
        if strict:
            raise OwnershipUnavailable(offering_id) from exc
        return None
    if found and found[1] == user_id:
        return found[0]
    return None


def owned_course_ids_of(user_id: str) -> set[str]:
    """Every course ``user_id`` typed themselves. Read as the service role.
    Raises on a failed read."""
    with service_scope():
        return {
            r["id"] for r in page_all(
                table("courses"), "id", filters={"owner_user_id": f"eq.{user_id}"}, order="id",
            ) if r.get("id")
        }


def owned_course_ids(course_ids) -> set[str]:
    """Of ``course_ids``, the courses a student typed (any owner). Read as the
    service role. Raises on a failed read."""
    ids = sorted({c for c in course_ids or () if c})
    owned: set[str] = set()
    with service_scope():
        for start in range(0, len(ids), _ID_BATCH):
            for row in table("courses").select(
                "id", filters={"id": _in(ids[start:start + _ID_BATCH]), "owner_user_id": "not.is.null"},
            ) or []:
                if row.get("id"):
                    owned.add(row["id"])
    return owned


# ── What the student typed ──────────────────────────────────────────────────


def clean_text(value: str | None, limit: int) -> str:
    """One line, single spaces, at most ``limit`` characters."""
    return " ".join(str(value or "").split())[:limit].strip()


def course_identity(code: str | None, name: str | None) -> tuple[str, str]:
    """What makes two typed courses the same: code and name, lowercased (the
    unique index's `lower(course_code), lower(course_name)`)."""
    return (clean_text(code, COURSE_CODE_MAX).lower(), clean_text(name, COURSE_NAME_MAX).lower())


def dedupe_typed(courses: list[dict]) -> list[dict]:
    """Typed courses (``course_code``, ``course_name``) cleaned, without a
    nameless one, and with duplicates (code + name, any case) collapsed, in
    the order typed."""
    out: dict[tuple[str, str], dict] = {}
    for c in courses:
        code = clean_text(c.get("course_code"), COURSE_CODE_MAX)
        name = clean_text(c.get("course_name"), COURSE_NAME_MAX)
        if name:
            out.setdefault(course_identity(code, name), {"course_code": code, "course_name": name})
    return list(out.values())


# ── Owned courses ───────────────────────────────────────────────────────────


def foreign_owned(user_id: str, course_ids: list[str]) -> set[str]:
    """Of ``course_ids``, those owned by a student other than ``user_id``.
    Read as the service role, so RLS hiding them cannot make them look like
    catalog courses."""
    ids = [c for c in dict.fromkeys(course_ids or []) if c]
    if not ids:
        return set()
    with service_scope():
        rows = table("courses").select(
            "id,owner_user_id",
            filters={"id": f"in.({','.join(pg_quote_value(c) for c in ids)})",
                     "owner_user_id": "not.is.null"},
        ) or []
    return {r["id"] for r in rows if r.get("owner_user_id") and r["owner_user_id"] != user_id}


def find_owned_course(user_id: str, code: str, name: str) -> str | None:
    """The student's owned course with this code + name (any case), or None.
    One targeted read: the owner's rows with this name, the code compared
    here (an empty code included)."""
    want = course_identity(code, name)
    if not user_id or not want[1]:
        return None
    rows = table("courses").select(
        "id,course_code,course_name",
        filters={"owner_user_id": f"eq.{user_id}",
                 "course_name": f"ilike.{like_literal(clean_text(name, COURSE_NAME_MAX))}"},
    ) or []
    for row in rows:
        if course_identity(row.get("course_code"), row.get("course_name")) == want:
            return row["id"]
    return None


def create_owned_course(user_id: str, code: str, name: str, details: dict | None = None) -> str:
    """Insert one owned course and return its id. The service role writes it:
    a student's token holds no INSERT on `courses`. ``details``: its credits
    and description, already validated. Raises on a unique violation
    (`courses_owner_code_name_key`); see :func:`ensure_owned_course`."""
    course_id = str(uuid.uuid4())
    with service_scope():
        table("courses").insert({
            "id": course_id,
            "owner_user_id": user_id,
            "school_id": None,
            "course_code": clean_text(code, COURSE_CODE_MAX),
            "course_name": clean_text(name, COURSE_NAME_MAX),
            **(details or {}),
        })
    return course_id


def ensure_owned_course(user_id: str, code: str, name: str, details: dict | None = None) -> str:
    """The student's owned course with this code + name (any case), created
    when they hold none — with ``details`` (credits, description) only then:
    an existing course keeps its own (the edit route changes them). Two
    requests racing to create it: the loser's insert hits the unique index
    and it re-reads the winner's row."""
    found = find_owned_course(user_id, code, name)
    if found:
        return found
    try:
        return create_owned_course(user_id, code, name, details)
    except Exception as exc:
        if not is_unique_violation(exc):
            raise
        found = find_owned_course(user_id, code, name)
        if not found:
            raise
        return found


def add_custom_course(
    user_id: str,
    code: str,
    name: str,
    *,
    color: str | None = None,
    nickname: str | None = None,
    term: str | None = None,
    credits: int | None = None,
    description: str | None = None,
) -> dict:
    """``POST /api/graph/{uid}/courses/custom``: the student's owned course
    with this code + name (made when they hold none, with ``credits`` — the
    GPA weight — and ``description`` when given; an existing one keeps its
    own), then enrolled exactly as a catalog
    add enrolls (`graph_service.add_course`: the term, the offering, the
    no-retake rule, the course-context refresh). Same answer shape:
    ``{course_id, already_existed, term?}`` or ``{course_id, error}``."""
    # Lazily: graph_service is the graph's whole module, and it reaches this
    # one only through its callers.
    from services.graph_service import add_course

    details: dict = {}
    if credits is not None:
        details["credits"] = valid_credits(credits)
    if clean_description(description):
        details["description"] = clean_description(description)
    # A course they already hold keeps its details: adding it again changes
    # nothing (already_existed), and the edit route is how details change.
    course_id = ensure_owned_course(user_id, code, name, details)
    return add_course(user_id, course_id, color, nickname, term)


# ── A syllabus fills an empty code ──────────────────────────────────────────

#: A course code at the start of a syllabus title: capitalised subject
#: letters (one to three groups, "CAS CS", "MATH"), then a number ("111",
#: "1010A"). Capitals only, so "Spring 2026" is not a code.
_TITLE_CODE_RE = re.compile(
    r"^\s*((?:[A-Z]{2,6}[\s.-]*){1,3}\d{2,4}[A-Z]?)(?=$|[\s:,–—-])"
)


def syllabus_course_code(title: str | None) -> str | None:
    """The course code a syllabus title opens with ("CS 111: Intro to
    Programming" → "CS 111"), or None. Code, not a model: nothing is guessed
    from a title that does not start with one."""
    m = _TITLE_CODE_RE.match(title or "")
    if not m:
        return None
    code = clean_text(m.group(1).replace(".", " "), COURSE_CODE_MAX)
    return code or None


def fill_code_from_syllabus(user_id: str, course_id: str, course_title: str | None) -> str | None:
    """A syllabus uploaded to a course the student typed fills its code when
    they left it EMPTY: never a code they typed, never their name, never a
    catalog course (or another student's), and never a code that would give
    them two courses with the same code and name (the unique index; skipped).
    The write is conditional on the code still being empty. Returns the code
    written, or None. Never raises (best effort)."""
    code = syllabus_course_code(course_title)
    if not code or not user_id or not course_id:
        return None
    try:
        with service_scope():
            rows = table("courses").select(
                "id,owner_user_id,course_code,course_name",
                filters={"id": f"eq.{course_id}"}, limit=1,
            ) or []
        if not rows or rows[0].get("owner_user_id") != user_id or rows[0].get("course_code"):
            return None
        if find_owned_course(user_id, code, rows[0].get("course_name") or "") not in (None, course_id):
            return None
        with service_scope():
            written = table("courses").update(
                {"course_code": code},
                filters={"id": f"eq.{course_id}", "owner_user_id": f"eq.{user_id}",
                         "course_code": "eq."},
            ) or []
    except Exception as exc:  # noqa: BLE001 — best effort; a clash or a blip leaves it empty
        if not is_unique_violation(exc):
            logger.warning("custom courses: syllabus code fill failed for %s", course_id, exc_info=True)
        return None
    return code if written else None


# ── Editing a typed course ──────────────────────────────────────────────────

#: Credits a student may give their own course: a whole number, 1..CREDITS_MAX.
CREDITS_MAX = 12
#: Longest description a student may give their own course.
DESCRIPTION_MAX = 1000


def valid_credits(value) -> int | None:
    """``value`` when it is a credit count a typed course may carry (None
    clears it): a whole number 1..CREDITS_MAX; raises ValueError otherwise."""
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or float(value) != int(value):
        raise ValueError(f"credits must be a whole number from 1 to {CREDITS_MAX}")
    if not 1 <= int(value) <= CREDITS_MAX:
        raise ValueError(f"credits must be a whole number from 1 to {CREDITS_MAX}")
    return int(value)


def clean_description(value: str | None) -> str | None:
    """A typed course's description: stripped, at most DESCRIPTION_MAX
    characters; empty is None."""
    text = str(value or "").strip()[:DESCRIPTION_MAX].strip()
    return text or None


def screened_description(text: str | None) -> str | None:
    """A stored typed-course description as a prompt may carry it: None when
    it matches a crisis phrase (docs/safety/crisis-support.md). The create
    and edit routes screen what is typed now (surface `course_description`);
    this covers text stored before that screen, which must not reach a model
    as course material either."""
    from services.crisis.detection import detect

    text = (text or "").strip()
    if not text or detect(text) is not None:
        return None
    return text


#: What a prompt calls a typed course whose name matches a crisis phrase.
NEUTRAL_COURSE_LABEL = "Your course"


def screened_label(text: str | None, fallback: str = NEUTRAL_COURSE_LABEL) -> str:
    """A typed course's code or name as a prompt may carry it: ``fallback``
    when it matches a crisis phrase (a name stored before the routes screened
    it), else the text."""
    from services.crisis.detection import detect

    text = (text or "").strip()
    return fallback if text and detect(text) is not None else text


class OwnedCourseNotFound(LookupError):
    """Not a course this student typed (an unknown id, a catalog course, or
    another student's): the route answers 404 "Course not found."."""


class OwnedCourseExists(ValueError):
    """The edit would give the student two of their own courses with the same
    code and name (`courses_owner_code_name_key`): 409 `course_exists`."""


def _write_owned(user_id: str, course_id: str, data: dict) -> list:
    """One owned-course write as the service role (a student's token holds no
    UPDATE on `courses`), scoped to the owner."""
    with service_scope():
        return table("courses").update(
            data, filters={"id": f"eq.{course_id}", "owner_user_id": f"eq.{user_id}"},
        ) or []


def set_owned_details(
    user_id: str, course_id: str, *, credits: int | None, description: str | None,
) -> None:
    """Set the credits and description of one of the student's own courses
    (the account copy; None clears)."""
    _write_owned(user_id, course_id, {
        "credits": valid_credits(credits), "description": clean_description(description),
    })


def update_owned_course(user_id: str, course_id: str, changes: dict) -> dict:
    """``PATCH /api/graph/{uid}/courses/{course_id}/custom``: change the code,
    name, credits and/or description (``changes`` holds only the keys sent;
    None clears credits or the description) of a course the student typed. Normalised as on create.
    Raises OwnedCourseNotFound, OwnedCourseExists, or ValueError for a
    nameless course. Its chunk partition is by id, so nothing re-indexes;
    the course-context cache is dropped (it reads the course's name)."""
    with service_scope():
        rows = table("courses").select(
            "id,owner_user_id,course_code,course_name,credits,description",
            filters={"id": f"eq.{course_id}"}, limit=1,
        ) or []
    if not rows or not user_id or rows[0].get("owner_user_id") != user_id:
        raise OwnedCourseNotFound(course_id)
    row = rows[0]
    data: dict = {}
    if "course_code" in changes:
        data["course_code"] = clean_text(changes["course_code"], COURSE_CODE_MAX)
    if "course_name" in changes:
        data["course_name"] = clean_text(changes["course_name"], COURSE_NAME_MAX)
        if not data["course_name"]:
            raise ValueError("course_name must be non-empty")
    if "credits" in changes:
        data["credits"] = valid_credits(changes["credits"])
    if "description" in changes:
        data["description"] = clean_description(changes["description"])
    code = data.get("course_code", row.get("course_code") or "")
    name = data.get("course_name", row.get("course_name") or "")
    if ("course_code" in data or "course_name" in data) and (
        find_owned_course(user_id, code, name) not in (None, course_id)
    ):
        raise OwnedCourseExists(course_id)
    if data:
        try:
            written = _write_owned(user_id, course_id, data)
        except Exception as exc:
            if is_unique_violation(exc):  # a racing edit or add took the pair
                raise OwnedCourseExists(course_id) from exc
            raise
        if not written:  # gone since the read (an account wipe): nothing saved
            raise OwnedCourseNotFound(course_id)
        from services.course_context_service import clear_course_context_cache

        clear_course_context_cache()
    return {
        "course_id": course_id,
        "course_code": code,
        "course_name": name,
        "credits": data["credits"] if "credits" in data else row.get("credits"),
        "description": data["description"] if "description" in data else row.get("description"),
        "custom": True,
    }
