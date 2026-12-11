"""Reading and writing a v2 quiz (spec §3.1–3.4).

The one place the three quiz v2 tables are touched. Everything above this
module works in dataclasses; everything below is PostgREST rows, and the
translation — including every seal and open — happens here.

**The id is minted in Python.** Every one of these tables is in the
encryption registry, and an AAD bind needs the row key BEFORE the row is
written (`services/encryption.py`): a database-minted id cannot be bound to.
So `qs_`/`qi_`/`qr_` + uuid, chosen here, inserted with the row.

**The key is withheld.** `key_json` and `hints_json` are decrypted only by
the two callers that have earned them — the grader, and the reveal after an
answer. The session read that renders the quiz never asks for them, so an
accidental serialisation of a row cannot leak an answer: the column is not
in the SELECT. That is invariant 6 enforced by what we ask for rather than
by what we remember to strip.

Reads go through ``decrypt_json_column`` rather than ``decrypt_json``: a
value that will not open reads as ``None`` and the student sees a question
that failed to load, instead of a 500 that takes the whole session down with
it. A bind mismatch is already logged by the encryption layer.

**A response row is the idempotency record.** `UNIQUE (item_id, round,
attempt)` means a retried POST hits a conflict, and the stored row is
returned instead of a second grading. The uniqueness is the database's, not
a check-then-write here, because two taps of Check race.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass, field
from typing import Any

from db.connection import page_all, pg_quote_value, table
from db.scope import runs_as_service
from services import encryption
from services.encryption import (
    decrypt_if_present,
    decrypt_json_column,
    encrypt_if_present,
    encrypt_json,
)

logger = logging.getLogger(__name__)

SESSIONS = "quiz_v2_sessions"
ITEMS = "quiz_v2_items"
RESPONSES = "quiz_v2_item_responses"
EVENTS = "quiz_v2_item_events"

#: Spec §3.1: the statuses, and the ones a student can still return to.
GENERATING = "generating"
READY = "ready"
IN_PROGRESS = "in_progress"
RETRY = "retry"
COMPLETED = "completed"
ABANDONED = "abandoned"
FAILED = "failed"
STATUSES = (GENERATING, READY, IN_PROGRESS, RETRY, COMPLETED, ABANDONED, FAILED)

#: Spec §9.6: what `GET /resume` offers. `ready` is included — a student who
#: closed the tab on the preview screen has a generated quiz waiting, and
#: regenerating it would spend their budget twice for the same questions.
RESUMABLE = (READY, IN_PROGRESS, RETRY, ABANDONED)

#: Spec §9.6: and for how long.
RESUME_DAYS = 7

MAIN = "main"
RETRY_ROUND = "retry"

#: What the render read asks for. `key_json` and `hints_json` are NOT here,
#: and that absence is the protection (invariant 6).
ITEM_PUBLIC_COLS = (
    "id,session_id,position,type,variant,concept_node_id,secondary_concept_ids,"
    "difficulty,payload_json,source_json,question_hash,recommended_ms,"
    "is_prereq_warmup,group_id,group_position,is_returning,is_spare,"
    "generation_meta,blueprint_id,created_at"
)
SESSION_COLS = (
    "id,user_id,course_id,entry,status,plan_json,length,preset,types,"
    "stopwatch_on,elapsed_ms,budget_ms,generation_json,"
    "created_at,started_at,completed_at,abandoned_at,"
    "hub_delta_json,hub_seen_at,version"
)
#: The columns `update_session` may patch. Named here because the patch is
#: built from keyword arguments, which the schema-drift check cannot read
#: at the call (tests/schema_drift/registries.py reads this instead), and
#: because a misspelt column should fail in a test, not as a 400 from the
#: database on a student's answer.
SESSION_PATCH_COLS = frozenset({
    "status", "stopwatch_on", "elapsed_ms", "budget_ms",
    "generation_json", "started_at", "completed_at", "abandoned_at",
    "hub_delta_json", "hub_seen_at",
})

RESPONSE_COLS = (
    "id,item_id,round,attempt,answer_json,outcome,credit,wager,hints_used,"
    "time_ms,grader,grader_confidence,feedback_json,answered_at"
)


def new_session_id() -> str:
    return f"qs_{uuid.uuid4()}"


def new_item_id() -> str:
    return f"qi_{uuid.uuid4()}"


def new_response_id() -> str:
    return f"qr_{uuid.uuid4()}"


def new_event_id() -> str:
    return f"qe_{uuid.uuid4()}"


@dataclass
class ItemRow:
    """One stored item, as the service works with it."""

    id: str
    session_id: str
    position: int
    type: str
    payload: dict
    concept_node_id: str | None = None
    secondary_concept_ids: list[str] = field(default_factory=list)
    difficulty: str = "medium"
    variant: str | None = None
    source: dict = field(default_factory=dict)
    question_hash: str = ""
    recommended_ms: int = 0
    is_prereq_warmup: bool = False
    group_id: str | None = None
    group_position: int | None = None
    is_returning: bool = False
    #: Spec §9.3: written with the main batch to stand in for a missed item
    #: in the retry round. Never served in the main round.
    is_spare: bool = False
    generation_meta: dict = field(default_factory=dict)
    blueprint_id: str | None = None


def _bind(table_name: str, column: str, row: dict):
    return encryption.bind(table_name, column, row)


#: A session's title (`set_title`). Sealed, so it is selected only by the
#: reads that open it (`_open_title`) and never by `SESSION_COLS` alone.
TITLE_COL = "title"

#: The longest title stored. The agent clips well under this; the cap is
#: what holds when something else calls `set_title`.
MAX_TITLE_CHARS = 120


def _open_title(row: dict) -> dict:
    """Replace a row's sealed `title` with its text, or None.

    A title that will not open reads as None, like a session that never had
    one: the screens then name the quiz by its concepts.
    """
    sealed = row.get(TITLE_COL)
    row[TITLE_COL] = decrypt_if_present(
        sealed, bind=_bind(SESSIONS, TITLE_COL, row)) if sealed else None
    return row


# ── sessions ────────────────────────────────────────────────────────────────


@runs_as_service
def create_session(
    *,
    session_id: str,
    user_id: str,
    course_id: str | None,
    entry: str,
    plan: dict,
    length: str,
    preset: str,
    types: list[str],
    budget_ms: int,
) -> dict:
    """Insert the session row at `generating` (spec §3.1).

    Written before any model call, so a generation that dies leaves a row an
    operator can find and a student can be told about, rather than a request
    that vanished.
    """
    row: dict[str, Any] = {
        "id": session_id,
        "user_id": user_id,
        "course_id": course_id,
        "entry": entry,
        "status": GENERATING,
        "length": length,
        "preset": preset,
        "types": list(types),
        # Dormant since the timer was removed (build manual §1b): the column
        # keeps its NOT NULL default and nothing reads it.
        "budget_ms": int(budget_ms),
        "generation_json": {},
    }
    row["plan_json"] = encrypt_json(plan, bind=_bind(SESSIONS, "plan_json", row))
    table(SESSIONS).insert(row)
    return row


@runs_as_service
def get_session(session_id: str, *, user_id: str) -> dict | None:
    """One session, scoped to its owner.

    `user_id` is a filter rather than a check afterwards: a read that cannot
    match the wrong student's row cannot leak one through a logging change
    later.
    """
    rows = table(SESSIONS).select(
        f"{SESSION_COLS},draft_json,title",
        filters={"id": f"eq.{session_id}", "user_id": f"eq.{user_id}"},
        limit=1,
    ) or []
    if not rows:
        return None
    row = _open_title(rows[0])
    row["plan"] = decrypt_json_column(
        row.get("plan_json"), bind=_bind(SESSIONS, "plan_json", row)
    ) or {}
    row.pop("plan_json", None)
    # The answer being written (§9.2). Read with the one session, never
    # with a list of them: it is the student's own half-written answer.
    row["draft"] = decrypt_json_column(
        row.get("draft_json"), bind=_bind(SESSIONS, "draft_json", row)
    ) if row.get("draft_json") else None
    row.pop("draft_json", None)
    return row


@runs_as_service
def save_draft(session_id: str, *, user_id: str, draft: dict | None) -> None:
    """Keep, or clear, the answer being written to the current question."""
    row = {"id": session_id}
    sealed = encrypt_json(
        draft, bind=_bind(SESSIONS, "draft_json", row)) if draft else None
    table(SESSIONS).update(
        {"draft_json": sealed},
        {"id": f"eq.{session_id}", "user_id": f"eq.{user_id}"})


@runs_as_service
def set_title(session_id: str, *, user_id: str, title: str | None) -> None:
    """Keep a session's title, sealed to its row.

    Its own writer, like `save_draft`: `update_session` patches plaintext
    columns only. An empty title is stored as None, never as "".
    """
    text = " ".join(str(title or "").split())[:MAX_TITLE_CHARS] or None
    row = {"id": session_id}
    table(SESSIONS).update(
        {TITLE_COL: encrypt_if_present(text, bind=_bind(SESSIONS, TITLE_COL, row))},
        {"id": f"eq.{session_id}", "user_id": f"eq.{user_id}"})


@runs_as_service
def bump_version(session_id: str, *, user_id: str, seen: int) -> int:
    """Count one more answer or skip, from the number the caller saw.

    Conditional on that number: two writes that both saw 4 leave the
    session at 5, not 6, and the next write from either tab is then
    checked against a number only one of them holds.
    """
    table(SESSIONS).update(
        {"version": int(seen) + 1},
        {"id": f"eq.{session_id}", "user_id": f"eq.{user_id}",
         "version": f"eq.{int(seen)}"})
    return int(seen) + 1


@runs_as_service
def update_session(session_id: str, *, user_id: str,
                   only_if_status: tuple[str, ...] | None = None,
                   **fields) -> None:
    """Patch a session's plaintext columns.

    Deliberately refuses the encrypted one: `plan_json` is written once, at
    creation, and a patch path for it would need a bind the caller does not
    have. Changing a plan means a new session.

    `only_if_status` makes the patch conditional on the status the row has
    NOW, in the same statement. Generation runs beside the student: it
    marks a session `ready` while they may already have pressed Start, and
    a write that did not check would walk an `in_progress` session back.
    """
    if "plan_json" in fields or "plan" in fields:
        raise ValueError("plan_json is written once, at creation")
    if "draft_json" in fields or "draft" in fields:
        raise ValueError("a draft is sealed: use save_draft")
    if not fields:
        return
    unknown = sorted(set(fields) - SESSION_PATCH_COLS)
    if unknown:
        raise ValueError(f"not a patchable session column: {', '.join(unknown)}")
    filters = {"id": f"eq.{session_id}", "user_id": f"eq.{user_id}"}
    if only_if_status:
        filters["status"] = f"in.({','.join(only_if_status)})"
    table(SESSIONS).update(fields, filters)


def reopen(session: dict, *, user_id: str, retry_round: bool = False) -> dict:
    """A left (`abandoned`) quiz the student acts on again is theirs to go on
    with (spec §9.2: resumable for seven days), so it goes back to
    `in_progress`, or to `retry` when what they act on is a retry-round
    question. Any other status is returned unchanged. The write is
    conditional on the row still being `abandoned`, so a second tab
    reopening it at the same moment changes nothing twice."""
    if session.get("status") != ABANDONED:
        return session
    fields = {"status": RETRY if retry_round else IN_PROGRESS, "abandoned_at": None}
    update_session(str(session["id"]), user_id=user_id,
                   only_if_status=(ABANDONED,), **fields)
    return {**session, **fields}


@runs_as_service
def resumable_sessions(user_id: str, *, course_id: str | None = None,
                       since_iso: str | None = None, limit: int = 5) -> list[dict]:
    """Spec §9.6: the sessions a student can still walk back into."""
    filters: dict[str, str] = {
        "user_id": f"eq.{user_id}",
        "status": f"in.({','.join(RESUMABLE)})",
    }
    if course_id:
        filters["course_id"] = f"eq.{course_id}"
    if since_iso:
        filters["created_at"] = f"gte.{since_iso}"
    return [_open_title(row) for row in table(SESSIONS).select(
        f"{SESSION_COLS},title", filters=filters, order="created_at.desc", limit=limit
    ) or []]


#: What `GET /history` asks for. `plan_json` is NOT here: it is ciphertext
#: the list has no use for, and a column that is never selected cannot be
#: serialised by mistake. `hub_delta_json` is plaintext (numbers and ids);
#: `title` is sealed and opened by `completed_sessions` before it returns.
HISTORY_COLS = "id,course_id,completed_at,hub_delta_json,title"


@runs_as_service
def completed_sessions(user_id: str, *, course_id: str | None = None,
                       since_iso: str | None = None, limit: int = 20) -> list[dict]:
    """Spec §7: the quizzes a student has finished, newest first.

    Its own read, not `resumable_sessions` with another status: that one
    feeds the Resume card, whose whole point is the sessions that are NOT
    finished, and history was wired to it — so a finished quiz was listed
    nowhere.
    """
    filters: dict[str, str] = {
        "user_id": f"eq.{user_id}",
        "status": f"eq.{COMPLETED}",
    }
    if course_id:
        filters["course_id"] = f"eq.{course_id}"
    if since_iso:
        filters["completed_at"] = f"gte.{since_iso}"
    return [_open_title(row) for row in table(SESSIONS).select(
        HISTORY_COLS, filters=filters, order="completed_at.desc", limit=limit
    ) or []]


# ── items ───────────────────────────────────────────────────────────────────


@runs_as_service
def insert_items(rows: list[dict]) -> None:
    """Write a generated session's items in one statement.

    One insert rather than one per item: a half-written session is the one
    state the render cannot make sense of, and a single statement is atomic
    where a loop is not.
    """
    if rows:
        table(ITEMS).insert(rows)


def item_row(
    item: ItemRow,
    *,
    key: dict,
    hints: list[str],
) -> dict:
    """The row for one item, with its three sealed columns.

    Built here rather than at the call site so no caller can forget the bind
    — a v2 value that is not bound to its own cell opens anywhere
    (finding M13).
    """
    row: dict[str, Any] = {
        "id": item.id,
        "session_id": item.session_id,
        "position": item.position,
        "type": item.type,
        "variant": item.variant,
        "concept_node_id": item.concept_node_id,
        "secondary_concept_ids": list(item.secondary_concept_ids),
        "difficulty": item.difficulty,
        "source_json": item.source,
        "question_hash": item.question_hash,
        "recommended_ms": int(item.recommended_ms),
        "is_prereq_warmup": bool(item.is_prereq_warmup),
        "group_id": item.group_id,
        "group_position": item.group_position,
        "is_returning": bool(item.is_returning),
        "is_spare": bool(item.is_spare),
        "generation_meta": item.generation_meta,
        "blueprint_id": item.blueprint_id,
    }
    row["payload_json"] = encrypt_json(
        item.payload, bind=_bind(ITEMS, "payload_json", row))
    row["key_json"] = encrypt_json(key, bind=_bind(ITEMS, "key_json", row))
    row["hints_json"] = encrypt_json(
        {"hints": list(hints)}, bind=_bind(ITEMS, "hints_json", row))
    return row


@runs_as_service
def session_items(session_id: str, *, spares: bool = False) -> list[dict]:
    """A session's items, in served order, WITHOUT keys or hints.

    The MAIN round by default. §9.3's spares live in the same table and
    are excluded here rather than filtered by every caller: a spare on the
    question list would be a question the student was never meant to see
    in the main round, and "remember to filter" is not a safeguard.
    """
    rows = table(ITEMS).select(
        ITEM_PUBLIC_COLS,
        filters={"session_id": f"eq.{session_id}", "is_spare": f"is.{str(spares).lower()}"},
        order="position",
    ) or []
    for row in rows:
        row["payload"] = decrypt_json_column(
            row.get("payload_json"), bind=_bind(ITEMS, "payload_json", row)) or {}
        row.pop("payload_json", None)
    return rows


#: How many of one concept's newest questions the repeat guard remembers
#: (§6.5 step 4). The writer is shown the same list, so it is a prompt
#: budget as well: about fifteen stems is a few hundred tokens.
RECENT_PER_CONCEPT = 15

#: The one read's ceiling, however many concepts the session has.
RECENT_SCAN_ROWS = 300

#: Not remembered. A diagram of a concept is the same diagram the next
#: time: a drawn one's prompt is a fixed sentence and its chips are the
#: parts' names, so its identity repeats by construction, and refusing it
#: as a repeat would mean a concept is labelled once, ever.
RECENT_SKIPS_TYPES = ("label",)


@runs_as_service
def recent_questions(
    user_id: str,
    concept_node_ids: list[str],
    *,
    per_concept: int = RECENT_PER_CONCEPT,
) -> dict[str, list[tuple[str, str]]]:
    """The questions this student was last given on each concept: for each
    concept id, up to `per_concept` (question_hash, prompt), newest first.

    The student's own, through the session that owns each item (spares a
    student was never shown are left out). Raises what the read raises: the
    caller decides that a repeat is better than no quiz.

    One bounded read for the session's concepts, newest rows first, so a
    concept whose questions are all older than the newest RECENT_SCAN_ROWS
    of its neighbours comes back with fewer than it has. That errs toward a
    repeat, which is what every failure of this guard does.
    """
    wanted = [c for c in dict.fromkeys(concept_node_ids) if c]
    if not user_id or not wanted:
        return {}
    found: dict[str, list[tuple[str, str]]] = {}
    for part in _chunks(wanted):
        rows = table(ITEMS).select(
            "id,concept_node_id,question_hash,payload_json,created_at,"
            "quiz_v2_sessions!inner(user_id)",
            filters={
                "quiz_v2_sessions.user_id": f"eq.{user_id}",
                "concept_node_id": f"in.({','.join(pg_quote_value(c) for c in part)})",
                "type": f"not.in.({','.join(RECENT_SKIPS_TYPES)})",
                "is_spare": "is.false",
                "question_hash": "not.is.null",
            },
            order="created_at.desc,id.desc",
            limit=RECENT_SCAN_ROWS,
        ) or []
        for row in rows:
            kept = found.setdefault(str(row["concept_node_id"]), [])
            qhash = str(row["question_hash"])
            if len(kept) >= per_concept or any(qhash == h for h, _ in kept):
                continue
            payload = decrypt_json_column(
                row.get("payload_json"), bind=_bind(ITEMS, "payload_json", row)) or {}
            kept.append((qhash, str(payload.get("prompt") or "").strip()))
    return found


@runs_as_service
def item_positions(session_id: str) -> list[dict]:
    """Which of a session's main-round questions exist, in served order.

    Ids and positions only — no payload is read, so nothing is decrypted.
    It is what a generation's follower polls, several times a second.
    """
    return table(ITEMS).select(
        "id,position",
        filters={"session_id": f"eq.{session_id}", "is_spare": "is.false"},
        order="position",
    ) or []


@runs_as_service
def last_position(session_id: str) -> int:
    """The highest position any of a session's main-round rows holds; -1
    for a session with none.

    Spares are not counted. They sit in a range of their own
    (`spares.SPARE_POSITION_BASE`), and "the end" for a skipped question is
    the end of the questions the student is being asked.
    """
    rows = table(ITEMS).select(
        "position",
        filters={"session_id": f"eq.{session_id}", "is_spare": "is.false"},
        order="position.desc", limit=1,
    ) or []
    return int(rows[0]["position"]) if rows else -1


@runs_as_service
def get_item(item_id: str, *, user_id: str) -> dict | None:
    """One item and its session, scoped to the owner.

    Two reads rather than a PostgREST embed: the ownership test belongs to
    the session, and reading the session separately means the item read
    cannot be the thing that decides who may see it.
    """
    rows = table(ITEMS).select(
        ITEM_PUBLIC_COLS, filters={"id": f"eq.{item_id}"}, limit=1) or []
    if not rows:
        return None
    item = rows[0]
    session = get_session(str(item["session_id"]), user_id=user_id)
    if session is None:
        return None
    item["payload"] = decrypt_json_column(
        item.get("payload_json"), bind=_bind(ITEMS, "payload_json", item)) or {}
    item.pop("payload_json", None)
    item["session"] = session
    return item


@runs_as_service
def item_counts(session_id: str) -> tuple[int, int]:
    """(answered, total) for a session, without decrypting anything.

    `session_items` + `responses_for` would answer this too, and would
    decrypt every payload, every answer and every feedback block to do it —
    twenty AES opens to produce two integers. Telemetry and the leave dialog
    only ever wanted the numbers.
    """
    items = table(ITEMS).select(
        "id", filters={"session_id": f"eq.{session_id}"}) or []
    ids = [str(r["id"]) for r in items if r.get("id")]
    if not ids:
        return 0, 0
    answered = table(RESPONSES).select(
        "item_id", filters={"item_id": f"in.({','.join(ids)})"}) or []
    return len({str(r["item_id"]) for r in answered}), len(ids)


@runs_as_service
def item_keys(item_ids: list[str]) -> dict[str, dict]:
    """Several answer keys in ONE read.

    The history detail reveals every key of a finished session; asking for
    them one at a time is a round trip per question, which on a twenty-item
    session is twenty. Same narrowness as `item_key`: the caller still has
    to have earned them.
    """
    ids = [i for i in dict.fromkeys(item_ids) if i]
    if not ids:
        return {}
    rows = table(ITEMS).select(
        "id,key_json", filters={"id": f"in.({','.join(ids)})"}) or []
    return {
        str(row["id"]): decrypt_json_column(
            row.get("key_json"), bind=_bind(ITEMS, "key_json", row)) or {}
        for row in rows
    }


@runs_as_service
def item_key(item_id: str) -> dict:
    """The answer key — for the grader and the post-answer reveal ONLY.

    Its own function, and a narrow one, so that every caller is visible in a
    grep: "who can see the answer" is a question invariant 6 makes someone
    ask, and it should have a short answer.
    """
    rows = table(ITEMS).select(
        "id,key_json", filters={"id": f"eq.{item_id}"}, limit=1) or []
    if not rows:
        return {}
    return decrypt_json_column(
        rows[0].get("key_json"), bind=_bind(ITEMS, "key_json", rows[0])) or {}


@runs_as_service
def item_hints(item_id: str) -> list[str]:
    """The three hints. Same narrowness, same reason: a hint is a partial
    answer, and H3 is close to the whole one."""
    rows = table(ITEMS).select(
        "id,hints_json", filters={"id": f"eq.{item_id}"}, limit=1) or []
    if not rows:
        return []
    stored = decrypt_json_column(
        rows[0].get("hints_json"), bind=_bind(ITEMS, "hints_json", rows[0])) or {}
    hints = stored.get("hints")
    return [str(h) for h in hints] if isinstance(hints, list) else []


@runs_as_service
def mark_returning(item_id: str, *, position: int) -> None:
    """Spec §9.2: a skipped item comes back once, at the end."""
    table(ITEMS).update(
        {"is_returning": True, "position": position}, {"id": f"eq.{item_id}"})


# ── responses ───────────────────────────────────────────────────────────────


@runs_as_service
def save_response(
    *,
    response_id: str,
    item_id: str,
    round_name: str,
    attempt: int,
    answer: dict,
    outcome: str,
    credit: float,
    wager: str | None,
    hints_used: int,
    time_ms: int,
    grader: str,
    grader_confidence: float | None,
    feedback: dict,
) -> dict | None:
    """Write one graded answer, or None when this attempt already exists.

    The UNIQUE on (item_id, round, attempt) is the idempotency record: two
    taps of Check race, and a check-then-write here would let both through.
    `insert_ignore_duplicates` makes the loser a no-op rather than a 500, and
    the caller reads the stored row back.
    """
    row: dict[str, Any] = {
        "id": response_id,
        "item_id": item_id,
        "round": round_name,
        "attempt": int(attempt),
        "outcome": outcome,
        "credit": float(credit),
        "wager": wager,
        "hints_used": int(hints_used),
        "time_ms": int(time_ms),
        "grader": grader,
        "grader_confidence": grader_confidence,
    }
    row["answer_json"] = encrypt_json(
        answer, bind=_bind(RESPONSES, "answer_json", row))
    row["feedback_json"] = encrypt_json(
        feedback, bind=_bind(RESPONSES, "feedback_json", row))
    written = table(RESPONSES).insert_ignore_duplicates(
        row, on_conflict="item_id,round,attempt")
    return row if written else None


@runs_as_service
def responses_for(item_ids: list[str]) -> dict[str, list[dict]]:
    """Every answer to these items, by item id, oldest first."""
    out: dict[str, list[dict]] = {}
    ids = [i for i in dict.fromkeys(item_ids) if i]
    if not ids:
        return out
    rows = table(RESPONSES).select(
        RESPONSE_COLS,
        filters={"item_id": f"in.({','.join(ids)})"},
        order="answered_at",
    ) or []
    for row in rows:
        row["answer"] = decrypt_json_column(
            row.get("answer_json"), bind=_bind(RESPONSES, "answer_json", row)) or {}
        row["feedback"] = decrypt_json_column(
            row.get("feedback_json"),
            bind=_bind(RESPONSES, "feedback_json", row)) or {}
        row.pop("answer_json", None)
        row.pop("feedback_json", None)
        out.setdefault(str(row["item_id"]), []).append(row)
    return out


#: The outcomes that are an answer with a verdict: a skip is no answer, and
#: an ungraded one has no verdict yet.
GRADED_OUTCOMES = ("correct", "partial", "wrong")


@runs_as_service
def concept_answers(
    user_id: str, concept_node_ids: list[str], *, since: str,
) -> list[dict]:
    """The student's graded answers since ``since`` (ISO) to questions on
    these concepts, oldest first, as ``{session_id, concept_node_id,
    question_hash, outcome, answered_at}``. Plaintext columns only: nothing
    is decrypted (Graph Mode's signals read this, spec 7.4).

    Two paged reads: the student's own items on the concepts, through the
    session that owns each (as ``recent_questions``), written since
    ``since``; then their graded answers since the same moment. A question
    written before the window is left out with its answers: a session is
    taken the day it is made, so that costs only a quiz resumed weeks later.
    """
    wanted = [c for c in dict.fromkeys(concept_node_ids) if c]
    if not user_id or not wanted:
        return []
    items: dict[str, dict] = {}
    for part in _chunks(wanted):
        for row in page_all(
            table(ITEMS),
            "id,session_id,concept_node_id,question_hash,quiz_v2_sessions!inner(user_id)",
            filters={
                "quiz_v2_sessions.user_id": f"eq.{user_id}",
                "concept_node_id": f"in.({','.join(pg_quote_value(c) for c in part)})",
                "is_spare": "is.false",
                "created_at": f"gte.{since}",
            },
            order="id.asc",
        ):
            items[str(row["id"])] = row
    out: list[dict] = []
    for part in _chunks(list(items)):
        for row in page_all(
            table(RESPONSES),
            "id,item_id,outcome,answered_at",
            filters={
                "item_id": f"in.({','.join(pg_quote_value(i) for i in part)})",
                "outcome": f"in.({','.join(GRADED_OUTCOMES)})",
                "answered_at": f"gte.{since}",
            },
            order="answered_at.asc,id.asc",
        ):
            item = items[str(row["item_id"])]
            out.append({
                "session_id": item.get("session_id"),
                "concept_node_id": item.get("concept_node_id"),
                "question_hash": item.get("question_hash") or "",
                "outcome": row.get("outcome"),
                "answered_at": row.get("answered_at"),
            })
    out.sort(key=lambda r: str(r.get("answered_at") or ""))
    return out


# ── events (§3.4) ───────────────────────────────────────────────────────────


@runs_as_service
def log_item_event(
    *,
    session_id: str,
    event_type: str,
    item_id: str | None = None,
    meta: dict | None = None,
) -> None:
    """Record one action. Counts and enums only (invariant 14).

    Never raises: an analytics row is not worth failing a student's answer
    for, and a swallowed write loses a number rather than their work.
    """
    try:
        table(EVENTS).insert({
            "id": new_event_id(),
            "session_id": session_id,
            "item_id": item_id,
            "type": event_type,
            "meta": meta or {},
        })
    except Exception:  # noqa: BLE001 - analytics must not fail an answer
        logger.warning("quiz_v2: could not log %s", event_type, exc_info=True)


@runs_as_service
def max_hint_rung(item_id: str) -> int:
    """The highest hint rung served on this item: 0 when none was.

    Read from the hint events `items.hint` logs, never from the client, so
    the help an answer is graded with (and the Skip lock) is what the
    server actually handed out. A rung implies the ones below it (hint n
    shows hints 1..n), so the highest is the count taken.
    """
    rows = table(EVENTS).select(
        "meta", filters={"item_id": f"eq.{item_id}", "type": "eq.hint"}) or []
    rungs = [int((r.get("meta") or {}).get("rung") or 0) for r in rows]
    return max(rungs, default=0)


@runs_as_service
def settle_ungraded(response_id: str, *, outcome: str, credit: float) -> None:
    """The student's own verdict on an answer no grader could mark, written
    onto that answer's row. In place, not as a new attempt: the table allows
    attempts 1 and 2, and an ungraded SECOND attempt has no third to take.
    Conditional on the row still being ungraded, so it is settled once."""
    table(RESPONSES).update(
        {"outcome": outcome, "credit": float(credit), "grader": "self"},
        {"id": f"eq.{response_id}", "outcome": "eq.ungraded"},
    )


@runs_as_service
def count_item_events(item_id: str, event_type: str) -> int:
    """How many times one action has been recorded on an item.

    The dialogue type's turn cap reads this: a turn is not stored anywhere
    else until the answer is given, so counting the stored answer's turns
    always said none had been spent.
    """
    rows = table(EVENTS).select(
        "id", filters={"item_id": f"eq.{item_id}", "type": f"eq.{event_type}"}) or []
    return len(rows)


__all__ = [
    "ABANDONED",
    "COMPLETED",
    "EVENTS",
    "FAILED",
    "GENERATING",
    "HISTORY_COLS",
    "IN_PROGRESS",
    "ITEMS",
    "ITEM_PUBLIC_COLS",
    "MAIN",
    "MAX_TITLE_CHARS",
    "READY",
    "RESPONSES",
    "RESUMABLE",
    "max_hint_rung",
    "reopen",
    "settle_ungraded",
    "RESUME_DAYS",
    "RETRY",
    "RECENT_PER_CONCEPT",
    "RETRY_ROUND",
    "SESSIONS",
    "STATUSES",
    "TITLE_COL",
    "ItemRow",
    "completed_sessions",
    "create_session",
    "get_item",
    "get_session",
    "insert_items",
    "item_counts",
    "item_hints",
    "item_key",
    "item_keys",
    "item_row",
    "log_item_event",
    "mark_returning",
    "new_event_id",
    "new_item_id",
    "new_response_id",
    "new_session_id",
    "recent_questions",
    "resumable_sessions",
    "responses_for",
    "save_response",
    "session_items",
    "set_title",
    "update_session",
]


# ── practice from your files: the library's reads (spec §6.8) ───────────────
#
# Every function here is scoped through the student's own `user_id`, and the
# source-set tables are service-only, so the opt-out is listed in
# `tests/test_service_scope_allowlist.py` beside `read_set`.

#: PostgREST puts an `in.(…)` list in the URL, so a long one is cut into
#: pieces rather than asked for in one request.
_IN_CHUNK = 40


def _chunks(ids: list[str]):
    for start in range(0, len(ids), _IN_CHUNK):
        yield ids[start:start + _IN_CHUNK]


@runs_as_service
def list_source_sets(user_id: str, *, course_id: str | None = None,
                     limit: int = 12) -> list[dict]:
    """The student's own sets, newest first, with how big each one is.

    Counts only: the rows themselves (and their encrypted summaries) are
    read when a set is opened, not to draw a list.
    """
    filters: dict[str, str] = {"user_id": f"eq.{user_id}"}
    if course_id:
        filters["course_id"] = f"eq.{course_id}"
    sets = table("quiz_v2_source_sets").select(
        "id,course_id,kind,document_ids,status,created_at",
        filters=filters, order="created_at.desc", limit=limit,
    ) or []
    for row in sets:
        rows = table("quiz_v2_blueprints").select(
            "id,points,include", filters={"set_id": f"eq.{row['id']}"}) or []
        row["question_count"] = len(rows)
        row["included_count"] = sum(1 for r in rows if r.get("include", True))
        row["points"] = sum(float(r.get("points") or 0) for r in rows)
    return sets


@runs_as_service
def source_set_context(user_id: str, sets: list[dict], *,
                       with_practice: bool = True) -> dict[str, dict]:
    """What each set was made from, and the practice made from it.

    `titles` are the documents' own names, read only for documents the
    student owns. `practice` is every session whose questions are twins of
    one of the set's blueprint rows, with how far the student got and what
    they earned: the library's "Start", "5/8 so far" and "72%".
    """
    out: dict[str, dict] = {
        str(s["id"]): {"titles": [], "practice": []} for s in sets}
    doc_ids = list(dict.fromkeys(
        str(d) for s in sets for d in (s.get("document_ids") or [])))
    titles: dict[str, str] = {}
    for part in _chunks(doc_ids):
        for row in table("documents").select(
            "id,file_name",
            filters={"id": f"in.({','.join(part)})", "user_id": f"eq.{user_id}"},
        ) or []:
            titles[str(row["id"])] = str(row.get("file_name") or "")
    for s in sets:
        out[str(s["id"])]["titles"] = [
            titles[str(d)] for d in (s.get("document_ids") or []) if str(d) in titles]
        if with_practice:
            out[str(s["id"])]["practice"] = _practice_for(user_id, str(s["id"]))
    return out


def _practice_for(user_id: str, set_id: str) -> list[dict]:
    blueprints = [str(r["id"]) for r in table("quiz_v2_blueprints").select(
        "id", filters={"set_id": f"eq.{set_id}"}) or []]
    items: list[dict] = []
    for part in _chunks(blueprints):
        items += table(ITEMS).select(
            "id,session_id",
            filters={"blueprint_id": f"in.({','.join(part)})",
                     "is_spare": "eq.false"}) or []
    by_session: dict[str, list[str]] = {}
    for item in items:
        by_session.setdefault(str(item["session_id"]), []).append(str(item["id"]))
    if not by_session:
        return []
    sessions = []
    for part in _chunks(list(by_session)):
        sessions += table(SESSIONS).select(
            "id,status,created_at",
            filters={"id": f"in.({','.join(part)})", "user_id": f"eq.{user_id}"}) or []
    practice = []
    for session in sorted(sessions, key=lambda r: str(r.get("created_at"))):
        ids = by_session[str(session["id"])]
        credit: dict[str, float] = {}
        for part in _chunks(ids):
            # Oldest first, so the last answer to an item is the one kept.
            for row in table(RESPONSES).select(
                "item_id,credit,answered_at",
                filters={"item_id": f"in.({','.join(part)})"},
                order="answered_at",
            ) or []:
                credit[str(row["item_id"])] = float(row.get("credit") or 0)
        practice.append({
            "session_id": str(session["id"]),
            "status": session.get("status"),
            "created_at": session.get("created_at"),
            "total": len(ids),
            "answered": len(credit),
            "earned": round(sum(credit.values()), 3),
        })
    return practice
