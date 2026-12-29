"""The daily review queue (learning-loop PKG-12; spec §3.2, §5, §6; §13 A16,
A20, A22, A23, A33, A38).

Due flashcards (facts) and due concepts (each mapped to one check item) are
merged, ordered by the DASH rule (`fsrs.order_due`: |R − REVIEW_ORDER_THRESHOLD|
ascending) and cut at the daily budget; the budgeted queue is then put in serve
order by `learning/interleave.serve_order` (§13 A114): a concept confusable with
the one just placed — a prerequisite sibling, or one sharing an open
misconception wrong_key, same course — comes next, anchored on the item this
session graded last (`loop_state["review"]["last_graded"]`), so the order holds
across the per-request rebuild; the set, the budget and every unrelated item's
DASH order are unchanged. A concept's item never comes from the
student's seen/revealed sets or the concept's post-test reserves (A23; both
since A126); when that leaves nothing, only revealed items and the reserves are
excluded; still nothing
→ the concept is counted `unservable`. An item the student reported (spec §13
A113) is excluded in both passes, like a revealed one — even when it is the
item the session has open for its concept (the view carries "open" since
A115), so a refresh moves past it. The interleave only reorders what the
selector chose, so a reported item never comes back as a confusable partner
either: the partner is served with another item, or is `unservable`. At the
tutor hard budget level the route passes `pause_novice=True` and novice-band
concepts are held back (`paused`); flashcards and develop/profic concepts keep
being served (A20). At the grader cap (spec §3.5 STUDENT_DAILY_GRADES) the
route passes `hold_checks=True`: no check can be graded until the cap lifts,
so every due concept is held back (`grading_paused`) and flashcards are served
(#866 K16).

Grading has ONE path per kind. A check item goes through PKG-05's
`grade_answer` (A16, invariant 19) and its one Evidence dict is persisted,
unchanged, by ONE `apply_graph_update` call carrying the review's retention
target; an `unavailable` or `refused` (A33) outcome writes nothing for either
outcome (invariant 28). A flashcard goes through PKG-11's
`flashcard_fsrs_update` (the same helper `rate_card` uses).

Successive relearning (spec §3.2 `SR_INITIAL_CRITERION`, `SR_RELEARN_SESSIONS`)
lives in the review session's `sessions.loop_state` (a `sessions` row with
mode 'review', one per user, course and the student's LOCAL day — #866 K17,
`review_session_id`): `loop_state["sr"][key]` holds
the session counters (`correct`/`target`/`served`) and HANDOFF-02's
`fsrs.SuccessiveRelearning` machine (`relearning`), seeded from the stage
derived off `learner_state.streak_unassisted` / the card's `reps`. Every
loop_state write goes through `loop_state_store.update_loop_state` (A38
06(q) compare-and-set): each mutation re-applies this call's own delta to the
freshly loaded state, and a `LoopStateConflict` propagates (the route answers
409), never a silent loss.

A served item is opened for answering in loop_state["open"][key]; an answer
first takes a claim on it (`claim_item`, PKG-07's grading-claim discipline,
§13 A52), so a double submit is graded and written at most once.

Imported only by the loop (services/loop/reviews.py, the /review/* handlers), behind the loop gate.
"""

from __future__ import annotations

import asyncio
import copy
import logging
import math
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Literal

from pydantic import BaseModel, Field

from agents.tools.check import CheckAnswer, grade_answer  # PKG-05 — the ONLY grading path
from db.connection import pg_quote_value, table
from db.scope import runs_as_service
from learning import fsrs, loop_state_store
from learning.bkt import band, decayed_p
from learning.checks import is_servable, posttest_reserves, select_item
from learning.claim_deadline import within_grade_deadline
from learning.evidence import PREREQ_RELATIONSHIP_TYPE, Evidence
from learning.evidence_transaction import (
    EvidenceTransactionConflict,
    committed_outcome,
    operation_identity,
)
from learning.flashcard_fsrs import flashcard_fsrs_update, fsrs_rating_for  # PKG-11
from learning.interleave import confusable_partners, serve_order  # A114
from learning.loop_state_store import update_loop_state
from learning.misconceptions import (  # PKG-10 (A76, A114); A127's resolution
    open_for,
    recheck_after_release,
    resolvable_keys,
    resolve_after_grade,
)
from learning.params import (
    EDGE_PREREQ_SOURCE_IS_PREREQ,
    FSRS_RETENTION_DEFAULT,
    FSRS_S0_GOOD,
    INTERLEAVE_DEFINITIONAL_DIFFICULTY,
    LOOP_GRADING_CLAIM_STALE_S,
    REVIEW_DAILY_BUDGET_MIN,
    REVIEW_DIFFICULTY_BY_BAND,
    REVIEW_FORMAT_BY_BAND,
    REVIEW_SECONDS_PER_CHECK,
    REVIEW_SECONDS_PER_FLASHCARD,
    SR_INITIAL_CRITERION,
    SR_RELEARN_SESSION_TARGET,
    SR_RELEARN_SESSIONS,
)
from services.academics import offering_course_id, resolve_offering, user_offering_ids_for_course
from services.achievement_service import check_achievements
from services.check_item_service import list_items
from services.varied_practice import familiarity_for  # spec §13 A140
from services.encryption import bind, decrypt_if_present
from services.events_service import log_event
from services.exam_proximity import days_until_next_exam
from services.graph_service import _normalize_concept, apply_graph_update
from services.session_modes import REVIEW_MODE
from services.study import local_date
from services.timestamps import parse_ts

logger = logging.getLogger("sapling.learning.review")

Kind = Literal["flashcard", "check"]
Stage = Literal["acquire", "relearn", "done"]

_ONE_DAY = timedelta(days=1)
_DAILY_BUDGET_S = int(timedelta(minutes=REVIEW_DAILY_BUDGET_MIN).total_seconds())
_REVIEW_TOPIC = "Daily review"
_REVIEW_MODE = REVIEW_MODE
_FLASHCARD_KEY_PREFIX = "fc:"
_KINDS: tuple[Kind, ...] = ("flashcard", "check")
_CARD_COLUMNS = "id,topic,offering_id,fsrs_d,fsrs_s,due_at,reps,lapses,last_rating,last_reviewed_at"
#: What a served / graded card needs besides the queue's columns: the text
#: (serve) and the counter flashcard_fsrs_update advances (grade).
_CARD_ROW_COLUMNS = _CARD_COLUMNS + ",times_reviewed,front,back"
_CONCEPT_COLUMNS = (
    "node_id,p_known,streak_unassisted,fsrs_d,fsrs_s,fsrs_last_review_at,fsrs_due_at,last_evidence_at"
)
#: Node ids per `in.(…)` read (A153): a student back from a long break can have
#: hundreds of concepts due, and one list of them outgrows a proxy's URL limit.
_NODE_READ_BATCH = 100
_PHASE_TO_STAGE: dict[str, Stage] = {
    fsrs.SR_ACQUISITION: "acquire",
    fsrs.SR_RELEARN: "relearn",
    fsrs.SR_DONE: "done",
}


# ── A23 readers (PKG-07) ──────────────────────────────────────────────────────


def seen_hashes(user_id: str) -> set[str]:
    """The student's seen check items (A23). ONE definition: PKG-07's
    `loop_state_store.seen_hashes` (read once per queue build, only when a
    concept is due)."""
    return set(loop_state_store.seen_hashes(user_id))


def revealed_hashes(user_id: str) -> set[str]:
    """The student's revealed check items (A23): PKG-07's
    `loop_state_store.revealed_hashes` (see seen_hashes)."""
    return set(loop_state_store.revealed_hashes(user_id))


def reported_hashes(user_id: str) -> set[str]:
    """The check items the student reported (spec §13 A113): never served to
    them again, in neither pass — `loop_state_store.reported_hashes` (see
    seen_hashes)."""
    return set(loop_state_store.reported_hashes(user_id))


# ── models ────────────────────────────────────────────────────────────────────


class ReviewItem(BaseModel):
    kind: Kind
    id: str  # check item id / flashcard id
    node_id: str | None = None  # checks: the student's graph_nodes.id (A2)
    course_id: str | None = None
    question_hash: str | None = None
    due_at: datetime | None = None
    last_review_at: datetime | None = None
    r: float
    stability: float
    format: Literal["free", "mc_reason"] | None = None
    difficulty: int | None = None
    cost_s: int
    sr_stage: Stage
    sr_target: int
    sr_count: int = 0  # the derivation's input: streak_unassisted / reps (0 after a lapse)
    concept_name: str | None = None
    topic: str | None = None


