"""The map tools' answers: route, trace, what-if and one exam's slips.

Each function here is the body of the same-named handler in
``routes/graph_mode.py``. They are computed over the model the map itself is
built from (``map.read_graph``, and ``map.read_exams`` for an exam's slips), so
a tool and the map it was clicked on can never disagree; a tool reads only
those, never the whole map. A caller that already built the model (the tutor's
map block, which read the map) passes it as ``model`` and nothing is read
again. A request that cannot be answered raises ``GraphModeError``; nothing
here knows about HTTP.
"""

from __future__ import annotations

from . import limits
from .errors import ConceptNotFound, ExamNotFound, NoRoute, TooMany
from .exams import exam_slips
from .map import read_exams, read_graph
from .model import GraphModel, build_model
from .paths import has_route, route_to, trace_chain, what_if


async def _graph_and_model(user_id: str, semester: str | None) -> tuple[dict, GraphModel]:
    graph = await read_graph(user_id, semester)
    return graph, build_model(graph.get("nodes") or [], graph.get("edges") or [])


async def _model_for(
    user_id: str, semester: str | None, model: GraphModel | None = None
) -> GraphModel:
    """The concept model behind every tool: ``model`` when the caller built
    it, else the graph's, read on the map's own measure."""
    if model is not None:
        return model
    return (await _graph_and_model(user_id, semester))[1]


async def get_route(
    user_id: str, target_id: str, semester: str | None = None,
    *, model: GraphModel | None = None,
) -> dict:
    """Directions to a concept: every unmastered step, in build order."""
    model = await _model_for(user_id, semester, model)
    found = route_to(model, target_id)
    if found is None:
        raise ConceptNotFound(target_id)
    if not has_route(model, target_id):
        raise NoRoute(target_id)
    return {
        "stops": [
            {"id": stop.id, "minutes": mins}
            # strict: the two are built together in `route_to`, so a length
            # mismatch is a bug worth raising, not a silent truncation.
            for stop, mins in zip(found.stops, found.minutes, strict=True)
        ],
        "total_minutes": found.total,
        "from_id": found.from_.id if found.from_ else None,
        "skipped_ids": [c.id for c in found.skipped],
    }


async def get_trace(
    user_id: str, concept_id: str, semester: str | None = None,
    *, model: GraphModel | None = None,
) -> dict:
    """Why am I stuck on this? The weakest chain underneath it."""
    model = await _model_for(user_id, semester, model)
    if concept_id not in model.concepts:
        raise ConceptNotFound(concept_id)
    chain = trace_chain(model, concept_id)
    return {"chain": [c.id for c in chain] if chain else None}


async def get_what_if(
    user_id: str, pretend_ids: list[str], semester: str | None = None,
    *, model: GraphModel | None = None,
) -> dict:
    """Pretend these are mastered: what opens, and how courses move."""
    if len(pretend_ids) > limits.MAX_PRETEND_IDS:
        raise TooMany("concepts", limits.MAX_PRETEND_IDS)
    model = await _model_for(user_id, semester, model)
    answer = what_if(model, set(pretend_ids))
    return {
        "opens": [c.id for c in answer.opens],
        "course_avgs": [
            {
                "course_id": shift.course_id,
                "before": round(shift.from_, 4),
                "after": round(shift.to, 4),
            }
            for shift in answer.courses
        ],
    }


async def get_exam_slips(
    user_id: str, assignment_id: str, semester: str | None = None, limit: int = 3
) -> dict:
    """The concepts on one exam that slip the most before it."""
    rows_limit = max(1, min(limit, limits.MAX_SLIP_ROWS))
    graph, model = await _graph_and_model(user_id, semester)
    _, exams = await read_exams(user_id, semester, model, graph.get("nodes") or [])
    exam = next((e for e in exams if e.id == assignment_id), None)
    if exam is None:
        raise ExamNotFound(assignment_id)
    rows = exam_slips(model, exam, rows_limit)
    return {
        "rows": [
            {
                "concept_id": r.concept.id,
                "now": round(r.now, 4),
                "then": round(r.then, 4),
            }
            for r in rows
        ],
        "coverage": exam.coverage,
    }
