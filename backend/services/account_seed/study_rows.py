"""The study layer of one seeded course: flashcard decks and saved sets, the
study guide, quiz attempts (finished, open and abandoned) with the digest
each weak concept's quizzes left, and tutor sessions.

Pure (no I/O): each builder appends to ``CourseRows.rows`` in the exact shape
the app's own writer stores, every 🔒 value sealed in its own cell
(``encryption.bind``). The local study layer (``db/local_study_data/``) fills
the same tables the same way; this is the cloud pack's version of it.
"""
from __future__ import annotations

import uuid
from datetime import datetime, time, timedelta, timezone
from typing import TYPE_CHECKING

from learning.bkt import tier_for
from learning.flashcard_fsrs import flashcard_fsrs_update
from models.study_guide import GUIDE_FORMAT
from services.encryption import bind, encrypt_if_present, encrypt_json
from services.quiz.distractors import DIGEST_SCHEMA_VERSION
from services.quiz.identity import question_hash
from services.study_guides import content_from_topics

if TYPE_CHECKING:
    from services.account_seed.context import CourseRows
    from services.account_seed.schema import QuizAttempt, TutorSession

#: Same labels routes/quiz.py stamps on MCQ options (``_OPTION_LABELS``).
_OPTION_LABELS = ("A", "B", "C", "D", "E", "F")


def _new_id() -> str:
    return str(uuid.uuid4())


# ── flashcards ───────────────────────────────────────────────────────────────

#: A card's review state: (times reviewed, last rating, days since). Ratings
#: are the review screen's: 1 forgot, 2 hard, 3 easy. A deck's cards cycle
#: through its concept's tier's states (db/local_study_data/flashcards.py).
_NEW = (0, None, None)
_CARD_STATES = {
    "mastered": ((8, 3, 3), (7, 3, 9), (9, 3, 1), (6, 3, 20), (7, 3, 12)),
    "learning": ((5, 3, 2), (2, 2, 1), (3, 2, 4), _NEW, (4, 2, 15), (2, 3, 0)),
    "struggling": ((2, 1, 0), (1, 2, 1), (3, 1, 2), _NEW, (2, 2, 10), (1, 1, 0)),
    "unexplored": (_NEW,),
}


#: Days between a seeded card's replayed reviews.
_REVIEW_GAP_DAYS = 2


def _schedule(times: int, rating: int, last: datetime) -> dict:
    """A reviewed card's FSRS columns: its reviews replayed through the
    app's own rating update, the last one at ``last``, so the decks' due
    counts and a set's "only due" have dates to read (a mix of due and later)."""
    state: dict = {}
    for n in range(times):
        at = last - timedelta(days=_REVIEW_GAP_DAYS * (times - 1 - n))
        state = {**state, **flashcard_fsrs_update(state, rating, now=at)}
    return {k: state[k] for k in ("fsrs_d", "fsrs_s", "due_at", "reps", "lapses")}


def flashcard_rows(c: CourseRows) -> None:
    """One deck per concept (``topic`` = the concept's name), each card with
    the review state its concept's mastery tier gives it."""
    mastery = {k.name: k.mastery for k in c.course.concepts}
    clock = c.clock
    seen: dict[str, int] = {}
    for i, card in enumerate(c.course.flashcards):
        card_id = _new_id()
        made = clock.moment(clock.in_term(6 + i), 12)
        tier = tier_for(mastery[card.concept]) if card.concept else "unexplored"
        number = seen.get(card.concept or "", 0)
        seen[card.concept or ""] = number + 1
        states = _CARD_STATES[tier]
        times, rating, days = states[(number + i) % len(states)]
        # Every row carries every key: PostgREST inserts a batch on one key set.
        reviewed, schedule = None, {"fsrs_d": None, "fsrs_s": None, "due_at": None,
                                    "reps": 0, "lapses": 0}
        if days is not None:
            at = (clock.minutes_ago(20 + 3 * i) if days == 0
                  else clock.moment(clock.past(days), 21, (7 * i) % 60))
            reviewed = max(made, at).isoformat()
            schedule = _schedule(times, rating, max(made, at))
        c.rows["flashcards"].append({
            "id": card_id,
            "user_id": c.user_id,
            "offering_id": c.offering_id,
            "topic": card.concept or c.name,
            "front": encrypt_if_present(card.front, bind=bind("flashcards", "front", card_id)),
            "back": encrypt_if_present(card.back, bind=bind("flashcards", "back", card_id)),
            "times_reviewed": times,
            "last_rating": rating,
            "last_reviewed_at": reviewed,
            **schedule,
            "created_at": made.isoformat(),
        })


