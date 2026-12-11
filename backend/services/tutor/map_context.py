"""What the tutor is told when it is asked from Graph Mode ("Clov", build
spec 7.5 and 8.4).

A tutor request that carries a ``graph_context`` is a Graph Mode turn: a turn
of a "just ask" chat on the loop tutor (``services/loop/teach.py``), which
grades nothing and whose agent has read tools only. Each such turn is told
what the map is showing (``map_block``), after the turn's own context.

The browser sends ids and nothing else. Every name and number in the block is
rebuilt here from the student's own map through ``services.graph_mode``: the
same ``get_map`` the screen is drawn from and the same route / trace / what-if
answers its tools gave, computed over that one map's model (read once per
turn), so the tutor and the map cannot disagree. No text from
the request reaches the block: a concept name is read from the student's
graph row and placed inside the untrusted envelope with the rest of the block
(concept names are generated from uploaded documents).

An id that is not a concept on the student's own map is refused with a 404,
on every turn, before anything is run or written. So is any context while the
``graph_mode`` flag is off for the student (or its kill switch is set): the
same 404 the /api/graph-mode router gives, before the map is read.
"""
from __future__ import annotations

import asyncio

from agents.tools.graph_read import map_course_labels, map_name
from models import GraphContext
from services import feature_flags, graph_mode
from services.prompt_safety import wrap_untrusted
from services.tutor.errors import HTTPException

#: Envelope label on the block. A trusted literal.
MAP_SOURCE = "student knowledge map"
#: Most rows any one list in the block shows; the rest are counted.
MAX_ROWS = 15
#: Most upcoming exams the block names.
MAX_EXAMS = 3

#: The quiz's wording for a concept that is not the student's.
CONCEPT_NOT_FOUND = "We couldn't find that concept in your knowledge graph."

_HEADER = (
    "GRAPH MODE CONTEXT (what the student's map is showing, rebuilt by the "
    "server from their own graph; mastery is a percent, minutes are rough "
    "estimates):"
)

#: The flag the whole of Graph Mode is behind (routes/graph_mode.py).
GRAPH_MODE_FLAG = "graph_mode"
#: What the /api/graph-mode router answers while the flag is off
#: (feature_flags.require_flag).
FLAG_OFF_DETAIL = "Not found"


def _not_found() -> HTTPException:
    return HTTPException(status_code=404, detail=CONCEPT_NOT_FOUND)


async def _require_graph_mode(user_id: str) -> None:
    """404 while ``graph_mode`` is off for the student, as the router does.

    The flag read can reach the database, so it runs off the event loop."""
    if not await asyncio.to_thread(feature_flags.flag_on, GRAPH_MODE_FLAG, user_id):
        raise HTTPException(status_code=404, detail=FLAG_OFF_DETAIL)


def _ids(ctx: GraphContext) -> list[str]:
    """Every id the context names, once each, in the order given."""
    return list(dict.fromkeys([*([ctx.target_id] if ctx.target_id else []), *ctx.node_ids]))


