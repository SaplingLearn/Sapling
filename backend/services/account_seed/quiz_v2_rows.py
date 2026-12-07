"""Quiz v2 rows for one seeded course (docs/design/quiz-v2.md §3).

`seeder.py` calls :func:`quiz_v2_rows` once per course that declares
`Course.quiz_v2`. Pure: no I/O, no model; ids are uuid4 and every time is
relative to the seed day, exactly as the rest of the seeder does it.

**The row shapes are the writer's, not a parallel schema.** An item is built
by `services/quiz_v2/store.py::item_row` (the one function that seals the
three item columns), a session by the columns `store.create_session` names
plus the ones the rest of a session's life fills in (`start`, `complete`,
`abandon`), a response by the row `store.save_response` inserts. The stamped
facts match the real pipeline too: the payload's `concept` and `source` are
overwritten the way `sessions._finish_payload` does, the item's `source_json`
is `grounding.Source.citation()`'s shape, `question_hash` is
`checking.Candidate.hash_of`, and the plan is `sessions.generate`'s.

What a seed cannot honestly do, it does not do: it writes no
`quiz_v2_item_events` (see the note in `seeder.py`: the table's id column is
declared two different ways by two migrations) and no evidence-journal rows
(`apply_graph_update` is the only writer of those).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from typing import TYPE_CHECKING

from learning import bkt
from learning.params import BKT_L0, BKT_MASTERED_MIN_STRONG, BKT_P_MAX
from learning.shown_mastery import shown_mastery
from services import encryption
from services.encryption import encrypt_json
from services.quiz_v2 import catalog, checking, store

if TYPE_CHECKING:
    from services.account_seed.schema import Course, QuizV2SeedItem, QuizV2SeedSession

#: Spec §16.3's `generation_meta.usefulness` for a served item; a spare is
#: the next-best surplus, so it ranks below (`checking.spares_from`).
_USEFULNESS = 0.82
_SPARE_USEFULNESS = 0.71
_WHY_STILL_SHAKY = "This one is still shaky"
_WHY_MATERIAL = "Built from your own materials"
_WHY_GENERAL = "General practice — add notes for questions from your materials"
_WHY_STALE = "It's been a while since you practised this"


@dataclass
class QuizV2Accumulator:
    """What the account-level pieces (the mastery-XP ledger) need from every
    course's quiz v2 state."""

    #: (answered_at ISO, response id, signed xp) per answered row.
    answers: list[tuple[str, str, int]] = field(default_factory=list)
    #: A `LearnerState`-shaped view of every learner_state row written, at seed time.
    states: list["_StateView"] = field(default_factory=list)


@dataclass(frozen=True)
class _StateView:
    p_known: float
    n_strong_unassisted: int
    opps: int


def _retrievability(days: float, stability: float) -> float:
    """FSRS retrievability R(days, S), through the one public door that does
    not import `learning.fsrs` (an importer pinned by
    tests/test_learning_evidence_apply.py): `bkt.decayed_p` decays a belief
    toward the prior along exactly R, so probing it with belief 1.0 reads R
    back. R(S, S) = 0.9 by FSRS's own definition."""
    return (bkt.decayed_p(1.0, days, stability) - BKT_L0) / (1.0 - BKT_L0)


def _at(day: date, hour: int, minute: int = 0, second: int = 0) -> datetime:
    return datetime.combine(day, time(hour, minute, second), tzinfo=timezone.utc)


def _bind(table_name: str, column: str, row: dict):
    return encryption.bind(table_name, column, row)


# ── learner state (what makes a concept "due") ──────────────────────────────


