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
    lenses     what each lens found: lists, counts, per-exam forecasts
    bridges    stored bridges between courses: the refresh and the read
    jobs       the graph.bridges.refresh job: when it is queued, the handler
    map        the one assembled payload; read_graph / read_exams, its halves the tools read
    plan       the stored plan: read / add / remove ("Plan these")
    tools      the route / trace / what-if / exam-slips answers the routes return
    usage      the graph_mode.* usage events
    limits     input caps
    errors     the failure type the route maps to HTTP
"""

from .bridges import get_bridges, refresh_bridges
from .errors import (
    ConceptNotFound,
    ExamNotFound,
    GraphModeError,
    MapChanged,
    NoRoute,
    TooMany,
)
from .exams import Exam, ExamRow, exam_slips, exams_from
from .forecast import at_risk, project, tier_for
from .jobs import BRIDGES_JOB, schedule_bridges_refresh
from .lenses import LENS_ROWS, build_lenses, concept_slips, ready_order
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
from .limits import (
    LASSO_MAX,
    LASSO_MIN,
    MAX_PLAN_IDS,
    MAX_PRETEND_IDS,
    MAX_REPORTED_CONCEPTS,
    MAX_REPORTED_COURSES,
)
from .plan import Source as PlanSource
from .plan import add_to_plan, get_plan, remove_from_plan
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
from .usage import LensKey, record_action, record_clov_asked, record_lens, record_opened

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
    "MapChanged",
    "NoRoute",
    "PlanSource",
    "Route",
    "Signal",
    "TooMany",
    "WhatIf",
    "add_to_plan",
    "at_risk",
    "build_model",
    "exam_slips",
    "exams_from",
    "LENS_ROWS",
    "build_lenses",
    "change_keys",
    "concept_slips",
    "get_bridges",
    "get_exam_slips",
    "get_map",
    "get_plan",
    "get_route",
    "get_trace",
    "get_what_if",
    "ready_order",
    "is_fading",
    "is_on_map",
    "join_names",
    "minutes_label",
    "pct",
    "project",
    "remove_from_plan",
    "LASSO_MAX",
    "LASSO_MIN",
    "LensKey",
    "MAX_PLAN_IDS",
    "MAX_PRETEND_IDS",
    "MAX_REPORTED_CONCEPTS",
    "MAX_REPORTED_COURSES",
    "record_action",
    "record_clov_asked",
    "record_lens",
    "record_opened",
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