class ReviewOutcome(BaseModel):
    correct: bool | None = None
    hint: str | None = None
    next_due_at: str | None = None
    rating: int | None = None
    sr: dict = Field(default_factory=dict)
    unavailable: bool = False
    refused: bool = False  # A33: ask for the answer in the student's own words


# ── retention, SR stage, session ──────────────────────────────────────────────


def retention_target(n_scheduled_concepts: int, exam_within_days: int | None) -> float:
    """Spec §3.2 / A7: exam window beats large set beats the default. PKG-02's
    `fsrs.retention_target` owns the rule; this is the review-facing name."""
    return fsrs.retention_target(n_scheduled_concepts, exam_within_days)


def sr_stage_for_concept(streak_unassisted: int) -> tuple[Stage, int]:
    """(stage, this session's target) derived from learner_state.streak_unassisted."""
    if streak_unassisted < SR_INITIAL_CRITERION:
        return "acquire", SR_INITIAL_CRITERION
    if streak_unassisted < SR_INITIAL_CRITERION + SR_RELEARN_SESSIONS:
        return "relearn", SR_RELEARN_SESSION_TARGET
    return "done", SR_RELEARN_SESSION_TARGET


def sr_stage_for_flashcard(reps: int, last_rating: int | None) -> tuple[Stage, int]:
    """(stage, target) from the card's reps; a lapse (legacy rating 1 = forgot)
    restarts acquisition. `reps` never decreases, so a lapse mid-relearn is
    visible only through `last_rating` (HANDOFF-12 Open question)."""
    if reps < SR_INITIAL_CRITERION or last_rating == fsrs.Rating.AGAIN:
        return "acquire", SR_INITIAL_CRITERION
    if reps < SR_INITIAL_CRITERION + SR_RELEARN_SESSIONS:
        return "relearn", SR_RELEARN_SESSION_TARGET
    return "done", SR_RELEARN_SESSION_TARGET


def review_session_id(
    user_id: str, course_id: str | None, now: datetime, *, tz_offset_min: int = 0
) -> str:
    """One review session — and one REVIEW_DAILY_BUDGET_MIN budget — per user,
    course and the student's LOCAL day (#866 K17): `tz_offset_min` is the
    client's JS getTimezoneOffset, the Daily Goal panel's day
    (`services.study.local_date`). In the UTC day the budget reset at 7-8 PM
    on the US east coast. A client that sends no offset (0) keeps the UTC day."""
    day = local_date(now, tz_offset_min).isoformat()
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"sapling:review:{user_id}:{course_id or '-'}:{day}"))


def _session_view(doc: dict | None = None) -> dict:
    """{"sr": …, "review": {"spent_s", "served_hashes", …}, "open": {key: entry}}
    off a stored loop_state — a deep copy, never an alias of the row as read
    (the routes apply their deltas to the view in memory; only
    `_persist_loop_state` writes, and it re-applies them to a fresh load).

    "open" is what the routes read the served items from (§13 A115):
    `/review/next` re-serves the open item on a refresh (`is_open`; never item
    shopping) and `/review/answer` anchors A93's unscanned-marker rule on its
    `served_at` (`_review_posed_at`). A non-object "open" reads as {}."""
    doc = copy.deepcopy(doc or {})
    review_raw = doc.get("review")
    review = review_raw if isinstance(review_raw, dict) else {}
    review.setdefault("spent_s", 0)
    review.setdefault("served_hashes", [])
    opened = doc.get("open")
    return {
        "sr": doc.get("sr") if isinstance(doc.get("sr"), dict) else {},
        "review": review,
        "open": opened if isinstance(opened, dict) else {},
    }


def _read_session(sid: str, user_id: str) -> list[dict]:
    return (
        table("sessions").select(
            "id,user_id,loop_state", filters={"id": f"eq.{sid}", "user_id": f"eq.{user_id}"}
        )
        or []
    )


def load_or_create_review_session(
    user_id: str, course_id: str | None, now: datetime, *, tz_offset_min: int = 0
) -> tuple[str, dict]:
    """(session id, {"sr": …, "review": …}) for today's review session (the
    student's local day, `review_session_id`).

    Insert-if-missing, never upsert (A11), mirroring routes/learn.py's lazy
    insert and its `session.started` event (topic as content=, never payload).
    A concurrent first poll that loses the insert re-reads the winner's row.
    """
    sid = review_session_id(user_id, course_id, now, tz_offset_min=tz_offset_min)
    rows = _read_session(sid, user_id)
    if not rows:
        data: dict[str, Any] = {"id": sid, "user_id": user_id}
        offering_id = resolve_offering(course_id) if course_id else None
        if offering_id:
            data["offering_id"] = offering_id
        data.update({"mode": _REVIEW_MODE, "topic": _REVIEW_TOPIC, "name": _REVIEW_TOPIC})
        try:
            table("sessions").insert(data)
        except Exception:
            rows = _read_session(sid, user_id)
            if not rows:
                raise
        else:
            log_event(  # never session.started: a review session is not a tutor session
                "review.session_started",
                category="usage",
                user_id=user_id,
                payload={"session_id": sid, "offering_id": offering_id},
            )
            return sid, _session_view()
    row = rows[0]
    if row.get("user_id") not in (None, user_id):
        raise PermissionError(f"review session {sid} belongs to another user")
    return sid, _session_view(row.get("loop_state"))


def peek_review_session(
    user_id: str, course_id: str | None, now: datetime, *, tz_offset_min: int = 0
) -> dict:
    """Today's review-session view WITHOUT creating the row (a read-only
    surface such as `/review/summary` never inserts a session)."""
    rows = _read_session(
        review_session_id(user_id, course_id, now, tz_offset_min=tz_offset_min), user_id
    )
    if not rows:
        return _session_view()
    if rows[0].get("user_id") not in (None, user_id):
        raise PermissionError("review session belongs to another user")
    return _session_view(rows[0].get("loop_state"))


@runs_as_service  # spec §13 A148: learner_state is service-only, and Flashcards' rating and the quiz's results block reach this module as the student
def _scheduled_concept_count(user_id: str, course_id: str | None) -> int:
    rows = table("learner_state").select(
        "node_id", filters={"user_id": f"eq.{user_id}", "fsrs_due_at": "not.is.null"}
    )
    node_ids = {r["node_id"] for r in rows or [] if r.get("node_id")}
    if not course_id or not node_ids:
        return len(node_ids)
    nodes = table("graph_nodes").select(
        "id", filters={"user_id": f"eq.{user_id}", "course_id": f"eq.{course_id}"}
    )
    return len(node_ids & {n["id"] for n in nodes or []})


def review_retention(user_id: str, course_id: str | None) -> float:
    """Rule 2: `retention_target` over the course's scheduled concepts and the
    days until its next exam (no exam lookup without a course)."""
    exam = days_until_next_exam(user_id, course_id) if course_id else None
    return retention_target(_scheduled_concept_count(user_id, course_id), exam)


def course_retention(user_id: str, course_id: str | None) -> float:
    """#866 K54: the target an item is scheduled at — its OWN course's (rule 2:
    the exam window and the large set are a course's), whatever scope Study's
    queue is read in (it is read unscoped). An item with no course has neither:
    FSRS_RETENTION_DEFAULT. /review/answer and the Flashcards page's rating
    (loop on) both schedule through it, so one card gets one target."""
    if not course_id:
        return FSRS_RETENTION_DEFAULT
    return review_retention(user_id, course_id)


def card_retention(user_id: str, card_row: dict) -> float:
    """`course_retention` of a `flashcards` row: its offering's course (a
    term-less card has none)."""
    offering = card_row.get("offering_id")
    return course_retention(user_id, offering_course_id(offering) if offering else None)


# ── queue ─────────────────────────────────────────────────────────────────────


def sr_key(item: ReviewItem) -> str:
    """The item's key in loop_state["sr"] and loop_state["open"]: the student's
    node for a concept check, "fc:<card id>" for a flashcard."""
    return item.node_id if item.kind == "check" else _FLASHCARD_KEY_PREFIX + item.id


