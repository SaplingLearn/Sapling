"""Rate-limit keys, env names and input caps for the Graph Mode routes.

The map is a cheap cached read, so it is not limited. The POSTs are pure
functions over that same cached model — they cost almost nothing per call, and
the limits here exist to stop a loop hammering the endpoint, not to ration a
student's work.

Env names follow the house pattern (``scripts/e2e-up.sh`` raises them for the
E2E stack, as it does for the quiz and study-guide limits).
"""

from __future__ import annotations

import os

#: Per-student, per-hour ceilings on the map tools.
GRAPH_MODE_TOOL_RATE_LIMIT = int(os.getenv("GRAPH_MODE_TOOL_RATE_LIMIT", "600"))
#: Plan writes are the only ones that touch the database.
GRAPH_MODE_PLAN_RATE_LIMIT = int(os.getenv("GRAPH_MODE_PLAN_RATE_LIMIT", "60"))

#: The window both ceilings are counted over, in seconds.
WINDOW_S = 3600

#: Caps the endpoints enforce on their inputs (handoff §3, Endpoints).
MAX_PRETEND_IDS = 25
MAX_PLAN_IDS = 10
#: Most slip rows one exam answer carries.
MAX_SLIP_ROWS = 10


def tool_key(user_id: str, tool: str) -> str:
    """One bucket per student per tool, so a runaway Route does not lock the
    student out of What-if."""
    return f"graph_mode:{tool}:{user_id}"


def plan_key(user_id: str) -> str:
    return f"graph_mode:plan:{user_id}"