class _Map:
    """Names and numbers off one ``get_map`` payload."""

    def __init__(self, payload: dict) -> None:
        #: The model the map tools answer over, built once from this payload
        #: (the tools would otherwise read the graph again).
        self.model = graph_mode.build_model(payload.get("nodes") or [], payload.get("edges") or [])
        self.rows: dict[str, dict] = {
            n["id"]: n
            for n in payload.get("nodes") or []
            if n.get("id") and not n.get("is_subject_root")
        }
        self.courses = map_course_labels(payload)
        self.exams: list[dict] = payload.get("exams") or []

    def require(self, ids: list[str]) -> None:
        if any(i not in self.rows for i in ids):
            raise _not_found()

    def name(self, concept_id: str) -> str:
        row = self.rows.get(concept_id)
        return (map_name(row) if row else "") or "(unnamed concept)"

    def pct(self, concept_id: str) -> int:
        try:
            score = float(self.rows[concept_id].get("mastery_score") or 0.0)
        except (TypeError, ValueError):
            score = 0.0
        return graph_mode.pct(max(0.0, min(1.0, score)))

    def status(self, concept_id: str) -> str:
        stage = self.rows[concept_id].get("stage")
        return next((name for key, name in graph_mode.STAGE_NAME.items() if key == stage), "Not Started")

    def studied(self, concept_id: str) -> str:
        ago = self.rows[concept_id].get("ago")
        if not isinstance(ago, int):
            return "not studied yet"
        if ago == 0:
            return "studied today"
        return f"studied {ago} day{'' if ago == 1 else 's'} ago"

    def course(self, concept_id: str) -> str:
        return self.courses.get(self.rows[concept_id].get("course_id") or "", "")

    def short(self, concept_id: str) -> str:
        return f"{self.name(concept_id)} ({self.pct(concept_id)}%, {self.status(concept_id)})"

    def full(self, concept_id: str) -> str:
        course = self.course(concept_id)
        return (
            f"{self.name(concept_id)} ({self.pct(concept_id)}%, "
            f"{self.status(concept_id)}, {self.studied(concept_id)}"
            f"{', ' + course if course else ''})"
        )

    def listed(self, ids: list[str], one) -> list[str]:
        """``ids`` (those on the map) as numbered rows, capped."""
        known = [i for i in ids if i in self.rows]
        rows = [f"{n}. {one(i)}" for n, i in enumerate(known[:MAX_ROWS], start=1)]
        if len(known) > MAX_ROWS:
            rows.append(f"(and {len(known) - MAX_ROWS} more)")
        return rows

    def inline(self, ids: list[str]) -> str:
        known = [i for i in ids if i in self.rows]
        text = ", ".join(self.short(i) for i in known[:MAX_ROWS])
        if len(known) > MAX_ROWS:
            text += f", and {len(known) - MAX_ROWS} more"
        return text

    def exam_lines(self, concept_ids: list[str]) -> list[str]:
        """The soonest exams that touch these concepts or their courses."""
        wanted = set(concept_ids)
        courses = {self.rows[i].get("course_id") for i in concept_ids if i in self.rows}
        out: list[str] = []
        for x in self.exams:
            covers = wanted & set(x.get("concept_ids") or [])
            if not covers and x.get("course_id") not in courses:
                continue
            title = map_name({"name": x.get("title")}) or "an exam"
            course = self.courses.get(x.get("course_id") or "", "")
            line = (
                f"Exam: {title}{' (' + course + ')' if course else ''}, "
                f"in {x.get('days')} days, on {x.get('due')}"
            )
            # The forecast is a staleness estimate, not a recall figure (spec
            # 7.6): the block says a concept slips, never a number.
            slipping = [
                i for i in sorted(covers)
                if (self.rows[i].get("slip") or {}).get("exam_id") == x.get("id")
                and (self.rows[i].get("slip") or {}).get("at_risk")
            ]
            if slipping:
                line += f". Slips before it without a review: {self.inline(slipping)}"
            out.append(line)
            if len(out) == MAX_EXAMS:
                break
        return out


async def _route_lines(m: _Map, user_id: str, target: str) -> list[str]:
    lines = [f"Route to: {m.full(target)}"]
    try:
        route = await graph_mode.get_route(user_id, target, model=m.model)
    except graph_mode.NoRoute:
        return [*lines, "Nothing is left on this route: it and everything it rests on are mastered."]
    minutes = {s["id"]: s["minutes"] for s in route["stops"]}
    lines.append("Stops, in the order they build:")
    lines += m.listed(
        [s["id"] for s in route["stops"]],
        lambda i: f"{m.short(i)}: about {minutes[i]} min",
    )
    lines.append(f"Total: about {graph_mode.minutes_label(route['total_minutes'])}")
    if route.get("from_id") in m.rows:
        lines.append(f"Starts from: {m.short(route['from_id'])}")
    if route.get("skipped_ids"):
        lines.append(f"Already solid, skipped: {m.inline(route['skipped_ids'])}")
    return lines


async def _trace_lines(m: _Map, user_id: str, target: str) -> list[str]:
    lines = [f"Why this is hard: {m.full(target)}"]
    chain = (await graph_mode.get_trace(user_id, target, model=m.model)).get("chain")
    if not chain:
        return [*lines, "Nothing underneath it is weak: there is no gap below it to fix first."]
    lines.append("The weakest chain underneath it, from the concept down:")
    lines += m.listed(chain, m.short)
    lines.append(f"The gap to fix first: {m.short(chain[-1])}")
    return lines