def _elapsed_days(last: datetime | None, now: datetime) -> float:
    return 0.0 if last is None else max(0.0, (now - last) / _ONE_DAY)


def _retrievability(stability: float, last: datetime | None, now: datetime) -> float:
    """fsrs.item_retrievability over the same mapping _order sorts on."""
    return fsrs.item_retrievability({"fsrs_s": stability, "fsrs_last_review_at": last}, now)


class InvalidStability(ValueError):
    """A stored `fsrs_s` that is not a finite positive number (0, negative, NaN,
    ±inf, non-numeric). The queue skips the row with a WARNING; the answer route
    answers 422. Migration 20260929111535_learning_fsrs_stability_positive
    forbids new ones."""


def _stability(raw: Any) -> float:
    """A row's FSRS stability. `None` (never scheduled) is FSRS_S0_GOOD; a finite
    positive number is itself; anything else raises InvalidStability — a stored 0
    never silently becomes S0."""
    if raw is None:
        return FSRS_S0_GOOD
    if isinstance(raw, bool):
        raise InvalidStability(f"fsrs_s={raw!r}")
    try:
        s = float(raw)
    except (TypeError, ValueError):
        raise InvalidStability(f"fsrs_s={raw!r}") from None
    if not math.isfinite(s) or s <= 0:
        raise InvalidStability(f"fsrs_s={raw!r}")
    return s


def _due_flashcards(user_id: str, course_id: str | None, now: datetime) -> list[ReviewItem]:
    """Cards due now: `due_at` null (never scheduled — it enters the pool at
    S0, elapsed 0) or `due_at <= now`, filtered in SQL. A row with an invalid
    stability is skipped and logged."""
    due_or_new = f"(due_at.is.null,due_at.lte.{now.isoformat()})"
    filters = {"user_id": f"eq.{user_id}", "or": due_or_new}
    rows = table("flashcards").select(_CARD_COLUMNS, filters=filters) or []
    due = []
    for row in rows:
        due_at = parse_ts(row.get("due_at"))
        if due_at is None or due_at <= now:
            due.append(row)
    if course_id and due:  # get_flashcards' rule: term-less cards are never stranded
        offerings = set(user_offering_ids_for_course(user_id, course_id))
        due = [r for r in due if r.get("offering_id") is None or r["offering_id"] in offerings]
    items = []
    for row in due:
        try:
            items.append(item_for_card(row, course_id, now))
        except InvalidStability as exc:
            logger.warning("review: skipped flashcard %s (%s)", row.get("id"), exc)
    return items


def item_for_card(row: dict, course_id: str | None, now: datetime) -> ReviewItem:
    """The ReviewItem of one `flashcards` row — the queue's, and `/review/answer`'s
    (which re-loads the row by id: the client never supplies its state).
    InvalidStability on a bad `fsrs_s`."""
    last = parse_ts(row.get("last_reviewed_at"))
    stability = _stability(row.get("fsrs_s"))
    reps = row.get("reps") or 0
    last_rating = row.get("last_rating")
    stage, target = sr_stage_for_flashcard(reps, last_rating)
    return ReviewItem(
        kind="flashcard",
        id=row["id"],
        course_id=course_id,
        due_at=parse_ts(row.get("due_at")),
        last_review_at=last,
        r=_retrievability(stability, last, now),
        stability=stability,
        cost_s=REVIEW_SECONDS_PER_FLASHCARD,
        sr_stage=stage,
        sr_target=target,
        sr_count=0 if last_rating == fsrs.Rating.AGAIN else reps,
        topic=row.get("topic"),
    )


def load_card(user_id: str, card_id: str) -> dict | None:
    """The student's own `flashcards` row by id (both filters), or None."""
    rows = table("flashcards").select(
        _CARD_ROW_COLUMNS, filters={"id": f"eq.{card_id}", "user_id": f"eq.{user_id}"}
    )
    return rows[0] if rows else None


@runs_as_service  # spec §13 A148: learner_state is service-only, and Flashcards' rating and the quiz's results block reach this module as the student
def item_for_check(user_id: str, check_item, node_id: str, now: datetime) -> ReviewItem:
    """The ReviewItem of a check item answered on `/review/answer`: its SR stage
    and R come from the student's `learner_state` row for `node_id` (resolved
    server-side, A2), never from the client. One read. InvalidStability on a
    bad `fsrs_s`."""
    rows = table("learner_state").select(
        _CONCEPT_COLUMNS, filters={"user_id": f"eq.{user_id}", "node_id": f"eq.{node_id}"}
    )
    row = rows[0] if rows else {}
    last = parse_ts(row.get("fsrs_last_review_at"))
    stability = _stability(row.get("fsrs_s"))
    streak = row.get("streak_unassisted") or 0
    stage, target = sr_stage_for_concept(streak)
    return ReviewItem(
        kind="check",
        id=check_item.id,
        node_id=node_id,
        course_id=check_item.course_id,
        question_hash=check_item.question_hash,
        due_at=parse_ts(row.get("fsrs_due_at")),
        last_review_at=last,
        r=_retrievability(stability, last, now),
        stability=stability,
        format=check_item.format,
        difficulty=check_item.difficulty,
        cost_s=REVIEW_SECONDS_PER_CHECK,
        sr_stage=stage,
        sr_target=target,
        sr_count=streak,
    )


def _formats_for(band_name: str) -> list[str]:
    """The band's format, then the other REVIEW_FORMAT_BY_BAND value (rule 1)."""
    primary = REVIEW_FORMAT_BY_BAND[band_name]
    return [primary, *sorted(set(REVIEW_FORMAT_BY_BAND.values()) - {primary})]


def _pick_item(
    pool, band_name: str, strict: set[str], fallback: set[str], familiarity: dict | None = None
):
    """Rule 1 / A23: the strict exclusions in every format first; only when
    that finds nothing, the fallback exclusions. select_item itself falls back
    to the nearest difficulty and never returns an item without a final answer
    (A34). `familiarity` (spec §13 A140): select_item's
    cue-familiarity tie-break, after its difficulty and quality keys."""
    difficulty = REVIEW_DIFFICULTY_BY_BAND[band_name]
    for exclude in (strict, fallback):
        for fmt in _formats_for(band_name):
            if familiarity is None:
                item = select_item(pool, format=fmt, difficulty=difficulty, exclude_hashes=exclude)
            else:
                item = select_item(
                    pool,
                    format=fmt,
                    difficulty=difficulty,
                    exclude_hashes=exclude,
                    familiarity=familiarity,
                )
            if item is not None:
                return item
    return None


@dataclass
class _Concept:
    """A due concept before its check item is chosen (the item read is deferred
    until the concept is inside the budget)."""

    row: dict
    node: dict
    last_review_at: datetime | None
    stability: float
    band: str


def _pause_check(pause_novice: bool | Callable[[], bool]) -> Callable[[], bool]:
    """`pause_novice` as a once-evaluated thunk: the route passes a callable, so
    the tutor-budget read happens only when a novice concept is actually due."""
    if not callable(pause_novice):
        return lambda: bool(pause_novice)
    cache: list[bool] = []

    def read() -> bool:
        if not cache:
            cache.append(bool(pause_novice()))
        return cache[0]

    return read


