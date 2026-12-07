"""
backend/services/quiz/multi.py — one quiz over several concepts (spec 8.7).

Graph Mode's "Circle to quiz" sends 2 to 6 concepts and gets ONE quiz back.
Behind the `quiz_multi_concept` flag: off, a request carrying
`concept_node_ids` answers 404 as if the feature were not deployed.

What is different from a single-concept quiz, and where it lives:

* the request names its concepts in `GenerateQuizBody.concept_node_ids`
  (`requested_concepts`: the flag, then ownership of every id);
* the prompt is assembled per concept (`multi_concept_prompt`), following the
  single-concept legs in `generation.py` with a per-concept share of the same
  budget: the catalog once per course, `chunks_per_concept` chunks each, and
  one shared recently-asked list;
* the agent's output tags each question with its `concept_node_id`
  (`agents.quiz.MultiConceptQuiz`); `resolve_concept` validates the tag
  against the request and the stored question carries it;
* the attempt stores every id in the plaintext `quiz_attempts.concept_node_ids`
  (`concept_node_id` keeps the first), and on submit each question's evidence
  names its OWN concept (`tag_evidence`), written through `apply_graph_update`
  once per course (`write_concept_evidence`); the item gates check each
  question against its own concept (`generation._item_gate`).

A single-concept request never reaches this module.
"""
from __future__ import annotations

import asyncio
import logging
from typing import Any, Callable, NamedTuple, Sequence

from agents.quiz import QuizQuestion
from db.connection import pg_quote_value, table
from models import GenerateQuizBody
from services import events_service, feature_flags, prompt_dimensions
from services.academics import course_offering_ids
from services.exam_proximity import days_until_next_exam, exam_prompt_line
from services.graph_service import apply_graph_update
from services.prompt_safety import neutralize_delimiters
from services.quiz.errors import HTTPException, QuizAPIError, QuizErrorCode
from services.quiz.grounding import (
    _RAG_K,
    _UNKNOWN_MATERIAL,
    CourseMaterial,
    CourseRow,
    QuizPrompt,
    _course_material,
    _course_row,
    _log_rag_uncovered,
)
from services.quiz.identity import normalize_text
from services.quiz.repetition import (
    RECENT_QUESTION_LIMIT,
    RecentQuestion,
    recent_question_identities,
)
from services.quiz.signals import CourseScope, QuizSignals, gather_signals, prompt_parts
from services.request_context import current_request_id

# The same logger name as the rest of the quiz path: an operator filters on it.
logger = logging.getLogger("routes.quiz")

FLAG_KEY = "quiz_multi_concept"


class QuizConcept(NamedTuple):
    """One concept a multi-concept quiz was asked for: an owned `graph_nodes` row."""

    id: str
    name: str
    course_id: str | None = None
    times_studied: Any = None


def _concept(row: dict) -> QuizConcept:
    return QuizConcept(
        id=row["id"],
        name=row.get("concept_name") or "",
        course_id=row.get("course_id") or None,
        times_studied=row.get("times_studied"),
    )


def _concept_not_found() -> QuizAPIError:
    """The single-concept path's 404, word for word."""
    return QuizAPIError(
        status_code=404,
        code=QuizErrorCode.QUIZ_CONCEPT_NOT_FOUND,
        message="We couldn't find that concept in your knowledge graph.",
    )


def _owned_filters(user_id: str, concept_ids: Sequence[str]) -> dict:
    # Quoted: the ids are the client's, and inside `in.(…)` a bare value ends
    # at the first comma or paren.
    quoted = ",".join(pg_quote_value(i) for i in concept_ids)
    return {"id": f"in.({quoted})", "user_id": f"eq.{user_id}"}


async def _flag_on(user_id: str) -> bool:
    """`quiz_multi_concept` for this student, off the event loop. A flag that
    cannot be read is off, as everywhere else."""
    try:
        resolution = await feature_flags.explain_off_loop(FLAG_KEY, user_id)
    except Exception:  # noqa: BLE001 - whatever stopped the read, the answer is off
        logger.warning("quiz_multi_concept flag unreadable; treating as off", exc_info=True)
        return False
    return resolution.variant == "on"