def learner_state_rows(user_id: str, course: Course, node_ids: dict[str, str], *,
                       today: date, acc: QuizV2Accumulator) -> list[dict]:
    """One `learner_state` row per `QuizV2Review`, shaped as `learner_state.state_row`.

    The stored belief is chosen so the belief the app READS at seed time
    (`bkt.decayed_p` along this FSRS stability) equals the concept's
    `graph_nodes.mastery_score` — the graph and the quiz must show one number
    (spec §9.4) — and `fsrs_due_at` is when retrievability crosses the 0.90
    retention target (S days after the last review). A concept is DUE
    (`learner_next.is_due`: that date has passed) exactly when its days since
    review pass its stability.
    """
    assert course.quiz_v2 is not None
    mastery = {c.name: c.mastery for c in course.concepts}
    rows: list[dict] = []
    for review in course.quiz_v2.reviews:
        m = mastery[review.concept]
        retrievability = _retrievability(review.days_since_review, review.stability_days)
        stored = min(BKT_P_MAX, max(0.0, BKT_L0 + (m - BKT_L0) / retrievability))
        n_strong = (BKT_MASTERED_MIN_STRONG if m >= 0.95 else 2 if m >= 0.7
                    else 1 if m >= 0.4 else 0)
        opps = 1 + round(m * 6)
        last = _at(today - timedelta(days=review.days_since_review), 18)
        # The 0.90 retention target is crossed after exactly S days.
        due = last + timedelta(days=review.stability_days)
        rows.append({
            "user_id": user_id,
            "node_id": node_ids[review.concept],
            "p_known": round(stored, 6),
            "n_strong_unassisted": n_strong,
            "streak_unassisted": min(n_strong, 2),
            "max_streak_unassisted": n_strong,
            "opps": opps,
            "fsrs_d": 5.0,
            "fsrs_s": review.stability_days,
            "fsrs_last_review_at": last.isoformat(),
            "fsrs_due_at": due.isoformat(),
            "last_evidence_at": last.isoformat(),
            "updated_at": last.isoformat(),
        })
        acc.states.append(_StateView(
            p_known=BKT_L0 + (round(stored, 6) - BKT_L0) * retrievability,
            n_strong_unassisted=n_strong, opps=opps,
        ))
    return rows


def seeded_mastery_xp(acc: QuizV2Accumulator) -> int:
    """`learning/mastery_xp.mastery_xp` over the seeded states (spec §9.4)."""
    return round(1000 * sum(shown_mastery(s) for s in acc.states))


# ── sessions, items, responses ──────────────────────────────────────────────


def _source(item, doc_ids: dict[str, str]) -> dict:
    """`grounding.Source.citation()`'s shape: no empty keys, `general` bare."""
    if item.source_doc is None:
        return {"kind": "general"}
    cited = {
        "kind": "material",
        "doc_id": doc_ids[item.source_doc],
        "doc_title": item.source_doc,
        "locator": item.source_locator,
        "chunk_ids": [],
    }
    return {k: v for k, v in cited.items() if v is not None}


def _why(concept_mastery: float, source: dict, stale: bool) -> list[str]:
    reasons = []
    if stale:
        reasons.append(_WHY_STALE)
    if concept_mastery < 0.5:
        reasons.append(_WHY_STILL_SHAKY)
    reasons.append(_WHY_MATERIAL if source["kind"] == "material" else _WHY_GENERAL)
    return reasons


def _plan(session: QuizV2SeedSession, node_ids: dict[str, str], main: list[QuizV2SeedItem]) -> dict:
    """`sessions.generate`'s plan_json, for the items this session serves."""
    concepts: list[str] = []
    for entry in main:
        node = node_ids[entry.item.concept]
        if node not in concepts:
            concepts.append(node)
    return {
        "concepts": concepts,
        "mastery": {node_ids[name]: round(value, 4)
                    for name, value in session.mastery_before.items()},
        "length": session.length,
        "preset": session.preset,
        "types": sorted({e.item.type for e in main}),
        "slots": [
            {
                "position": position,
                "concept_node_id": node_ids[e.item.concept],
                "type": e.item.type,
                "difficulty": e.item.difficulty,
                "is_prereq_warmup": False,
                "substituted_from": None,
                "blueprint_id": None,
            }
            for position, e in enumerate(main)
        ],
        "notes": [],
    }