def card_set_rows(c: CourseRows) -> None:
    """The course's saved flashcard sets (plaintext labels; they own no cards)."""
    for card_set in c.course.card_sets:
        saved = c.clock.at(c.clock.past(card_set.days_ago), 15)
        c.rows["flashcard_sets"].append({
            "id": _new_id(),
            "user_id": c.user_id,
            "course_id": c.course_id,
            "name": card_set.name,
            "concepts": list(card_set.concepts),
            "options": {"only_due": card_set.only_due, "shuffle": card_set.shuffle},
            "exam_id": c.assignment_ids[card_set.exam] if card_set.exam else None,
            "created_at": saved,
            "updated_at": saved,
        })


# ── study guide ──────────────────────────────────────────────────────────────


def study_guide_rows(c: CourseRows) -> None:
    """The study guide targets the midterm (exam_id = its assignment). The
    pack holds an overview and topics; they are stored as a format-2 guide,
    made from the course's materials."""
    if c.midterm is None:
        return
    clock = c.clock
    exam_id, exam_title, exam_due = c.midterm
    guide = c.course.study_guide
    # A few days before the exam, never before the term nor in the future.
    generated = min(clock.today, max(clock.term_start, min(clock.today - timedelta(days=1),
                                                           exam_due - timedelta(days=3))))
    content = content_from_topics({
        "exam": exam_title,
        "overview": guide.overview,
        "topics": [t.model_dump() for t in guide.topics],
    })
    guide_id = _new_id()
    c.rows["study_guides"].append({
        "id": guide_id,
        "user_id": c.user_id,
        "offering_id": c.offering_id,
        "exam_id": exam_id,
        "scope_kind": "exam",
        "goal": guide.goal,
        "depth": guide.depth,
        "material_ids": list(c.doc_ids.values()),
        "status": "ready",
        "format": GUIDE_FORMAT,
        "generated_at": clock.at(generated, 17),
        "created_at": clock.at(generated, 17),
        "content": encrypt_json(content.model_dump(mode="json"),
                                bind=bind("study_guides", "content", guide_id)),
    })


# ── quizzes ──────────────────────────────────────────────────────────────────

#: How many questions an unfinished attempt had answered when it was left.
_ANSWERED = {"open": 2, "abandoned": 1}
#: An open attempt on screen now was started this long ago.
_OPEN_MINUTES_AGO = 14


def _wire_question(quiz: QuizAttempt, qi: int) -> dict:
    q = quiz.questions[qi]
    return {
        "id": qi + 1,
        "question": q.question,
        "options": [
            {"label": _OPTION_LABELS[oi], "text": text, "correct": text == q.correct_answer}
            for oi, text in enumerate(q.options)
        ],
        "explanation": q.explanation,
        "concept_tested": quiz.concept,
        "difficulty": quiz.difficulty,
        "question_hash": question_hash(q.question, q.options),
    }


def _chosen(question: dict, right: bool) -> int:
    """The option picked: the right one, or the first wrong one."""
    return next(oi for oi, o in enumerate(question["options"]) if o["correct"] is right)


