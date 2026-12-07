"""Graph Mode's view of the knowledge graph (docs/design/graph-mode.md).

The dashboard graph draws concepts; Graph Mode also has to answer questions
about how they depend on each other: what a concept rests on, what it leads
to, whether it is ready to learn now. This builds that once per load from the
same payload ``graph_service.aget_graph`` returns.

Pure functions only — no I/O. ``map.py`` does the reading.

Direction: a ``prerequisite`` or ``builds_on`` edge runs from the foundation
(``source``) to the concept that needs it (``target``), as the concept-edges
agent writes them (``agents/concept_edges.py``). ``related`` and ``part_of``
edges carry no order and are ignored here.

Ported from ``frontend/src/lib/graphMode/model.ts``; the two are held together
by ``tests/test_graph_mode_parity.py`` against the shared fixtures in
``tests/fixtures/graph_mode/``.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Literal

from learning.params import BAND_DEVELOP_MAX

#: Skill at or above this counts as solid: Proficient, the top level of the
#: one ladder (``learning.params.BAND_DEVELOP_MAX``, ``lib/levels.ts``).
MASTERED = BAND_DEVELOP_MAX

#: Edge kinds that carry a build order. Everything else is ignored.
FOUNDATION = frozenset({"prerequisite", "builds_on"})

#: The Study page's four concept states (``components/study/studyModel.ts``).
Status = Literal["mastered", "progress", "review", "new"]

#: ``mastery_tier`` → the Study page's status, its ``TIER`` table.
TIER: dict[str, Status] = {
    "mastered": "mastered",
    "learning": "progress",
    "struggling": "review",
    "unexplored": "new",
}


@dataclass
class Concept:
    """One concept node, with the links Graph Mode reasons over."""

    id: str
    name: str
    course_id: str
    color: str
    #: Mastery, 0..1.
    p: float
    #: The Study page's status for it, from the server's tier.
    st: Status
    #: Mastery change over the last 7 days (0..1 units).
    week_delta: float = 0.0
    #: Whole days since it was last studied; ``None`` when it never was.
    ago: int | None = None
    #: Ids of the concepts it rests on.
    pre: list[str] = field(default_factory=list)
    #: Ids of the concepts that rest on it.
    post: list[str] = field(default_factory=list)
    #: How many concepts lie further along (every descendant).
    desc: int = 0
    #: How many of those are not mastered yet.
    down: int = 0
    #: Not mastered, and everything it rests on is (the Study page's "no gap").
    ready: bool = False


@dataclass
class Course:
    id: str
    name: str
    color: str
    root_id: str


@dataclass
class GraphModel:
    concepts: dict[str, Concept] = field(default_factory=dict)
    courses: dict[str, Course] = field(default_factory=dict)


def _start_of_day(d: datetime) -> date:
    return d.date()


def days_since_studied(last_studied: str | None, today: datetime) -> int:
    """Whole local days since ``last_studied``; 0 when it is missing or
    unparseable, as ``studyModel.ts::daysSinceStudied`` does."""
    if not last_studied:
        return 0
    try:
        parsed = datetime.fromisoformat(last_studied.replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return 0
    if parsed.tzinfo is not None:
        # JS `new Date(iso)` renders in LOCAL time, and the TS counts local
        # calendar days — converting to UTC here would shift the day boundary.
        parsed = parsed.astimezone().replace(tzinfo=None)
    return max(0, (_start_of_day(today) - _start_of_day(parsed)).days)


def _days_since(last_studied: str | None, now: datetime) -> int | None:
    """``model.ts::daysSince``: ``None`` when never studied, so a concept that
    has never been opened is not treated as stale."""
    if not last_studied:
        return None
    try:
        datetime.fromisoformat(last_studied.replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    return days_since_studied(last_studied, now)


def walk(model: GraphModel, start: str, key: str) -> list[Concept]:
    """Every concept reachable from ``start`` along ``key`` (``pre`` or
    ``post``), never ``start`` itself. Cycle-safe."""
    seen = {start}
    out: list[Concept] = []
    first = model.concepts.get(start)
    stack = list(getattr(first, key)) if first else []
    while stack:
        node_id = stack.pop()
        if node_id in seen:
            continue
        seen.add(node_id)
        concept = model.concepts.get(node_id)
        if concept is None:
            continue
        out.append(concept)
        stack.extend(getattr(concept, key))
    return out


def _link_foundations(concepts: dict[str, Concept], edges: list[dict]) -> None:
    for edge in edges:
        if (edge.get("relationship_type") or "") not in FOUNDATION:
            continue
        source, target = edge.get("source"), edge.get("target")
        if not isinstance(source, str) or not isinstance(target, str):
            continue
        a = concepts.get(source)
        b = concepts.get(target)
        if a is None or b is None or a is b or a.id in b.pre:
            continue
        b.pre.append(a.id)
        a.post.append(b.id)


def _name(n: dict) -> str:
    """A node's name. ``aget_graph`` rows carry it as ``concept_name``; the
    browser's node shape (and the fixtures written from it) as ``name``."""
    return n.get("concept_name") or n.get("name") or ""


