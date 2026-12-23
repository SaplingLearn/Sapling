"""A planned turn's context (spec §3.4): the course, catalog, retrieval and
graph blocks, the A128 materials notice, and `_prepare_loop_run`.
"""
from __future__ import annotations

from agents import LOOP_LIMITS
from agents.deps import SaplingDeps
from agents.loop_tutor import (
    assemble_turn_message,
    loop_tutor_agent,
    new_nonce,
    tier_run_kwargs,
    variant_run_args,
)
from services import events_service
from services.grounding import course_chunk_coverage
from services.tutor import _get_catalog_chunk, _get_course_info
from services.graph_context import build_graph_context_block
from services.prompt_safety import wrap_untrusted
from services.rag_service import Retrieval, chunks_for_ids, format_rag_context, retrieve_chunks_detailed

from services.loop.constants import (
    _CATALOG_HEADER, _OWN_DESCRIPTION_HEADER, _OWN_DESCRIPTION_LABEL, _SOURCE_HEADER, _SOURCE_LABEL,
)


# ── Context and run assembly ───────────────────────────────────────────────


def _course_blocks(course_id: str, context, out: dict | None) -> tuple[list[str], str | None]:
    """(the course block, the course's chunk partition): the catalog entry of
    a catalog course, or (A typed course has none) the description the
    student wrote, labelled as theirs and inside the untrusted envelope."""
    blocks: list[str] = []
    info = _get_course_info(course_id) if course_id else {}
    # The chunk partition (a typed course's own, never its code); an info
    # without one names the code, which is the catalog course's partition.
    bu_code = info["partition"] if "partition" in info else info.get("course_code")
    if not context.catalog:
        return blocks, bu_code
    catalog = _get_catalog_chunk(bu_code) if bu_code else ""
    if catalog:
        blocks.append(_CATALOG_HEADER + catalog)
    own = wrap_untrusted(info.get("own_description") or "", source=_OWN_DESCRIPTION_LABEL)
    if own:
        blocks.append(_OWN_DESCRIPTION_HEADER + own)
    if blocks and out is not None:
        out["course"] = True  # the activity trail's "Read the course description"
    return blocks, bu_code


def _context_blocks(
    *, user_id: str, course_id: str, user_message: str, context, item, out: dict | None = None
) -> list[str]:
    """Only the blocks `context` (policy.context_policy) asks for, in the legacy
    order, with the legacy builders (routes/learn.py::_prepare_chat_run).

    Spec §13 A128: the course-material retrieval tells a FAILURE from an empty
    result (`retrieve_chunks_detailed`); a failed one sets `out["retrieval"] =
    "failed"` for the turn, and the turn still runs (with no RAG block, as an
    empty result would) — the outage is reported, never blocking. `out` also
    receives what the activity trail shows of the context: `course` (the
    catalog text), `passages`, `concepts` (the graph block's)."""
    blocks, bu_code = _course_blocks(course_id, context, out)
    described, got = bool(blocks), None
    if context.rag_k and bu_code:
        got = retrieve_chunks_detailed(
            user_message, course_id=bu_code, k=context.rag_k, user_id=user_id, feature="tutor"
        )
        if got.failed and out is not None:
            out["retrieval"] = "failed"
        if out is not None and not (got.failed or got.skipped):
            # the activity trail's "Read your course files" (services/tutor_activity.py)
            out.setdefault("passages", []).extend(got.chunks)
        rag = format_rag_context(got.chunks)
        if rag:
            blocks.append(rag)
            # W4.3: course passages reached the prompt — chrome may say so
            # (never invents cites; present only when true).
            if out is not None:
                out["materials_grounded"] = True
    if context.rag_k:
        _log_turn_grounding(got, user_id=user_id, course_id=course_id, bu_code=bu_code, described=described)
    if context.source_chunks and item is not None:
        ids = list(item.source_chunk_ids or [])[: context.source_chunks]
        rows = chunks_for_ids(ids, user_id=user_id) if ids else []
        text = "\n\n".join(r["chunk_text"] for r in rows if r.get("chunk_text"))
        wrapped = wrap_untrusted(text, source=_SOURCE_LABEL)
        if wrapped:
            blocks.append(_SOURCE_HEADER + wrapped)
            if out is not None:
                out["materials_grounded"] = True
                out.setdefault("passages", []).extend(r for r in rows if r.get("chunk_text"))
    if context.graph_block and course_id:
        concepts: list[dict] = []
        graph = build_graph_context_block(user_id, course_id, user_message, kept=concepts)
        if graph:
            blocks.append(graph)
            if out is not None:
                out["concepts"] = concepts  # the activity trail's "Checked what you've mastered"
    return blocks