async def requested_concepts(body: GenerateQuizBody) -> list[QuizConcept] | None:
    """The concepts of a multi-concept request, in request order; None for a
    single-concept one.

    404s twice over, in this order: with the flag off for this student (the
    plain "Not found" every flag-gated path answers), and when any id is not a
    concept this student owns (the single-concept path's own error; a
    stranger's node and a missing one are the same answer).
    """
    ids = body.concept_node_ids
    if ids is None:
        return None
    if not await _flag_on(body.user_id):
        raise HTTPException(status_code=404, detail="Not found")
    rows = await table("graph_nodes").aselect(
        "*", filters=_owned_filters(body.user_id, ids),
    )
    by_id = {r["id"]: r for r in rows or []}
    if any(i not in by_id for i in ids):
        raise _concept_not_found()
    return [_concept(by_id[i]) for i in ids]


def shared_course_id(concepts: Sequence[QuizConcept]) -> str | None:
    """The one course every concept belongs to, or None when they span
    several (Graph Mode's map shows every course, so a circle can)."""
    courses = {c.course_id for c in concepts}
    return next(iter(courses)) if len(courses) == 1 else None


# ── Generation: the prompt ───────────────────────────────────────────────────


def chunks_per_concept(n_concepts: int) -> int:
    """Retrieved chunks per concept: the single-concept quiz's `_RAG_K`
    shared out, never fewer than one each. Two concepts get 2 each, six get 1."""
    return max(1, _RAG_K // max(1, n_concepts))


def _label(concept: QuizConcept) -> str:
    """The concept's name as it goes into a prompt: the student's graph text,
    on one line, delimiter-neutralized (#150)."""
    return neutralize_delimiters(" ".join(concept.name.split()))


def routing_clause(concepts: Sequence[QuizConcept]) -> str:
    """Names the target concepts and asks for the per-question tag.

    The `- concept_node_id=<id>: '<name>'` lines are a contract: the
    function-mode quiz handler (agents/function_handlers_e2e.py) reads the ids
    back off them.
    """
    listed = "\n".join(f"- concept_node_id={c.id}: '{_label(c)}'" for c in concepts)
    return (
        f"This is ONE quiz over these {len(concepts)} target concepts:\n"
        f"[TARGET CONCEPTS]\n{listed}\n"
        "Every question tests exactly ONE of them: set that question's "
        "`concept_node_id` to the concept's id, copied exactly from the list, "
        "and its `concept` to that concept's name. Spread the questions across "
        "the listed concepts as evenly as the count allows, and write none on "
        "any other concept (the concept-selection rules in your system prompt "
        "apply only within this list). Follow the workflow in your system "
        "prompt, calling read_recent_quiz_attempts once for each listed "
        "concept_node_id."
    )


def _recent_block(recent: Sequence[RecentQuestion]) -> str:
    """`grounding._do_not_repeat_block`, worded for several concepts."""
    if not recent:
        return ""
    lines = "\n".join(f"- {neutralize_delimiters(r.stem)}" for r in recent)
    return (
        "\n\n[RECENTLY ASKED] This student has already been served the "
        "questions below on these concepts. Do NOT repeat them or trivially "
        "reword them — write new questions that probe the concepts "
        "differently:\n" + lines
    )


def _merge_recent(per_concept: Sequence[Sequence[RecentQuestion]]) -> list[RecentQuestion]:
    """One do-not-repeat list for the quiz: each concept's newest first, taken
    in turn, deduplicated by identity, capped at the single-concept limit."""
    merged: list[RecentQuestion] = []
    seen: set[str] = set()
    for rank in range(max((len(r) for r in per_concept), default=0)):
        for recent in per_concept:
            if rank < len(recent) and recent[rank].question_hash not in seen:
                seen.add(recent[rank].question_hash)
                merged.append(recent[rank])
    return merged[:RECENT_QUESTION_LIMIT]


def _signal_lines(
    concepts: Sequence[QuizConcept], signals: Sequence[QuizSignals],
) -> str:
    """One line of student signals per concept that has any.

    The flashcard and tutor-session counts are per COURSE, so they are said
    once, on the first concept of each course, not once per concept.
    """
    lines: list[str] = []
    courses_said: set[str | None] = set()
    for concept, found in zip(concepts, signals, strict=True):
        if concept.course_id in courses_said:
            found = found._replace(
                flashcards_course_cards=None,
                flashcards_course_reviewed=None,
                flashcards_course_last_review_days=None,
                tutor_course_sessions_14d=None,
            )
        courses_said.add(concept.course_id)
        parts = prompt_parts(found)
        if parts:
            lines.append(f"- '{_label(concept)}': " + "; ".join(parts) + ".")
    if not lines:
        return ""
    return "\nStudent signals per concept:\n" + "\n".join(lines)


def _material_block(concepts: Sequence[QuizConcept], materials: Sequence[CourseMaterial]) -> str:
    return "\n\n".join(
        f"COURSE MATERIAL for '{_label(c)}' (concept_node_id={c.id}):\n\n{m.block}"
        for c, m in zip(concepts, materials, strict=True) if m.block
    )


def _merged_material(materials: Sequence[CourseMaterial], block: str) -> CourseMaterial:
    """The quiz's material as one record, for the prompt-composition capture."""
    chunk_ids = tuple(dict.fromkeys(i for m in materials for i in m.chunk_ids))
    return CourseMaterial(
        block=block,
        chunk_ids=chunk_ids,
        k_chunks=sum(m.chunk_count for m in materials),
        has_catalog=any(m.has_catalog for m in materials),
        resolution_failed=all(m.resolution_failed for m in materials),
        retrieval_failed=any(m.retrieval_failed for m in materials),
        # What the item gates' blind solve reads (A145): every concept's passages.
        passages=tuple(p for m in materials for p in m.passages),
    )


async def _course_scopes(
    course_ids: Sequence[str | None],
) -> dict[str | None, tuple[CourseRow, list[str] | None]]:
    """Each distinct course's row and offerings, read once and concurrently:
    the single-concept path's shared prefix, per course, degrading the same way."""
    rows, offerings = await asyncio.gather(
        asyncio.gather(
            *(asyncio.to_thread(_course_row, cid) for cid in course_ids),
            return_exceptions=True,
        ),
        asyncio.gather(
            *(asyncio.to_thread(course_offering_ids, cid) for cid in course_ids),
            return_exceptions=True,
        ),
    )
    scopes: dict[str | None, tuple[CourseRow, list[str] | None]] = {}
    for cid, row, offering_ids in zip(course_ids, rows, offerings, strict=True):
        if isinstance(row, BaseException):
            logger.warning(
                "quiz: course lookup failed (%s); that course's concepts "
                "generate ungrounded", type(row).__name__, exc_info=row,
            )
            row = CourseRow(failed=True)
        if isinstance(offering_ids, BaseException):
            logger.warning(
                "quiz: offering resolution failed (%s); the offering-scoped "
                "signals report unknown", type(offering_ids).__name__,
                exc_info=offering_ids,
            )
            offering_ids = None
        scopes[cid] = (row, offering_ids)
    return scopes


def _or(value, fallback, what: str):
    """A gathered leg's result, or `fallback` when the leg raised: every leg is
    best-effort context, as in the single-concept gather."""
    if isinstance(value, BaseException):
        logger.warning(
            "quiz: %s failed (%s); generating without it",
            what, type(value).__name__, exc_info=value,
        )
        return fallback
    return value


async def multi_concept_prompt(
    *,
    user_id: str,
    concepts: Sequence[QuizConcept],
    difficulty: str,
    difficulty_clause: str,
    use_shared_context: bool,
    request_id: str,
    question_format: str,
    has_graph: bool | None,
) -> QuizPrompt:
    """The user message for one quiz over `concepts`, and what grounded it.

    `generation._single_concept_prompt`, per concept: material, recently-asked
    and student signals are gathered for each concept (concurrently, each
    best-effort), on a per-concept share of the single-concept budget. What is
    scoped to a COURSE follows the concepts' courses: the catalog block is in
    once per course; exam proximity and the class-misconceptions request apply
    only when every concept is in one course, which is also the only case the
    agent's tools have a course to read.
    """
    n = len(concepts)
    course_ids = list(dict.fromkeys(c.course_id for c in concepts))
    scopes = await _course_scopes(course_ids)
    shared_course = shared_course_id(concepts)
    k = chunks_per_concept(n)
    recent_each = max(1, RECENT_QUESTION_LIMIT // n)

    catalog_carriers: set[str | None] = set()
    legs = []
    for concept in concepts:
        row, offering_ids = scopes[concept.course_id]
        carries_catalog = concept.course_id not in catalog_carriers
        catalog_carriers.add(concept.course_id)
        legs.append(asyncio.to_thread(
            _course_material, concept.course_id, concept.name,
            course=row, user_id=user_id, k=k, include_catalog=carries_catalog,
        ))
        legs.append(asyncio.to_thread(
            recent_question_identities, user_id, concept.id, recent_each,
        ))
        legs.append(asyncio.to_thread(
            gather_signals, user_id, concept.id,
            times_studied=concept.times_studied,
            course_id=concept.course_id,
            concept_name=concept.name,
            scope=CourseScope(
                offering_ids=offering_ids,
                course_name=row.name,
                name_failed=row.failed,
            ),
            has_graph=has_graph,
        ))
    if shared_course:
        legs.append(asyncio.to_thread(
            days_until_next_exam, user_id, shared_course,
            offering_ids=scopes[shared_course][1],
        ))
    results = await asyncio.gather(*legs, return_exceptions=True)

    materials = [
        _or(results[3 * i], _UNKNOWN_MATERIAL, "course-material assembly")
        for i in range(n)
    ]
    recent = _merge_recent([
        _or(results[3 * i + 1], [], "recently-asked read") for i in range(n)
    ])
    signals = [
        _or(results[3 * i + 2], QuizSignals(), "student-signal gather")
        for i in range(n)
    ]
    exam_days_away = (
        _or(results[3 * n], None, "exam-proximity lookup") if shared_course else None
    )

    routing_msg = f"{difficulty_clause} {routing_clause(concepts)}"
    if use_shared_context and shared_course:
        routing_msg += (
            " Also call read_misconceptions_for_course and use those misconceptions "
            "as distractors and probes."
        )
    routing_msg += exam_prompt_line(exam_days_away)
    routing_msg += _signal_lines(concepts, signals)
    for concept, material in zip(concepts, materials, strict=True):
        _log_rag_uncovered(
            material, user_id=user_id, concept_node_id=concept.id,
            request_id=request_id,
        )
    routing_msg += _recent_block(recent)
    routing_msg += (
        f"\nquestion_format: {question_format}. Only generate the requested "
        "format; mixed uses a useful variety.\n"
    )

    block = _material_block(concepts, materials)
    user_message = f"{block}\n\n[GENERATE QUIZ]\n{routing_msg}" if block else routing_msg
    merged = _merged_material(materials, block)
    prompt_dimensions.record(
        blocks=sorted(
            b for b, present in (
                ("catalog", merged.has_catalog),
                ("rag", merged.rag_grounded),
                ("recently_asked", bool(recent)),
                ("misconceptions_requested", use_shared_context and bool(shared_course)),
            ) if present
        ),
        k_chunks=merged.chunk_count,
        material_chars=len(block),
        recent_asked=len(recent),
        routing_chars=len(routing_msg),
        adaptive=difficulty == "adaptive",
        concept_count=n,
    )
    return QuizPrompt(
        user_message=user_message,
        material=merged,
        exam_days_away=exam_days_away,
        material_by_concept={c.id: m for c, m in zip(concepts, materials, strict=True)},
    )


# ── Generation: the per-question tag ─────────────────────────────────────────


def resolve_concept(
    question: QuizQuestion, concepts: Sequence[QuizConcept],
) -> QuizConcept | None:
    """The requested concept this question is tagged with, or None.

    The tag is the agent's `concept_node_id`. One outside the request is
    REPAIRED when the question's `concept` names exactly one requested concept
    (the model wrote the right concept and garbled its id); otherwise there is
    no telling whose mastery the answer should move, and the caller drops the
    question like any other item that breaks the contract.
    """
    tag = str(getattr(question, "concept_node_id", "") or "").strip()
    for concept in concepts:
        if concept.id == tag:
            return concept
    name = normalize_text(question.concept)
    named = [c for c in concepts if name and normalize_text(c.name) == name]
    if len(named) == 1:
        logger.warning(
            "quiz: repaired a question's concept tag from its concept name "
            "(tag_len=%d)", len(tag),
        )
        return named[0]
    logger.warning(
        "quiz: dropping question — concept tag is not one of the %d "
        "requested concepts (tag_len=%d)", len(concepts), len(tag),
    )
    return None


def stamp_concept(wire: dict, concept: QuizConcept | None) -> None:
    """Put the validated tag on a stored question. `concept_tested` takes the
    concept's own name with it, so what the student is shown and what the
    answer moves are the same concept. A single-concept question (None) is
    left exactly as it was."""
    if concept is None:
        return
    wire["concept_node_id"] = concept.id
    wire["concept_tested"] = concept.name


def reservable(question: dict, body: GenerateQuizBody) -> bool:
    """Whether a missed question may be re-served into this request's quiz
    (G5, #537). A stored tag decides whose mastery the answer moves, so a
    tagged question is re-served only into a quiz that asked for its concept:
    a multi-concept quiz takes only questions tagged with one of its concepts,
    and a single-concept quiz takes untagged ones and its own."""
    tag = question.get("concept_node_id")
    if body.concept_node_ids is not None:
        return tag in body.concept_node_ids
    return tag is None or tag == body.concept_node_id


# ── Grading ──────────────────────────────────────────────────────────────────


def attempt_concept_ids(attempt: dict) -> list[str] | None:
    """The concepts of a multi-concept attempt, or None for a single-concept
    one (the column is NULL, or absent on a schema that predates it)."""
    ids = attempt.get("concept_node_ids")
    if not isinstance(ids, list) or len(ids) < 2:
        return None
    return [str(i) for i in ids]


def load_attempt_concepts(user_id: str, concept_ids: Sequence[str] | None) -> dict[str, dict] | None:
    """Every concept of the attempt, owner-scoped, by id (None for a
    single-concept attempt, `concept_ids` None). Refuses with the
    single-concept submit's 404 when any is missing or someone else's: mastery
    is never written to a node this read did not prove the student owns."""
    if not concept_ids:
        return None
    rows = table("graph_nodes").select(
        "id,concept_name,mastery_score,course_id",
        filters=_owned_filters(user_id, concept_ids),
    ) or []
    by_id = {r["id"]: r for r in rows}
    if any(i not in by_id for i in concept_ids):
        raise _concept_not_found()
    return by_id


def question_indexes_by_concept(
    questions: Sequence[dict], concept_ids: Sequence[str],
) -> dict[str, list[int]]:
    """Each concept's question positions. A question with no tag, or one
    outside the attempt's concepts, belongs to none and moves no mastery."""
    wanted = set(concept_ids)
    indexes: dict[str, list[int]] = {}
    for index, question in enumerate(questions):
        tag = question.get("concept_node_id") if isinstance(question, dict) else None
        if tag in wanted:
            indexes.setdefault(tag, []).append(index)
    return indexes


def _normalized_concept(name: Any) -> str:
    # Function-level, as in services/quiz/signals.py: the graph's own
    # normalization, so a change is matched to its concept the way
    # apply_graph_update resolved it.
    from services.graph_service import _normalize_concept

    return _normalize_concept(str(name or ""))


def tag_evidence(
    evidence: list[dict], questions: Sequence[dict], concept_ids: Sequence[str] | None,
) -> list[dict]:
    """Point each question's evidence at the concept the question is tagged
    with (spec 8.7). `evidence[i]` is `questions[i]`'s, as `_quiz_evidence`
    builds it. A question with no tag, or one outside the attempt's concepts,
    gets no node: it moves no mastery (`tagged_only` drops it after the lint
    gate, which reads the two lists in step). A single-concept attempt
    (`concept_ids` None) is returned as it came."""
    if not concept_ids:
        return evidence
    wanted = set(concept_ids)
    for ev, question in zip(evidence, questions, strict=True):
        tag = question.get("concept_node_id") if isinstance(question, dict) else None
        ev["node_id"] = tag if tag in wanted else None
    return evidence


def tagged_only(evidence: list[dict]) -> list[dict]:
    """The evidence that names a concept (every one of a single-concept attempt)."""
    return [ev for ev in evidence if ev.get("node_id")]


class ConceptWrite(NamedTuple):
    """What the graph reported for a multi-concept attempt's evidence."""

    #: Concept node id -> the graph's changes for it, in the order applied.
    changes: dict[str, list[dict]]
    #: The concepts whose course's write failed (#760: logged, never raised).
    failed: frozenset[str] = frozenset()


def all_written(write: ConceptWrite | None) -> bool:
    """Whether the submit's evidence reached the graph: always for a
    single-concept attempt that did not raise (`write` None), else when no
    course's write failed."""
    return write is None or not write.failed


def write_concept_evidence(
    user_id: str,
    quiz_id: str,
    evidence: Sequence[dict],
    *,
    nodes: dict[str, dict],
    defer: Callable[[Callable[[], None]], object] | None,
) -> ConceptWrite:
    """Write a multi-concept attempt's evidence, each one to its own concept.

    The single-concept write (`apply_graph_update` with `evidence`), once per
    course: the graph resolves an evidence's node within one course, and a
    circle can span courses. Best-effort per course, exactly as the
    single-concept write is (#760): the score has already landed, so a failed
    write is logged and emitted and those concepts report their mastery
    unchanged (`ConceptWrite.failed`).
    """
    by_course: dict[str | None, list[dict]] = {}
    for ev in evidence:
        by_course.setdefault(nodes[ev["node_id"]].get("course_id") or None, []).append(ev)
    changes: dict[str, list[dict]] = {}
    failed: set[str] = set()
    for course_id, own in by_course.items():
        ids = list(dict.fromkeys(ev["node_id"] for ev in own))
        try:
            applied = apply_graph_update(
                user_id, {"evidence": own}, course_id=course_id, defer=defer,
            )
        except Exception:
            for concept_id in ids:
                logger.exception(
                    "quiz: mastery update failed after scoring quiz_id=%s concept=%s",
                    quiz_id, concept_id,
                )
                events_service.log_event(
                    "quiz.mastery_write_failed",
                    category="error",
                    user_id=user_id,
                    request_id=current_request_id(),
                    payload={"quiz_id": quiz_id, "concept_node_id": concept_id},
                )
            failed.update(ids)
            continue
        # What the GRAPH wrote (#542 D1). It reports each change under the
        # concept's name, which is unique within the course it was written in.
        by_name = {_normalized_concept(nodes[i].get("concept_name")): i for i in ids}
        for change in applied or []:
            if not isinstance(change, dict) or change.get("after") is None:
                continue
            concept_id = by_name.get(_normalized_concept(change.get("concept")))
            if concept_id:
                changes.setdefault(concept_id, []).append(change)
    return ConceptWrite(changes=changes, failed=frozenset(failed))


def concept_results(
    concept_ids: Sequence[str] | None,
    nodes: dict[str, dict] | None,
    questions: Sequence[dict],
    results: Sequence[dict],
    write: ConceptWrite | None,
    *,
    stored: bool = True,
) -> list[dict] | None:
    """One entry per concept the quiz had a question on, in request order:
    its score out of its OWN questions and where its mastery went. None for a
    single-concept attempt.

    "Before" is the mastery the screens showed (the node's stored score), as
    the single-concept results report it (#866 K19); "after" is the graph's
    last change for the concept, or the same number when nothing was written
    for it (an Exam Twin attempt, a failed write, or no evidence kept).
    `stored` is the submit's own `mastery_written`, used when nothing was
    handed to the writer (`write` None): False only when the submit failed
    before it.
    """
    if not concept_ids or nodes is None:
        return None
    by_concept = question_indexes_by_concept(questions, concept_ids)
    out: list[dict] = []
    for concept_id in concept_ids:
        indexes = by_concept.get(concept_id)
        if not indexes:
            continue
        node = nodes[concept_id]
        before = node["mastery_score"]
        moved = write.changes.get(concept_id) if write is not None else None
        out.append({
            "concept_node_id": concept_id,
            "concept_name": node.get("concept_name"),
            "score": sum(1 for i in indexes if results[i].get("correct")),
            "total": len(indexes),
            "mastery_before": before,
            "mastery_after": moved[-1]["after"] if moved else before,
            "mastery_written": stored if write is None else concept_id not in write.failed,
        })
    return out