@runs_as_service  # spec §13 A148: learner_state is service-only, and Flashcards' rating and the quiz's results block reach this module as the student
def _due_concepts(
    user_id: str,
    course_id: str | None,
    now: datetime,
    *,
    pause: Callable[[], bool],
    stats: dict,
    hold: Callable[[], bool] = lambda: False,
) -> list[_Concept]:
    rows = table("learner_state").select(
        _CONCEPT_COLUMNS,
        filters={"user_id": f"eq.{user_id}", "fsrs_due_at": f"lte.{now.isoformat()}"},
    )
    rows = [r for r in rows or [] if r.get("fsrs_due_at") is not None]
    if not rows:
        return []
    ids = [r["node_id"] for r in rows]
    nodes: list[dict] = []
    for start in range(0, len(ids), _NODE_READ_BATCH):
        batch = ",".join(ids[start : start + _NODE_READ_BATCH])
        nodes += table("graph_nodes").select(
            "id,course_id,concept_name", filters={"user_id": f"eq.{user_id}", "id": f"in.({batch})"}
        ) or []
    by_id = {n["id"]: n for n in nodes if course_id is None or n.get("course_id") == course_id}
    due = [(row, by_id[row["node_id"]]) for row in rows if row["node_id"] in by_id]
    if due and hold():  # #866 K16: the grader cap — no check can be graded until it lifts
        stats["grading_paused"] += len(due)
        logger.info("review: %d due concept(s) held at the grader cap", len(due))
        return []
    concepts = []
    for row, node in due:
        try:
            stability = _stability(row.get("fsrs_s"))
        except InvalidStability as exc:
            logger.warning("review: skipped concept node=%s (%s)", node["id"], exc)
            continue
        last = parse_ts(row.get("fsrs_last_review_at"))
        # A153: belief decays from the last evidence, as learner_state's read decays
        # it. An assisted answer is evidence but no FSRS review, so counting from the
        # last review read a lower band here than the tutor and the plan used.
        seen_at = parse_ts(row.get("last_evidence_at")) or last
        band_name = band(decayed_p(row.get("p_known") or 0.0, _elapsed_days(seen_at, now), stability))
        if band_name == "novice" and pause():  # A20: before any item read
            stats["paused"] += 1
            logger.info("review: paused novice concept node=%s (tutor hard level)", node["id"])
            continue
        concepts.append(_Concept(row, node, last, stability, band_name))
    return concepts


def open_item_ids(loop_state: dict | None, now: datetime) -> dict[str, str]:
    """{key: item_id} of every served item still awaiting its answer: never
    graded, and not left under a claim older than LOOP_GRADING_CLAIM_STALE_S. The
    queue re-serves exactly these (a refresh never shops for another item)."""
    now_s = now.timestamp()
    out = {}
    for key, entry in ((loop_state or {}).get("open") or {}).items():
        if not isinstance(entry, dict) or entry.get("graded_at") is not None:
            continue
        if entry.get("claim") and not _live_claim(entry, now_s):
            continue
        if entry.get("item_id"):
            out[key] = entry["item_id"]
    return out


def is_open(loop_state: dict | None, item: ReviewItem, now: datetime) -> bool:
    """`item` is the one this session served for its key and it awaits its answer
    (re-serving it writes nothing and emits nothing)."""
    return open_item_ids(loop_state, now).get(sr_key(item)) == item.id


#: The open entry's key recording when the grader could not grade an answer to
#: it (#866 K16: an outage, a run below the confidence floor), written when the
#: claim is given back.
_UNAVAILABLE_KEY = "unavailable_at"


def deferred(loop_state: dict | None, item: ReviewItem, now: datetime) -> bool:
    """#866 K16: `item` is open and its last answer could not be graded."""
    if not is_open(loop_state, item, now):
        return False
    entry = ((loop_state or {}).get("open") or {}).get(sr_key(item)) or {}
    return entry.get(_UNAVAILABLE_KEY) is not None


def try_order(queue: list[ReviewItem], loop_state: dict | None, now: datetime) -> list[ReviewItem]:
    """The order /review/next tries the queue in: the item already open for its
    key first — a refresh never moves on (A70) — then the queue's own order;
    and an open item whose last answer could not be graded (#866 K16) after
    every other item, so an outage or the grader's doubt never pins the queue
    on it. It is still the only item served for its key (no item shopping)."""
    return sorted(queue, key=lambda i: (deferred(loop_state, i, now), not is_open(loop_state, i, now)))


class _Selector:
    """Chooses a due concept's check item (rule 1, A23) — or re-uses the item the
    session already opened for it, while that item is still neither seen (evidence
    from another surface: a review's own answer closes its open entry), revealed
    (a wrong attempt in the tutor loop, an H4 sibling) nor reported (A113). The
    seen/revealed/reported reads happen once, on the first concept that needs an
    item."""

    def __init__(
        self, user_id: str, served_today: set[str], opened: dict[str, str]
    ):
        self.user_id, self.served_today, self.opened = user_id, served_today, opened
        self.history: dict[str, set[str]] = {}

    @runs_as_service  # spec §13 A148: check_items is a service-only course asset, and the quiz's results block reaches this queue as the student
    def item(self, c: _Concept, now: datetime) -> ReviewItem | None:
        node = c.node
        key = _normalize_concept(node.get("concept_name") or "")
        pool = list_items(node["course_id"], key)
        if not self.history:
            self.history["seen"] = set(seen_hashes(self.user_id))
            self.history["revealed"] = set(revealed_hashes(self.user_id))
            self.history["reported"] = set(reported_hashes(self.user_id))
        reported = self.history["reported"]
        answered_elsewhere = self.history["seen"] | self.history["revealed"] | reported
        chosen = None
        open_id = self.opened.get(node["id"])
        if open_id is not None:
            chosen = next(
                (
                    i
                    for i in pool
                    if i.id == open_id
                    and is_servable(i)
                    and i.question_hash not in answered_elsewhere
                ),
                None,
            )
        if chosen is None:
            # A113: a reported item is excluded in both passes, like a revealed
            # one; A23/A126: so are both post-test reserves
            fallback = self.history["revealed"] | reported | posttest_reserves(pool)
            strict = self.served_today | self.history["seen"] | fallback
            # A140: the surfaces this student has met on the concept —
            # served today, seen, revealed, reported (never a reserve)
            met = self.served_today | answered_elsewhere
            familiarity = familiarity_for(node["course_id"], key, met)
            chosen = _pick_item(pool, c.band, strict, fallback, familiarity)
        if chosen is None:
            return None
        streak = c.row.get("streak_unassisted") or 0
        stage, target = sr_stage_for_concept(streak)
        return ReviewItem(
            kind="check",
            id=chosen.id,
            node_id=node["id"],
            course_id=node.get("course_id"),
            question_hash=chosen.question_hash,
            due_at=parse_ts(c.row.get("fsrs_due_at")),
            last_review_at=c.last_review_at,
            r=_retrievability(c.stability, c.last_review_at, now),
            stability=c.stability,
            format=chosen.format,
            difficulty=chosen.difficulty,
            cost_s=REVIEW_SECONDS_PER_CHECK,
            sr_stage=stage,
            sr_target=target,
            sr_count=streak,
            concept_name=node.get("concept_name"),
        )


def _order(entries: list, now: datetime) -> list:
    """fsrs.order_due sorts mappings; wrap each entry (a ReviewItem or a _Concept)
    in the mapping its R comes from."""
    rows = [
        {"fsrs_s": e.stability, "fsrs_last_review_at": e.last_review_at, "entry": e}
        for e in entries
    ]
    return [row["entry"] for row in fsrs.order_due(rows, now)]


def _prerequisite_parents(user_id: str, node_ids: list[str]) -> dict[str, set[str]]:
    """{node: its prerequisite parents} for `node_ids`: ONE graph_edges read,
    oriented by EDGE_PREREQ_SOURCE_IS_PREREQ (the direction PKG-03's propagation
    reads). A failed read is a WARNING and no parents — the queue keeps its DASH
    order; ordering never fails a review."""
    prereq_col, dependent_col = (
        ("source_node_id", "target_node_id")
        if EDGE_PREREQ_SOURCE_IS_PREREQ
        else ("target_node_id", "source_node_id")
    )
    try:
        rows = (
            table("graph_edges").select(
                "source_node_id,target_node_id",
                filters={
                    "user_id": f"eq.{user_id}",
                    "relationship_type": f"eq.{PREREQ_RELATIONSHIP_TYPE}",
                    dependent_col: f"in.({','.join(pg_quote_value(n) for n in node_ids)})",
                },
            )
            or []
        )
    except Exception as exc:  # noqa: BLE001 - prerequisite edges only refine the order; DASH order stands without them
        logger.warning(
            "review: prerequisite edges unread (%s); DASH order kept", type(exc).__name__
        )
        return {}
    parents: dict[str, set[str]] = {}
    for row in rows:
        prereq, dependent = row.get(prereq_col), row.get(dependent_col)
        if prereq and dependent and prereq != dependent:
            parents.setdefault(dependent, set()).add(prereq)
    return parents


def _last_graded(loop_state: dict | None) -> dict:
    """{"key", "course_id"} of the item this session graded last ({} before the
    first grade, or for a malformed entry): the interleave's anchor (A114),
    written by `_apply_grade`."""
    last = ((loop_state or {}).get("review") or {}).get("last_graded")
    ok = isinstance(last, dict) and isinstance(last.get("key"), str) and last["key"]
    return last if ok else {}