# ── Whether the turn had course material (#636) ────────────────────────────

#: `category` of a BU catalog row in `course_chunks`: a course description,
#: not course material.
_CATALOG_CATEGORY = "catalog"


def _ungrounded_reason(got: Retrieval | None, material_chunks: int | None) -> str:
    """Why a turn that asked for course passages ran without any. The quiz's
    words (`quiz.rag_uncovered`, services/quiz/grounding.py) where it has one."""
    if got is None:
        return "course_unresolved"
    if got.failed:
        return "retrieval_failed"
    if got.skipped:
        return "retrieval_off"
    if material_chunks is None:
        return "coverage_unknown"
    return "no_match_for_concept" if material_chunks else "no_chunks_for_course"


def _log_turn_grounding(
    got: Retrieval | None, *, user_id: str, course_id: str, bu_code: str | None, described: bool
) -> None:
    """One `learn.turn_grounding` per planned model turn that searches the
    course's material (teach turns and the opener): grounded, ungrounded or
    failed, and why. Telemetry only: the prompt is the same either way.

    The turns that ran grounded are counted too, or the ungrounded ones would
    have no denominator. A turn that does not search (a hint or feedback turn,
    which gets its item's own passages, or one whose material is withheld)
    logs nothing. `got` None: the course has no chunk partition to search.

    A catalog row can rank into the results, but it only describes the course,
    so it neither grounds the turn nor counts as the course having material;
    `course_description` says a description was in the prompt. Course chunks
    are counted only when a search that ran found none (one bounded read)."""
    rows = [r for r in got.chunks if r.get("chunk_text")] if got is not None else []
    material = [r for r in rows if r.get("category") != _CATALOG_CATEGORY]
    course_chunks = None
    if bu_code and got is not None and not (material or got.failed or got.skipped):
        course_chunks = course_chunk_coverage(bu_code, user_id, include_catalog=False)
    outcome, reason = "grounded", None
    if not material:
        outcome = "failed" if got is not None and got.failed else "ungrounded"
        reason = _ungrounded_reason(got, course_chunks)
    events_service.log_event(
        "learn.turn_grounding",
        # the server's fact about a turn, not the student's activity: the usage
        # rollups leave "system" out, or every such turn would count twice
        category=events_service.SYSTEM_CATEGORY,
        user_id=user_id,
        payload={
            "course_id": course_id or None,
            "outcome": outcome,
            "reason": reason,
            "k_chunks": len(material),
            "course_chunks": course_chunks,
            "course_description": described or len(rows) > len(material),
        },
    )


# ── A failed course-material retrieval (spec §13 A128) ─────────────────────
#
# The turn's activity trail says so ("Couldn't reach your course files",
# services/tutor_activity.py); the loop document keeps `retrieval_failed`: the
# concept nodes whose teach turns ran with a failed retrieval since their last
# check activation; `_activate_next_item` moves a concept's mark onto the step
# it opens (`retrieval: "failed"`), so that step's zpd.step says its teaching
# lacked the course's material.
_RETRIEVAL_FAILED = "retrieval_failed"