def _quiz_times(c: CourseRows, quiz: QuizAttempt) -> tuple[datetime, datetime | None]:
    """(started, finished or None)."""
    clock = c.clock
    if quiz.state == "open":
        return clock.minutes_ago(_OPEN_MINUTES_AGO), None
    day = clock.past(quiz.days_ago)
    if quiz.state == "abandoned":
        return datetime.combine(day, time(16, 0), tzinfo=timezone.utc), None
    completed = clock.moment(day, 16)
    return completed - timedelta(minutes=2 * len(quiz.questions) + 2), completed


def _quiz_responses(c: CourseRows, attempt_id: str, quiz: QuizAttempt, wire: list[dict],
                    started: datetime) -> list[tuple[dict, int, bool]]:
    """Write the quiz_responses rows; returns (question, chosen, right) per answer."""
    answered = len(wire) if quiz.state == "done" else _ANSWERED[quiz.state]
    picks = []
    for qi, question in enumerate(wire[:answered]):
        right = qi in quiz.correct
        chosen = _chosen(question, right)
        picks.append((question, chosen, right))
        at = min(c.clock.now, started + timedelta(minutes=2 * qi + 1))
        c.rows["quiz_responses"].append({
            "id": _new_id(),
            "attempt_id": attempt_id,
            "question_index": qi,
            "selected_index": chosen,
            "is_correct": right,
            "time_ms": 25_000 + 7_000 * qi,
            "confidence": None,
            "answered_at": at.isoformat(),
        })
    return picks


def _mastery_step(c: CourseRows, quiz: QuizAttempt, score: int, total: int) -> tuple[float, float]:
    after = next(k.mastery for k in c.course.concepts if k.name == quiz.concept)
    step = 0.06 if score * 2 >= total else -0.04
    return round(min(1.0, max(0.0, after - step)), 4), round(after, 4)


def quiz_rows(c: CourseRows) -> None:
    """Quiz attempts in the wire shape routes/quiz.py stores: finished ones
    scored, an open one resumable (no score, no answers_json yet), an
    abandoned one stamped a day after it started. Then the digests."""
    for quiz in c.course.quizzes:
        attempt_id = _new_id()
        wire = [_wire_question(quiz, qi) for qi in range(len(quiz.questions))]
        started, completed = _quiz_times(c, quiz)
        picks = _quiz_responses(c, attempt_id, quiz, wire, started)
        done = completed is not None
        score, total = sum(right for _, _, right in picks), len(wire)
        before, after = _mastery_step(c, quiz, score, total) if done else (None, None)
        answers = [{"question_id": q["id"], "selected_label": q["options"][chosen]["label"]}
                   for q, chosen, _ in picks] if done else None
        c.rows["quiz_attempts"].append({
            "id": attempt_id,
            "user_id": c.user_id,
            "concept_node_id": c.node_ids[quiz.concept],
            "difficulty": quiz.difficulty,
            "questions_json": encrypt_json(
                wire, bind=bind("quiz_attempts", "questions_json", attempt_id)),
            "answers_json": None if answers is None else encrypt_json(
                answers, bind=bind("quiz_attempts", "answers_json", attempt_id)),
            "score": score if done else None,
            "total": total if done else None,
            "mastery_before": before,
            "mastery_after": after,
            "created_at": started.isoformat(),
            "completed_at": completed.isoformat() if completed else None,
            "abandoned_at": (started + timedelta(hours=25)).isoformat()
            if quiz.state == "abandoned" else None,
        })
        if completed is not None:
            c.activity.append(("quiz_completed", "quiz", attempt_id, completed.date()))
    digest_rows(c)