def _definitional(difficulty) -> bool:
    """Spec §13 A140 × A114: a recall-or-definition check item (the drafter's
    rubric: difficulty 1)."""
    return difficulty == INTERLEAVE_DEFINITIONAL_DIFFICULTY


def _interleaved(
    user_id: str, queue: list[ReviewItem], loop_state: dict | None
) -> list[ReviewItem]:
    """A114: the budgeted DASH queue in serve order (`interleave.serve_order`),
    anchored on the item this session graded last, so the order survives the
    per-request rebuild. The confusable relation (`interleave.confusable_partners`)
    costs one graph_edges and one misconceptions read, made only when two
    concepts could pair; the set never changes.

    Spec §13 A140: a definitional check item —
    recall or definition, INTERLEAVE_DEFINITIONAL_DIFFICULTY — is treated as
    flashcards always were: it is never pulled forward as a partner and never
    anchors one (the last graded item's difficulty rides `last_graded`). The
    rule is about ITEMS while the confusable relation is about concepts, and
    the item graded last need not be its concept's queue item: so a concept
    whose queue item is definitional leaves every partner set and pulls
    nothing once served, and the first step pulls only after a
    non-definitional anchor (`serve_order`'s `lead`; the same-concept guard
    holds either way)."""
    last = _last_graded(loop_state)
    previous = last.get("key")
    courses = {
        i.node_id: i.course_id
        for i in queue
        if i.kind == "check" and i.node_id and not _definitional(i.difficulty)
    }
    anchors = not _definitional(last.get("difficulty"))
    if previous and not previous.startswith(_FLASHCARD_KEY_PREFIX) and anchors:
        courses.setdefault(previous, last.get("course_id"))
    partners: dict[str, frozenset[str]] = {}
    if len(queue) > 1 and len(courses) > 1:
        nodes = sorted(courses)
        wrong: dict[str, set[str]] = {}
        for row in open_for(user_id, nodes):  # PKG-10's reader: [] on a DB error
            wrong.setdefault(row["node_id"], set()).add(row["wrong_key"])
        partners = confusable_partners(courses, _prerequisite_parents(user_id, nodes), wrong)
    plain = {
        i.node_id for i in queue if i.kind == "check" and i.node_id and _definitional(i.difficulty)
    }
    lead = partners.get(previous, frozenset()) - plain if previous and anchors else frozenset()
    partners = {node: others - plain for node, others in partners.items() if node not in plain}
    order = serve_order([sr_key(i) for i in queue], partners, previous=previous, lead=lead)
    return [queue[i] for i in order]


def remaining_budget_s(loop_state: dict | None) -> int:
    """REVIEW_DAILY_BUDGET_MIN in seconds minus what this session spent."""
    spent = ((loop_state or {}).get("review") or {}).get("spent_s") or 0
    return _DAILY_BUDGET_S - spent


def _target_met(entry: dict | None) -> bool:
    return bool(entry) and entry.get("correct", 0) >= entry.get("target", SR_INITIAL_CRITERION)


def due_queue_with_stats(
    user_id: str,
    course_id: str | None,
    now: datetime,
    *,
    loop_state: dict | None = None,
    pause_novice: bool | Callable[[], bool] = False,
    interleave: bool = True,
    hold_checks: bool | Callable[[], bool] = False,
) -> tuple[list[ReviewItem], dict]:
    """Rule 1. Returns (the ordered, budgeted queue, stats).

    Due cards and due concepts are merged in DASH order and walked once: the
    queue is the longest prefix whose summed `cost_s` fits the remaining daily
    budget (fsrs.budget_select prices every item at one cost; the queue mixes
    checks and cards, so it sums each item's own cost — Deviation). It stops at
    the first item that does not fit, so a cheaper later item never jumps the
    order; a concept's check item is read only while the concept is inside the
    budget, and a concept whose key has an open item re-uses it. The budgeted
    queue is then put in serve order (`_interleaved`, A114) — the same items;
    `interleave=False` (the summary, which reports counts only) skips its reads.
    Spec §13 A140: the pick's cue-familiarity tie-break and the interleave's
    definitional-item rule always apply.
    `hold_checks` (#866 K16): the grader cap is hard, so every due concept is
    held back (read once, only when a concept is due).

    stats = {"due": {"flashcard": n, "check": n}, "new": n, "in_budget": n,
    "unservable": n, "paused": n}: `due` counts everything due this session (a
    concept past the budget is counted without its item read — its
    servability is unknown), `new` the never-rated cards among `due`'s
    flashcards (A74: in the pool, but new cards rather than due reviews —
    #866 K14), `in_budget` the queue, `unservable` the concepts examined that
    had no servable item, `paused` the novice concepts held back (A20),
    `grading_paused` the concepts held at the grader cap (#866 K16)."""
    state = loop_state or {}
    sr = state.get("sr") or {}
    served_today = set((state.get("review") or {}).get("served_hashes") or [])
    stats: dict[str, Any] = {"unservable": 0, "paused": 0, "grading_paused": 0}
    cards = [
        c for c in _due_flashcards(user_id, course_id, now) if not _target_met(sr.get(sr_key(c)))
    ]
    concepts = [
        c
        for c in _due_concepts(
            user_id, course_id, now, pause=_pause_check(pause_novice), stats=stats,
            hold=_pause_check(hold_checks),
        )
        if not _target_met(sr.get(c.node["id"]))
    ]
    selector = _Selector(user_id, served_today, open_item_ids(state, now))
    remaining = remaining_budget_s(state)
    queue: list[ReviewItem] = []
    due = dict.fromkeys(_KINDS, 0)
    spent, full = 0, False
    for entry in _order(cards + concepts, now):
        cost = REVIEW_SECONDS_PER_CHECK if isinstance(entry, _Concept) else entry.cost_s
        full = full or spent + cost > remaining
        if isinstance(entry, _Concept):
            if full:  # past the budget: counted, never read
                due["check"] += 1
                continue
            item = selector.item(entry, now)
            if item is None:
                stats["unservable"] += 1
                logger.info(
                    "review: unservable concept node=%s (no servable item left)",
                    entry.node["id"],
                )
                continue
        else:
            item = entry
        due[item.kind] += 1
        if not full:
            queue.append(item)
            spent += item.cost_s
    stats["due"] = due
    stats["new"] = sum(c.due_at is None for c in cards)  # #866 K14: never rated
    stats["in_budget"] = len(queue)
    if interleave:
        queue = _interleaved(user_id, queue, state)
    return queue, stats


def due_queue(
    user_id: str,
    course_id: str | None,
    now: datetime,
    *,
    loop_state: dict | None = None,
    pause_novice: bool | Callable[[], bool] = False,
) -> list[ReviewItem]:
    return due_queue_with_stats(
        user_id, course_id, now, loop_state=loop_state, pause_novice=pause_novice
    )[0]


def log_served(
    user_id: str, queue: list[ReviewItem], *, retention: float, request_id: str | None
) -> None:
    """`review.served` once per kind present in a built queue (spec §6)."""
    for kind in _KINDS:
        n = sum(i.kind == kind for i in queue)
        if n:
            log_event(
                "review.served",
                category="usage",
                user_id=user_id,
                request_id=request_id,
                payload={
                    "kind": kind,
                    "n": n,
                    "budget_min": REVIEW_DAILY_BUDGET_MIN,
                    "retention_target": retention,
                },
            )


def summary(
    user_id: str,
    course_id: str | None,
    now: datetime,
    *,
    loop_state: dict | None,
    pause_novice: bool | Callable[[], bool] = False,
    retention: float | None = None,
    hold_checks: bool | Callable[[], bool] = False,
) -> dict:
    """The `/review/summary` body (`paused` = novice concepts held back at the
    tutor hard level; `grading_paused` the concepts held at the grader cap
    (#866 K16); `due` everything due today, `new` the never-rated cards among it
    (#866 K14), `in_budget` what today's remaining budget covers)."""
    _, stats = due_queue_with_stats(
        user_id,
        course_id,
        now,
        loop_state=loop_state,
        pause_novice=pause_novice,
        interleave=False,  # counts only: the order is not served here
        hold_checks=hold_checks,
    )
    if retention is None:
        retention = review_retention(user_id, course_id)
    return {
        "due": stats["due"],
        "new": stats.get("new", 0),
        "in_budget": stats["in_budget"],
        "unservable": stats["unservable"],
        "paused": stats["paused"],
        "grading_paused": stats.get("grading_paused", 0),
        "budget_min": REVIEW_DAILY_BUDGET_MIN,
        "remaining_budget_s": remaining_budget_s(loop_state),
        "retention_target": retention,
    }