def _item_rows(
    session_id: str,
    entries: list[QuizV2SeedItem],
    *,
    node_ids: dict[str, str],
    doc_ids: dict[str, str],
    mastery: dict[str, float],
    due: set[str],
    created: datetime,
) -> list[tuple[dict, QuizV2SeedItem]]:
    out: list[tuple[dict, QuizV2SeedItem]] = []
    for position, entry in enumerate(entries):
        item = entry.item
        node_id = node_ids[item.concept]
        source = _source(item, doc_ids)
        # `sessions._finish_payload`: the server's facts on a written item.
        payload = {**item.payload, "concept": {"id": node_id, "name": item.concept},
                   "source": dict(source)}
        candidate = checking.Candidate(
            slot=position, type_key=item.type, payload=payload, key=item.key,
            concept_node_id=node_id)
        row = store.item_row(
            store.ItemRow(
                id=store.new_item_id(),
                session_id=session_id,
                position=position,
                type=item.type,
                payload=payload,
                concept_node_id=node_id,
                secondary_concept_ids=[node_ids[c] for c in item.secondary],
                difficulty=item.difficulty,
                variant=item.variant,
                source=source,
                question_hash=candidate.hash_of(),
                recommended_ms=catalog.BY_KEY[item.type].recommended_ms,
                is_returning=entry.returning,
                is_spare=entry.spare,
                generation_meta={
                    "usefulness": _SPARE_USEFULNESS if entry.spare else _USEFULNESS,
                    "gate": "verified",
                    "evidence_eligible": True,
                    "why": _why(mastery[item.concept], source, item.concept in due),
                },
            ),
            key=item.key,
            hints=item.hints,
        )
        row["created_at"] = created.isoformat()
        out.append((row, entry))
    return out


def _response_rows(item_id: str, entry: QuizV2SeedItem, *, clock: datetime,
                   acc: QuizV2Accumulator) -> tuple[list[dict], datetime]:
    """The answers to one item, `store.save_response`'s row, advancing the clock."""
    rows: list[dict] = []
    for r in entry.responses:
        clock = clock + timedelta(seconds=max(r.time_s, 5))
        row = {
            "id": store.new_response_id(),
            "item_id": item_id,
            "round": r.round,
            "attempt": r.attempt,
            "outcome": r.outcome,
            "credit": r.credit,
            "wager": r.wager,
            "hints_used": r.hints_used,
            "time_ms": r.time_s * 1000,
            "grader": r.grader,
            "grader_confidence": r.grader_confidence,
            "xp_delta": r.xp_delta,
            "answered_at": clock.isoformat(),
        }
        row["answer_json"] = encrypt_json(
            r.answer, bind=_bind(store.RESPONSES, "answer_json", row))
        row["feedback_json"] = encrypt_json(
            r.feedback, bind=_bind(store.RESPONSES, "feedback_json", row))
        rows.append(row)
        if r.xp_delta:
            acc.answers.append((row["answered_at"], row["id"], r.xp_delta))
    return rows, clock


