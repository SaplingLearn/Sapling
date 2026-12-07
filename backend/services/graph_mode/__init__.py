"""Graph Mode: the knowledge graph as a map you can ask questions of.

The domain package behind ``/api/graph-mode`` (docs/design/graph-mode.md and
the build spec docs/design/graph-mode-spec.html). Another package reaches Graph Mode only
through this ``__init__`` — ``.importlinter``'s ``domains`` contract enforces
it — so everything a caller needs is exported here.

The graph itself is always read through ``graph_service.aget_graph``; this
package adds computed fields and never writes ``graph_nodes``/``graph_edges``.
Any mutation goes through ``apply_graph_update``, as it does everywhere else.

Modules:

    model      the concept model: rests on / leads to, ready, walk
    status     a concept's stage, and the sentence explaining it
    forecast   the power-law slip estimate
    paths      trace / route / what-if
    exams      upcoming exams and what they cover
    signals    mix-up / stuck / resting
    bridges    stored bridges between courses: the refresh and the read
    jobs       the graph.bridges.refresh job: when it is queued, the handler
    map        the one assembled payload
    tools      the route / trace / what-if / exam-slips answers the routes return
    limits     input caps
    errors     the failure type the route maps to HTTP
"""

from .bridges import get_bridges, refresh_bridges
from .errors import (
    ConceptNotFound,
    ExamNotFound,
    GraphModeError,
    NoRoute,
    TooMany,
)
from .exams import Exam, ExamRow, exam_slips, exams_from
from .forecast import at_risk, project, tier_for
from .jobs import BRIDGES_JOB, schedule_bridges_refresh
from .map import change_keys, get_map
from .model import (
    MASTERED,
    Concept,
    Course,
    GraphModel,
    build_model,
    join_names,
    minutes_label,
    pct,
    walk,
)
from .paths import Route, WhatIf, route_to, stop_minutes, trace_chain, what_if
from .signals import Activity, Signal, signals_for
from .status import (
    GROWING_WEEK,
    KEY_ORDER,
    ON_MAP,
    STAGE_NAME,
    is_fading,
    is_on_map,
    stage_of,
    stage_reason,
)
from .tools import get_exam_slips, get_route, get_trace, get_what_if

__all__ = [
    "BRIDGES_JOB",
    "GROWING_WEEK",
    "KEY_ORDER",
    "MASTERED",
    "ON_MAP",
    "STAGE_NAME",
    "Activity",
    "Concept",
    "ConceptNotFound",
    "Course",
    "Exam",
    "ExamNotFound",
    "ExamRow",
    "GraphModeError",
    "GraphModel",
    "NoRoute",
    "Route",
    "Signal",
    "TooMany",
    "WhatIf",
    "at_risk",
    "build_model",
    "exam_slips",
    "exams_from",
    "change_keys",
    "get_bridges",
    "get_exam_slips",
    "get_map",
    "get_route",
    "get_trace",
    "get_what_if",
    "is_fading",
    "is_on_map",
    "join_names",
    "minutes_label",
    "pct",
    "project",
    "refresh_bridges",
    "route_to",
    "schedule_bridges_refresh",
    "signals_for",
    "stage_of",
    "stage_reason",
    "stop_minutes",
    "tier_for",
    "trace_chain",
    "walk",
    "what_if",
]