# ── loop_state deltas (applied in memory AND re-applied by the CAS store) ─────


def _seed_relearning(item: ReviewItem) -> fsrs.SuccessiveRelearning:
    """HANDOFF-02's machine for an item first touched this session, seeded
    from the derived stage: acquisition restarts per session (the criterion is
    met within one session); a relearn item has `sr_count − SR_INITIAL_CRITERION`
    later sessions done; done absorbs."""
    if item.sr_stage == "acquire":
        return fsrs.SuccessiveRelearning()
    if item.sr_stage == "relearn":
        # sessions done so far, below SR_RELEARN_SESSIONS (the last one completes it)
        done = min(max(item.sr_count - SR_INITIAL_CRITERION, 0), SR_RELEARN_SESSIONS - 1)
        phase = fsrs.SR_RELEARN
    else:
        done, phase = SR_RELEARN_SESSIONS, fsrs.SR_DONE
    return fsrs.SuccessiveRelearning(
        phase=phase, correct_in_acquisition=SR_INITIAL_CRITERION, relearn_sessions_done=done
    )


def _entry(doc: dict, item: ReviewItem) -> dict:
    """loop_state["sr"][key], created on first touch; tolerates a partial entry."""
    entry = doc.setdefault("sr", {}).setdefault(sr_key(item), {})
    entry.setdefault("correct", 0)
    entry.setdefault("target", item.sr_target)
    entry.setdefault("served", 0)
    entry.setdefault("stage", item.sr_stage)
    entry.setdefault("relearning", _seed_relearning(item).as_dict())
    return entry


def _sr_view(entry: dict) -> dict:
    return {"stage": entry["stage"], "correct": entry["correct"], "target": entry["target"]}


def _apply_serve(doc: dict, item: ReviewItem, now_s: float | None = None) -> dict:
    entry = _entry(doc, item)
    entry["served"] += 1
    if item.kind == "check" and item.question_hash:
        hashes = doc.setdefault("review", {}).setdefault("served_hashes", [])
        if item.question_hash not in hashes:
            hashes.append(item.question_hash)
    if now_s is not None:
        _open_item(doc, item, now_s)
    return entry


# ── answer claims (PKG-07's grading-claim discipline, spec §13 A52) ───────────
# loop_state["open"][key] = {"item_id", "served_at"[, "claim", "claim_at"][, "graded_at"]}
# (Unix seconds). serve opens the key for the item it served; /review/answer claims
# it by compare-and-set BEFORE grading. A claim is never re-taken: the grade, the ONE
# evidence (or flashcard) write and its record run under it; a path that writes
# nothing releases it; after the write only the record closes it (graded_at), so a
# double submit — sequential or concurrent — never writes twice (409), and a lost
# record keeps the item claimed. Only a later serve reopens the key, and it leaves
# a live claim (younger than LOOP_GRADING_CLAIM_STALE_S) alone.

_NOT_SERVED = "not_served"
_ALREADY_GRADED = "already_graded"


class ReviewClaimRefused(Exception):
    """The answer may not be graded: `reason` is "not_served" (the item is not the
    one this session served for its key) or "already_graded" (graded, or another
    request holds its claim). The route answers 409."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


def _live_claim(entry: dict, now_s: float) -> bool:
    return bool(entry.get("claim")) and (
        now_s - float(entry.get("claim_at") or 0) <= LOOP_GRADING_CLAIM_STALE_S
    )


def _open_item(doc: dict, item: ReviewItem, now_s: float) -> None:
    opened = doc.setdefault("open", {})
    current = opened.get(sr_key(item))
    if isinstance(current, dict) and _live_claim(current, now_s):
        return  # grading in flight: the served item stays the answerable one
    entry = {"item_id": item.id, "served_at": now_s}
    # #866 review (A4 follow-up): re-serving the SAME still-open item after a
    # claim went stale keeps that serving's evidence operation id. A grade whose
    # write lands after its claim's stale age then shares one identity with the
    # re-answer: one commits, the other replays or reads back the earlier
    # commit, so one serving never journals two observations.
    if isinstance(current, dict) and current.get("item_id") == item.id and current.get(_OPERATION_KEY):
        entry[_OPERATION_KEY] = current[_OPERATION_KEY]
    opened[sr_key(item)] = entry


#: The open entry's key holding the evidence operation id of its serving
#: (#866 review A4): minted from the serving's FIRST answer claim and kept when
#: a claim is released, so a check answered again after an ambiguous
#: acknowledgment journals at most one observation (the commit replays or
#: refuses the same identity). A new serving opens a fresh entry, so it gets
#: its own.
_OPERATION_KEY = "operation_id"


def review_operation_id(claim: str) -> str:
    """The evidence operation id a serving's first answer claim gives it."""
    return operation_identity("review", claim)


def claim_item(session_id: str, key: str, item_id: str, claim: str, now: datetime) -> str | None:
    """Take the answer claim on `key` for `item_id` (one compare-and-set write), or
    raise ReviewClaimRefused and write nothing. Returns the serving's evidence
    operation id (`_OPERATION_KEY`; minted from this claim when it is the
    serving's first; a flashcard's entry has none) — None when no row was
    saved."""
    now_s = now.timestamp()

    def take(doc: dict) -> str | None:
        entry = (doc.get("open") or {}).get(key)
        if not isinstance(entry, dict) or entry.get("item_id") != item_id:
            raise ReviewClaimRefused(_NOT_SERVED)
        if entry.get("graded_at") is not None or entry.get("claim"):
            raise ReviewClaimRefused(_ALREADY_GRADED)
        entry["claim"], entry["claim_at"] = claim, now_s
        if key.startswith(_FLASHCARD_KEY_PREFIX):
            return None
        return entry.setdefault(_OPERATION_KEY, review_operation_id(claim))

    return _persist_loop_state(session_id, take)


def drop_reported(session_id: str, item_id: str, now: datetime) -> bool:
    """Spec §13 A113: the student reported the review item `item_id`. Its open
    entry — still unanswered and not under a live answer claim — is dropped in
    one compare-and-set write, so /review/answer refuses it (not served) and
    the next serve opens another item for its key (the queue excludes reported
    items). A graded entry, or one being graded, stays. True when an entry
    went; LoopStateConflict propagates."""
    now_s = now.timestamp()

    def drop(doc: dict) -> bool:
        opened = doc.get("open") or {}
        keys = [
            key
            for key, entry in opened.items()
            if isinstance(entry, dict)
            and entry.get("item_id") == item_id
            and entry.get("graded_at") is None
            and not _live_claim(entry, now_s)
        ]
        for key in keys:
            opened.pop(key)
        return bool(keys)

    return bool(_persist_loop_state(session_id, drop))


def _release_claim(
    session_id: str, key: str, claim: str, *, unavailable_at: float | None = None
) -> None:
    """Give the claim back (nothing was written). `unavailable_at` (#866 K16):
    the grader could not grade it — the open entry records when, so /review/next
    serves the rest of the queue before it (`try_order`)."""

    def release(doc: dict) -> None:
        entry = (doc.get("open") or {}).get(key)
        if isinstance(entry, dict) and entry.get("claim") == claim:
            entry.pop("claim", None)
            entry.pop("claim_at", None)
            if unavailable_at is not None:
                entry[_UNAVAILABLE_KEY] = unavailable_at

    try:
        _persist_loop_state(session_id, release)
    except Exception:  # the claim goes stale; a later serve reopens the key  # noqa: BLE001
        logger.warning("review: answer claim on %s not released", key, exc_info=True)