def quiz_v2_rows(
    user_id: str,
    course: Course,
    *,
    course_id: str,
    node_ids: dict[str, str],
    doc_ids: dict[str, str],
    today: date,
    rows: dict[str, list[dict]],
    acc: QuizV2Accumulator | None,
) -> None:
    """Append this course's quiz v2 rows to ``rows`` (and the XP inputs to ``acc``).

    ``acc`` is ``None`` for an account that is not getting quiz v2 state
    (`seeder.seed_account`): nothing is written, whatever the pack declares.
    """
    seed = course.quiz_v2
    if seed is None or acc is None:
        return
    rows["learner_state"].extend(
        learner_state_rows(user_id, course, node_ids, today=today, acc=acc))
    mastery = {c.name: c.mastery for c in course.concepts}
    due = {r.concept for r in seed.reviews if r.days_since_review > r.stability_days}
    for session in seed.sessions:
        main = [e for e in session.items if not e.spare]
        session_id = store.new_session_id()
        created = _at(today - timedelta(days=session.days_ago), 15, 0)
        started = created + timedelta(minutes=1)
        pairs = _item_rows(
            session_id, session.items, node_ids=node_ids, doc_ids=doc_ids,
            mastery=mastery, due=due, created=created)
        # Main round first (served order), then the retry round's answers, on
        # one clock, so a retry answer is never older than the main round.
        clock = started
        response_rows: list[dict] = []
        for phase in ("main", "retry"):
            for item_row, entry in pairs:
                if not any(r.round == phase for r in entry.responses):
                    continue
                phase_entry = entry.model_copy(update={
                    "responses": [r for r in entry.responses if r.round == phase]})
                made, clock = _response_rows(
                    str(item_row["id"]), phase_entry, clock=clock, acc=acc)
                response_rows.extend(made)
            clock += timedelta(seconds=30)
        answered = bool(response_rows)
        elapsed_ms = sum(int(r["time_ms"]) for r in response_rows)
        done = session.status == "completed"
        row = {
            "id": session_id,
            "user_id": user_id,
            "course_id": course_id,
            "entry": session.entry,
            "status": session.status,
            "length": session.length,
            "preset": session.preset,
            "types": sorted({e.item.type for e in main}),
            "stopwatch_on": session.stopwatch_on,
            "elapsed_ms": elapsed_ms,
            "budget_ms": sum(catalog.BY_KEY[e.item.type].recommended_ms for e in main),
            "xp_delta": sum(int(r["xp_delta"]) for r in response_rows) if done else None,
            "generation_json": {
                "served": len(main),
                "wanted": catalog.LENGTH_BY_KEY[session.length].items,
                "dropped": {},
                "dropped_by_type": {},
                "concepts": len({e.item.concept for e in main}),
                "gates": {"verified": len(session.items), "practice": 0, "dropped": 0},
            },
            "created_at": created.isoformat(),
            "started_at": started.isoformat() if session.status != "ready" else None,
            "completed_at": (clock.isoformat() if done and answered else
                             (started + timedelta(minutes=10)).isoformat() if done else None),
            "abandoned_at": None,
        }
        row["plan_json"] = encrypt_json(
            _plan(session, node_ids, main), bind=_bind(store.SESSIONS, "plan_json", row))
        rows["quiz_v2_sessions"].append(row)
        rows["quiz_v2_items"].extend(r for r, _ in pairs)
        rows["quiz_v2_item_responses"].extend(response_rows)


def mastery_xp_rows(user_id: str, acc: QuizV2Accumulator) -> tuple[list[dict], int]:
    """`mastery_xp_events` for every answered row, and the total (spec §3.6b).

    The ledger is the writer's: a `baseline` row (what the learner model was
    worth before these answers, as `scripts/backfill_mastery_xp.py` writes
    it), then one `quiz_answer` row per answer keyed on its response id, each
    carrying the running total. The last `total_after` is
    `learning.mastery_xp.mastery_xp` over the seeded learner state, so the
    cache `users.mastery_xp` and the ledger agree.
    """
    total = seeded_mastery_xp(acc)
    answers = sorted(acc.answers)
    baseline = total - sum(delta for _, _, delta in answers)
    if not answers:
        return [], total
    first = datetime.fromisoformat(answers[0][0]) - timedelta(days=1)
    ledger = [{
        "id": f"mxp_{_uuid()}",
        "user_id": user_id,
        "amount": baseline,
        "total_after": baseline,
        "cause": "baseline",
        "source_id": None,
        "idempotency_key": f"baseline:{user_id}",
        "created_at": first.isoformat(),
    }]
    running = baseline
    for answered_at, response_id, delta in answers:
        running += delta
        ledger.append({
            "id": f"mxp_{_uuid()}",
            "user_id": user_id,
            "amount": delta,
            "total_after": running,
            "cause": "quiz_answer",
            "source_id": response_id,
            "idempotency_key": f"quiz_answer:{response_id}",
            "created_at": answered_at,
        })
    if baseline < 0 or any(r["total_after"] < 0 for r in ledger):
        raise ValueError("seeded mastery XP would go below zero")
    return ledger, running


def _uuid() -> str:
    import uuid

    return str(uuid.uuid4())