async def _what_if_lines(m: _Map, user_id: str, picked: list[str]) -> list[str]:
    answer = await graph_mode.get_what_if(user_id, picked, model=m.model)
    lines = [f"What if these were mastered: {m.inline(picked)}"]
    opens = answer.get("opens") or []
    lines.append(
        f"That would open {len(opens)} concept{'' if len(opens) == 1 else 's'}: {m.inline(opens)}"
        if opens else "That would open no new concept."
    )
    for shift in answer.get("course_avgs") or []:
        course = m.courses.get(shift.get("course_id") or "", "") or "that course"
        lines.append(
            f"Average mastery in {course}: {graph_mode.pct(shift['before'])}% now, "
            f"{graph_mode.pct(shift['after'])}% then"
        )
    return lines


def _concept_lines(m: _Map, concept_id: str) -> list[str]:
    row = m.rows[concept_id]
    course = m.course(concept_id)
    lines = [
        f"Concept: {m.name(concept_id)}{' (' + course + ')' if course else ''}",
        f"Status: {m.status(concept_id)}. {row.get('stage_reason') or ''}".rstrip(),
        f"Mastery: {m.pct(concept_id)}%; {m.studied(concept_id)}",
    ]
    week = row.get("week_delta")
    if isinstance(week, (int, float)) and week:
        points = graph_mode.pct(abs(week))
        lines.append(f"This week: {'up' if week > 0 else 'down'} {points} points")
    needs = row.get("needs") or []
    lines.append(f"Needs: {m.inline(needs)}" if needs else "Needs: nothing underneath it.")
    unlocks = row.get("unlocks") or []
    lines.append(f"Unlocks: {m.inline(unlocks)}" if unlocks else "Unlocks: nothing yet.")
    further = row.get("further")
    if isinstance(further, int) and further > 0:
        lines.append(
            f"Further along: {further} concept{'' if further == 1 else 's'}, "
            f"{row.get('further_open') or 0} not mastered yet"
        )
    if row.get("ready"):
        lines.append("Ready to learn now: everything it rests on is mastered.")
    for signal in row.get("signals") or []:
        lines.append(f"Signal ({signal.get('name')}): {' '.join(str(signal.get('says') or '').split())}")
    return lines


def _group_lines(m: _Map, ids: list[str], heading: str) -> list[str]:
    return [heading.format(n=len(ids), s="" if len(ids) == 1 else "s"), *m.listed(ids, m.full)]


async def _lines(m: _Map, user_id: str, ctx: GraphContext) -> tuple[list[str], list[str]]:
    """The block's rows, and the concepts whose exams are worth naming."""
    if ctx.kind == "route":
        return await _route_lines(m, user_id, ctx.subject_id), [ctx.subject_id]
    if ctx.kind == "trace":
        return await _trace_lines(m, user_id, ctx.subject_id), [ctx.subject_id]
    if ctx.kind == "concept":
        return _concept_lines(m, ctx.subject_id), [ctx.subject_id]
    picked = list(dict.fromkeys(ctx.node_ids))
    if ctx.kind == "what_if":
        return await _what_if_lines(m, user_id, picked), picked
    if ctx.kind == "lens":
        # The request names no lens, only what it found (GraphContext has no
        # lens id), so the block says exactly that.
        heading = "A lens on the map found {n} concept{s} (which lens is not known):"
    else:
        heading = "The student circled {n} concept{s} on the map:"
    return _group_lines(m, picked, heading), picked


async def map_block(user_id: str, ctx: GraphContext) -> str:
    """The block a Graph Mode turn is told: what the map is showing, by the
    ids the turn carries. Records the question (`graph_mode.clov_asked`).

    Raises a 404 when any id is not a concept on the student's own map, and
    when ``graph_mode`` is off for the student; that check comes first, so a
    turn with the flag off reads, writes and records nothing.
    """
    await _require_graph_mode(user_id)
    m = _Map(await graph_mode.get_map(user_id))
    ids = _ids(ctx)
    m.require(ids)
    try:
        lines, about = await _lines(m, user_id, ctx)
    except graph_mode.ConceptNotFound as e:
        # The tools answer over the same model `require` checked, so this is a
        # guard, not a path: a concept the tool cannot find is the same 404.
        raise _not_found() from e
    lines += m.exam_lines(about)
    graph_mode.record_clov_asked(user_id, ctx.kind, len(ids))
    return "\n".join([_HEADER, wrap_untrusted("\n".join(lines), source=MAP_SOURCE)])