def _apply_grade(
    doc: dict,
    item: ReviewItem,
    *,
    correct: bool,
    session_id: str,
    retention: float,
    claim: str | None = None,
    now_s: float | None = None,
) -> dict | None:
    """The record of one graded answer. With a `claim`, only while that claim
    holds the item's open entry (else nothing), and it closes the entry.
    Spec §13 A140: the interleave's anchor also records the graded item's
    difficulty, so a definitional anchor pairs nothing."""
    if claim is not None:
        opened = (doc.get("open") or {}).get(sr_key(item))
        if not isinstance(opened, dict) or opened.get("claim") != claim:
            return None
        opened.pop("claim", None)
        opened.pop("claim_at", None)
        opened["graded_at"] = now_s
    entry = _entry(doc, item)
    machine = fsrs.SuccessiveRelearning.from_dict(entry["relearning"])
    if correct:
        entry["correct"] += 1
        machine = machine.advance(True, session_id=session_id)
    else:
        # The session's consecutive count restarts. The item is NOT re-served in
        # this session unless FSRS makes it due again before the day ends (a
        # lapse's short interval can): within-session relearning is not
        # scheduled here (HANDOFF-12 Known gaps).
        entry["correct"] = 0
        if machine.phase == fsrs.SR_ACQUISITION:  # the session criterion is consecutive
            machine = fsrs.SuccessiveRelearning()
    entry["relearning"] = machine.as_dict()
    entry["stage"] = _PHASE_TO_STAGE[machine.phase]
    review = doc.setdefault("review", {})
    review["spent_s"] = (review.get("spent_s") or 0) + item.cost_s
    review["retention"] = retention
    # A114: the interleave's anchor — the next queue build continues from here
    review["last_graded"] = {
        "key": sr_key(item), "course_id": item.course_id, "difficulty": item.difficulty,
    }
    return entry


def _persist_loop_state(session_id: str, apply: Callable[[dict], Any]) -> Any:
    """Re-apply this call's delta to the freshly loaded sessions.loop_state
    (its "sr"/"review" keys ride in LoopState.extra) under compare-and-set.
    Returns what `apply` returned on the SAVED application (None when the row is
    missing). LoopStateConflict propagates."""
    result: list[Any] = [None]

    def mutate(state) -> None:
        result[0] = apply(state.extra)

    if update_loop_state(session_id, mutate) is None:
        logger.warning("review: sessions row %s missing; loop_state not saved", session_id)
        return None
    return result[0]


# ── serve / grade ─────────────────────────────────────────────────────────────


def serve(
    item: ReviewItem,
    *,
    check_item=None,
    card_row: dict | None = None,
    loop_state: dict,
    session_id: str | None = None,
    now: datetime | None = None,
) -> dict:
    """Rule 5: the client payload. A check never carries the reference, final
    answer, rubric, common wrong answers, correct option, canonical answer or
    any option's wrong_key; an mc_reason check carries its STORED options
    (letter + text, stored order; A22). With `session_id` the served counter
    and served hash are persisted too; with `now` the item is opened for
    answering (`claim_item`) — unless it is already the open item for its key
    (`is_open`): a re-serve writes nothing and changes no counter."""
    now_s = now.timestamp() if now is not None else None
    if now is not None and is_open(loop_state, item, now):
        entry = _entry(copy.deepcopy(loop_state), item)
    else:
        entry = _apply_serve(loop_state, item, now_s)
        if session_id is not None:
            _persist_loop_state(session_id, lambda doc: _apply_serve(doc, item, now_s))
    sr = _sr_view(entry)
    if item.kind == "flashcard":
        row = card_row or {}
        return {
            "kind": "flashcard",
            "id": item.id,
            "topic": item.topic,
            "cost_s": item.cost_s,
            "sr": sr,
            "front": decrypt_if_present(row.get("front"), bind=bind("flashcards", "front", item.id)),
            "back": decrypt_if_present(row.get("back"), bind=bind("flashcards", "back", item.id)),
            # #866 K14: a never-rated card is new (A74's pool), not a due review
            **({"new": True} if item.due_at is None else {}),
        }
    payload = {
        "kind": "check",
        "id": item.id,
        "node_id": item.node_id,
        "concept_name": item.concept_name,
        "format": item.format,
        "difficulty": item.difficulty,
        "cost_s": item.cost_s,
        "sr": sr,
        "prompt": check_item.prompt if check_item is not None else None,
    }
    if item.format == "mc_reason" and check_item is not None and check_item.options:
        payload["options"] = [{"letter": o.letter, "text": o.text} for o in check_item.options]
    return payload


@runs_as_service  # spec §13 A148: learner_state is service-only, and Flashcards' rating and the quiz's results block reach this module as the student
def _next_due_for_concept(user_id: str, node_id: str) -> str | None:
    rows = table("learner_state").select(
        "node_id,fsrs_due_at", filters={"user_id": f"eq.{user_id}", "node_id": f"eq.{node_id}"}
    )
    return rows[0].get("fsrs_due_at") if rows else None


def _record(
    user_id: str,
    item: ReviewItem,
    *,
    correct: bool,
    rating: int,
    session_id: str,
    loop_state: dict,
    request_id: str | None,
    retention: float,
    claim: str | None = None,
    now: datetime | None = None,
) -> tuple[dict, bool]:
    """Both kinds, after the grade is written: SR + budget, persisted (under the
    answer claim, which this write closes), then `review.graded` — only when the
    record was saved (a claim no longer held, or a missing row, records nothing
    and emits nothing). Returns (the SR view, whether the record was saved)."""
    entry = _apply_grade(
        loop_state, item, correct=correct, session_id=session_id, retention=retention,
    )
    now_s = now.timestamp() if now is not None else None
    saved = _persist_loop_state(
        session_id,
        lambda doc: _apply_grade(
            doc,
            item,
            correct=correct,
            session_id=session_id,
            retention=retention,
            claim=claim,
            now_s=now_s,
        ),
    )
    if saved is None:
        logger.warning("review: record of %s not saved (claim lost or row missing)", item.id)
        return _sr_view(entry), False
    log_event(
        "review.graded",
        category="usage",
        user_id=user_id,
        request_id=request_id,
        payload={"kind": item.kind, "correct": correct, "rating": rating},
    )
    return _sr_view(entry), True


def _write_flashcard(
    user_id: str,
    item: ReviewItem,
    *,
    rating: int | None,
    now: datetime,
    retention: float,
    card_row: dict | None,
) -> tuple[int, dict]:
    """A self-rated card (legacy 1 forgot / 2 hard / 3 easy) through PKG-11's
    flashcard_fsrs_update at the review's retention target: (FSRS rating, the
    written columns). Never a model call and never graph evidence. A rating
    outside the map raises ValueError before any write (the route answers 422)."""
    fsrs_rating = fsrs_rating_for(rating)
    if card_row is None:
        raise ValueError("a flashcard review needs the card's flashcards row")
    cols = flashcard_fsrs_update(card_row, rating, now=now, retention=retention)
    table("flashcards").update(cols, filters={"id": f"eq.{item.id}", "user_id": f"eq.{user_id}"})
    return fsrs_rating, cols


def _final_outcome(evidence: dict) -> dict:
    """The outcome a written evidence journals ({channel, correct, idk,
    max_rung}, after Evidence's own normalisation: an assisted answer is H1)."""
    ev = Evidence.model_validate(evidence)
    return {"channel": ev.channel, "correct": ev.correct, "idk": ev.idk, "max_rung": ev.max_rung}


def _earlier_commit(user_id: str, item: ReviewItem, evidence: dict) -> dict | None:
    """#866 review A4: the serving's operation id was refused because an earlier
    attempt of this serving committed with another grade (its acknowledgment
    was lost). That committed outcome stands — the journal holds it — so it is
    what the record and the answer use; never a second observation. None when
    no committed observation of this item is found (the refusal is real)."""
    op_id = evidence.get("operation_id")
    committed = committed_outcome(user_id, op_id) if op_id else None
    mine = [row for row in committed or [] if row["node_id"] == item.node_id]
    return mine[0] if len(mine) == 1 else None