def _digest(concept: str, missed: list[tuple[QuizAttempt, int]], quizzes: int,
            seen: int) -> dict:
    """A quiz_context digest in the shape `save_quiz_context` stores."""
    weak, mistakes = [], []
    for quiz, qi in missed[:3]:
        q = quiz.questions[qi]
        wrong = next(o for o in q.options if o != q.correct_answer)
        weak.append(q.question)
        mistakes.append(f"Chose “{wrong}” where the answer is “{q.correct_answer}”.")
    share = 1 - len(missed) / max(1, seen)
    return {
        "weak_areas": weak,
        "common_mistakes": mistakes,
        "questions_seen_summary": f"{seen} questions on {concept} across {quizzes} "
                                  f"quiz{'zes' if quizzes != 1 else ''}.",
        "recommended_difficulty": "easy" if share < 0.5 else "medium" if share < 0.8 else "hard",
        "notes": "",
        "schema_version": DIGEST_SCHEMA_VERSION,
    }


def digest_rows(c: CourseRows) -> None:
    """One quiz_context row per concept a finished quiz found weak (a miss)."""
    finished = [q for q in c.course.quizzes if q.state == "done"]
    for concept in dict.fromkeys(q.concept for q in finished):
        mine = [q for q in finished if q.concept == concept]
        missed = [(q, qi) for q in mine for qi in range(len(q.questions)) if qi not in q.correct]
        if not missed:
            continue
        row = {"user_id": c.user_id, "concept_node_id": c.node_ids[concept]}
        last = c.clock.moment(c.clock.past(min(q.days_ago for q in mine)), 16)
        c.rows["quiz_context"].append({
            **row,
            # Bound to the natural key, as save_quiz_context binds it (M13).
            "context_json": encrypt_json(
                _digest(concept, missed, len(mine), sum(len(q.questions) for q in mine)),
                bind=bind("quiz_context", "context_json", row)),
            "updated_at": last.isoformat(),
        })


# ── tutor ────────────────────────────────────────────────────────────────────

#: Minutes after the start each message was sent: a real chat's pauses, so
#: the Study hub's tutor minutes (first to last message) have a length.
_BEATS = (0, 2, 5, 7, 10, 13, 16, 19)
#: A session held today was started this long ago.
_TODAY_MINUTES_AGO = 40


def _tutor_session(c: CourseRows, s: TutorSession, n: int) -> None:
    clock = c.clock
    session_id = _new_id()
    if s.days_ago == 0:
        started = clock.minutes_ago(_TODAY_MINUTES_AGO)
    else:
        started = clock.moment(clock.past(s.days_ago), 19, 10 * n)
    times = [min(clock.now, started + timedelta(minutes=_BEATS[i])) for i in range(len(s.messages))]
    minutes = round((times[-1] - started).total_seconds() / 60)
    summary = {
        # The shape routes/learn.py::_session_summary stores, plus the pack's
        # recap bullets. An open session has no recap yet.
        "concepts_covered": [s.topic],
        "mastery_changes": [],
        "new_connections": [],
        "time_spent_minutes": minutes,
        "recommended_next": [],
        "bullets": list(s.summary_bullets),
    }
    c.rows["sessions"].append({
        "id": session_id,
        "user_id": c.user_id,
        "offering_id": c.offering_id,
        "mode": s.mode,
        "topic": s.topic,
        "summary_json": encrypt_json(summary, bind=bind("sessions", "summary_json", session_id))
        if s.ended else None,
        "started_at": started.isoformat(),
        "ended_at": times[-1].isoformat() if s.ended else None,
    })
    for msg, at in zip(s.messages, times, strict=True):
        c.rows["messages"].append({
            "id": _new_id(),
            "session_id": session_id,
            "role": msg.role,
            "content": encrypt_if_present(
                msg.content, bind=bind("messages", "content", session_id)),
            "created_at": at.isoformat(),
        })
    if s.ended:
        c.activity.append(("session_completed", "session", session_id, started.date()))


def tutor_rows(c: CourseRows) -> None:
    """The course's tutor sessions with their transcripts. The Study hub
    reads tutor time from MESSAGE times (services/study/daily.py)."""
    for n, s in enumerate(c.course.tutor_sessions):
        _tutor_session(c, s, n)