def _color(n: dict) -> str:
    """A node's course colour: ``course_color`` on ``aget_graph`` rows,
    ``color`` on the browser's shape."""
    return n.get("course_color") or n.get("color") or ""


def build_model(
    nodes: list[dict], edges: list[dict], now: datetime | None = None
) -> GraphModel:
    """The model behind every Graph Mode answer, built once per request."""
    moment = now or datetime.now()
    concepts: dict[str, Concept] = {}
    courses: dict[str, Course] = {}
    for n in nodes:
        if n.get("is_subject_root"):
            course_id = n.get("course_id") or n["id"]
            courses[course_id] = Course(
                id=course_id,
                name=_name(n),
                color=_color(n),
                root_id=n["id"],
            )
            continue
        concepts[n["id"]] = Concept(
            id=n["id"],
            name=_name(n),
            course_id=n.get("course_id", ""),
            color=_color(n),
            p=max(0.0, min(1.0, n.get("mastery_score") or 0.0)),
            st=TIER.get(n.get("mastery_tier", ""), "new"),
            week_delta=(
                n["week_delta"] if isinstance(n.get("week_delta"), (int, float)) else 0.0
            ),
            ago=_days_since(n.get("last_studied_at"), moment),
        )
    _link_foundations(concepts, edges)
    model = GraphModel(concepts=concepts, courses=courses)
    for c in concepts.values():
        further = walk(model, c.id, "post")
        c.desc = len(further)
        c.down = sum(1 for x in further if x.st != "mastered")
        # A prerequisite id with no concept behind it counts as NOT mastered,
        # as `concepts.get(id)?.st === "mastered"` does in the TS — skipping it
        # would call a concept ready on the strength of a link we cannot see.
        c.ready = c.st != "mastered" and all(
            i in concepts and concepts[i].st == "mastered" for i in c.pre
        )
    return model


def js_round(x: float) -> int:
    """``Math.round``: halves go AWAY from zero.

    Python's built-in ``round`` is banker's rounding, so ``round(2.5)`` is 2
    where JavaScript gives 3. Every value ported from a ``Math.round`` call
    comes through here, or the two sides disagree on exact halves — which
    ``stop_minutes`` and ``pct`` both hit on ordinary inputs.
    """
    return math.floor(x + 0.5) if x >= 0 else math.ceil(x - 0.5)


def pct(p: float) -> int:
    """Mastery as whole percent, the way every Graph Mode sentence says it."""
    return js_round(p * 100)


def join_names(names: list[str]) -> str:
    if len(names) < 2:
        return "".join(names)
    return f"{', '.join(names[:-1])} and {names[-1]}"


def minutes_label(m: int) -> str:
    if m < 60:
        return f"{m} min"
    hours, rest = divmod(m, 60)
    return f"{hours}h {rest}m" if rest else f"{hours}h"