def _write_check_evidence(
    user_id: str, item: ReviewItem, evidence: dict, *, retention: float
) -> tuple[dict, bool]:
    """The check's ONE evidence write (off the event loop): `apply_graph_update`
    with the review's retention target. Returns (the outcome that stands, as
    `_final_outcome`; whether it is THIS grade's). A refusal of the serving's
    operation id after an earlier attempt of this serving committed returns
    that committed outcome (`_earlier_commit`, #866 review A4); any other refusal
    propagates."""
    try:
        apply_graph_update(user_id, {"evidence": [evidence]}, course_id=item.course_id, retention=retention)
    except EvidenceTransactionConflict:
        earlier = _earlier_commit(user_id, item, evidence)
        if earlier is None:
            raise
        logger.warning("review: an earlier attempt of this serving committed; its grade stands")
        return earlier, False
    return _final_outcome(evidence), True


def _grade_flashcard(
    user_id: str,
    item: ReviewItem,
    *,
    rating: int | None,
    now: datetime,
    retention: float,
    card_row: dict | None,
) -> tuple[bool, int, str]:
    """A self-rated card's write (no model): (correct, FSRS rating, next due)."""
    fsrs_rating, cols = _write_flashcard(
        user_id, item, rating=rating, now=now, retention=retention, card_row=card_row
    )
    return fsrs_rating != fsrs.Rating.AGAIN, fsrs_rating, cols["due_at"]  # legacy 1 = forgot


def _after_record(
    user_id: str,
    item: ReviewItem,
    *,
    session_id: str,
    request_id: str | None,
    check_item=None,
    resolve: dict | None = None,
) -> None:
    """What follows a SAVED record, off the event loop; each is a diagnosis or a
    reward, never a gate — the graded answer stands whatever happens here.
    A check (spec §13 A127): a correct unassisted answer closes the
    misconceptions its item tests (`resolve`: the evidence and the key the
    student's reason matched; None when this request did not grade it). A
    flashcard: the achievement rate_card dispatches."""
    if item.kind == "check" and resolve is not None:
        try:
            evidence = resolve["evidence"]
            resolve_after_grade(
                user_id,
                item.node_id,
                keys=resolvable_keys(
                    check_item, correct=bool(evidence["correct"]),
                    matched_wrong_key=resolve["matched_wrong_key"],
                ),
                item_id=check_item.id,
                attempt=evidence,
                surface="review",
                session_id=session_id,
                request_id=request_id,
            )
        except Exception:  # noqa: BLE001 - an achievement check never fails a saved grade
            logger.warning("review: misconception resolution unavailable after saved grade")
    if item.kind == "flashcard":  # the same achievement rate_card dispatches
        try:
            check_achievements(user_id, "flashcards_reviewed", {})
        except Exception:
            logger.exception(
                "review: achievement dispatch failed user=%s card=%s", user_id, item.id
            )


async def grade_review(
    user_id: str,
    item: ReviewItem,
    *,
    answer: str | None,
    rating: int | None,
    session_id: str,
    loop_state: dict,
    now: datetime,
    request_id: str | None,
    retention: float,
    check_item=None,
    card_row: dict | None = None,
    selected_option: str | None = None,
    reason: str | None = None,
    confidence: str | None = None,
    deps=None,
    claim: str | None = None,
    operation_id: str | None = None,
    max_rung: int = 0,
    refloor=None,
) -> ReviewOutcome:
    """Rule 6. A check item is graded by grade_answer ONCE (unassisted:
    max_rung 0; a re-check only when it is the next graded item on its concept
    after a release — misconceptions.recheck_after_release, spec §13 A76) and its Evidence persisted by ONE
    apply_graph_update call; unavailable/refused writes nothing. A flashcard
    goes through flashcard_fsrs_update.

    `confidence` (spec §13 A127): the student's stated confidence on a check
    answer, journaled with its evidence (`student_confidence`) for the
    calibration report; the review has no session attempt log, so it feeds no
    §3.3 verdict. After the saved record, a correct unassisted answer closes
    the misconceptions its item tests that were recorded on another item
    (misconceptions.resolve_after_grade, over the FINAL evidence — after the
    help floor).

    `claim` (the route's, from `claim_item`): every path that writes nothing —
    unavailable, refused, an error before the write — releases it; after the
    write only the record closes it. The grade runs inside the claim's
    deadline (learning.claim_deadline): one that outlives it writes nothing.

    `operation_id` (#866 review A4; `claim_item`'s answer, else derived from
    `claim`): the evidence's identity, the same for every answer to one
    serving, so a resubmission after an ambiguous acknowledgment journals at
    most one observation. The returned `rating` is the journaled one (#866 review A6: the
    help floor's rung, never rung 0's).

    #117: every database read and write runs off the event loop (one
    threadpool hop each); only the grader is awaited on the loop."""
    written = False
    outcome = None
    resolve = None
    try:
        if item.kind == "flashcard":
            correct, rating_out, next_due = await asyncio.to_thread(
                _grade_flashcard, user_id, item,
                rating=rating, now=now, retention=retention, card_row=card_row,
            )
            written, hint = True, None
        else:
            if check_item is None or deps is None:
                raise ValueError(
                    "a check review needs the decrypted check_item and the route's deps"
                )
            # spec §13 A76 (fix round 3): a due item right after a release on
            # its concept (a wrong loop answer this morning) is the re-check
            recheck = await asyncio.to_thread(
                recheck_after_release, user_id, item.node_id, loop_state, now=now, item=check_item
            )
            async with within_grade_deadline():
                outcome = await grade_answer(
                    check_item,
                    CheckAnswer(
                        question_hash=check_item.question_hash,
                        answer_text=answer or "",
                        selected_option=selected_option,
                        reason=reason,
                        confidence=confidence,
                    ),
                    deps=deps,
                    node_id=item.node_id,
                    # PKG-14 (A86): a floor when a served teach turn revealed the item
                    **({"max_rung": max_rung} if max_rung else {}),
                    same_session_recheck=recheck,
                )
            if outcome.refused is not None or outcome.unavailable:
                # A33 (refused: never graded, never a skip) and invariant 28
                # (unavailable: nothing for EITHER outcome) — nothing is written.
                # #866 K16: an item the grader could not grade waits behind the
                # rest of the queue; a refusal is the student's to rephrase.
                if claim is not None:
                    await asyncio.to_thread(
                        _release_claim, session_id, sr_key(item), claim,
                        unavailable_at=None if outcome.refused is not None else now.timestamp(),
                    )
                return ReviewOutcome(unavailable=True, refused=outcome.refused is not None)
            evidence = outcome.evidence
            operation = operation_id or (review_operation_id(claim) if claim is not None else None)
            if operation is not None:
                evidence["operation_id"] = operation
            # PKG-14 (A93): the route's help floor, re-read inside the claim right
            # before the write (it raises the Evidence's rung in place)
            if refloor is not None:
                await asyncio.to_thread(refloor, evidence)
            # The one write. deps.pending_evidence is discarded, never flushed:
            # the retention target rides on this call only.
            final, graded_here = await asyncio.to_thread(
                _write_check_evidence, user_id, item, evidence, retention=retention
            )
            written = True
            correct = bool(final["correct"])
            if graded_here:
                hint = outcome.feedback_hint
                resolve = {"evidence": evidence, "matched_wrong_key": outcome.matched_wrong_key}
                if not correct:  # spec §3.3: corrective feedback WITH the answer
                    hint = f"{outcome.feedback_hint}\n\nAnswer: {check_item.reference_answer}"
            else:  # #866 review A4: an earlier attempt's grade stands; this answer's feedback does not
                hint = None if correct else f"Answer: {check_item.reference_answer}"
            # #866 review A6: the rating the journal scheduled — the help floor's rung, never rung 0's
            rating_out = fsrs.rating_for(
                final["channel"], correct, final["max_rung"], idk=final["idk"]
            )
            next_due = await asyncio.to_thread(_next_due_for_concept, user_id, item.node_id)
    except BaseException:
        if claim is not None and not written:  # nothing written: the student may answer again
            await asyncio.to_thread(_release_claim, session_id, sr_key(item), claim)
        raise
    sr, saved = await asyncio.to_thread(
        _record,
        user_id,
        item,
        correct=correct,
        rating=rating_out,
        session_id=session_id,
        loop_state=loop_state,
        request_id=request_id,
        retention=retention,
        claim=claim,
        now=now,
    )
    if saved:
        await asyncio.to_thread(
            _after_record, user_id, item, session_id=session_id, request_id=request_id,
            check_item=check_item, resolve=resolve,
        )
    return ReviewOutcome(correct=correct, hint=hint, next_due_at=next_due, rating=rating_out, sr=sr)