#: The step entry's key (and zpd.step's payload value) for such a step.
_RETRIEVAL_KEY, _RETRIEVAL_FAILED_VALUE = "retrieval", "failed"


def _note_retrieval_failure(state: dict, concept_node: str | None) -> None:
    """Record a turn whose course-material retrieval failed, on the loop
    document (a compare-and-set mutate's business: no side effects): the
    concept's mark."""
    if concept_node:
        marked = [n for n in state.get(_RETRIEVAL_FAILED) or [] if isinstance(n, str)]
        if concept_node not in marked:
            state[_RETRIEVAL_FAILED] = [*marked, concept_node]


def _materials_grounded(out: dict) -> dict:
    """W4.3: `materials_grounded: true` when this turn's prompt included
    retrieved course passages (RAG or check-item source chunks). Present only
    when true — the UI's calm 'Grounded in your materials' chrome; never a
    cite list and never claimed without a block."""
    return {"materials_grounded": True} if out.get("materials_grounded") else {}


def _take_retrieval_mark(state: dict, concept_node: str) -> bool:
    """Whether the concept's teaching since its last check ran with a failed
    retrieval — the mark is consumed, so the NEXT check of the concept starts
    clean (its own teach turns decide it)."""
    marked = [n for n in state.get(_RETRIEVAL_FAILED) or [] if isinstance(n, str)]
    if concept_node not in marked:
        return False
    rest = [n for n in marked if n != concept_node]
    if rest:
        state[_RETRIEVAL_FAILED] = rest
    else:
        state.pop(_RETRIEVAL_FAILED, None)
    return True


def _prepare_loop_run(
    *,
    user_id: str,
    session_id: str,
    course_id: str,
    user_message: str,
    message_history: list,
    request_id: str,
    prefix: str,
    state: dict,
    tier: str,
    context,
    item,
    loop_turn,
    trusted: bool = False,
    instruction: str | None = None,
    nonce: str | None = None,
    focus_block: str | None = None,
    extra_blocks: list[str] | None = None,
    out: dict | None = None,
) -> tuple:
    """One loop run's agent, user message, run kwargs and deps. `user_message`
    is the retrieval query and — unless `trusted` (server text: an [ACTION: ...]
    line) — the student's words, which reach the model only inside the nonce
    envelope (review round 3, C1(a)); `instruction` is server text placed
    verbatim before it. The history's user rows are the student's words too
    (enveloped by the caller, `_guard_history`). Every run carries the
    v2 variant's run arguments (spec §13 A121, `variant_run_args`).
    `focus_block` (teach turns only) is the plan concept's
    untrusted block (`plan_focus_block`), first among the context blocks.
    `extra_blocks` (spec §13 A138: the prequestion's answer block) follow the
    context blocks. `out` receives what the context assembly found (A128:
    `retrieval: "failed"`)."""
    deps = SaplingDeps(
        user_id=user_id,
        course_id=course_id or None,
        supabase=None,
        request_id=request_id,
        session_id=session_id,
        feature="loop_tutor",
        loop_state=state,
        loop_turn=loop_turn,
    )
    blocks = _context_blocks(
        user_id=user_id,
        course_id=course_id,
        user_message=user_message,
        context=context,
        item=item,
        out=out,
    )
    if focus_block:
        blocks = [focus_block, *blocks]
    if extra_blocks:
        # spec §13 A138: the prequestion's answer, as data, after the context
        blocks = [*blocks, *extra_blocks]
    assembled = assemble_turn_message(
        prefix=prefix,
        blocks=blocks,
        nonce=nonce or new_nonce(),
        student_text=None if trusted else user_message,
        instruction=user_message if trusted else instruction,
    )
    run_kwargs = {
        "deps": deps,
        "message_history": message_history,
        "usage_limits": LOOP_LIMITS,
        **tier_run_kwargs(tier, tool_choice=context.tool_choice),
        **variant_run_args(True),
    }
    return loop_tutor_agent, assembled, run_kwargs, deps
