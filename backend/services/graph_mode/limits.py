"""Input caps for the Graph Mode routes.

The rate limit is not here: every route charges the one per-student budget
``services/abuse_limits.py::GRAPH_MODE_READ`` (spec 8.3). These are the caps
each endpoint puts on its own input.
"""

from __future__ import annotations

#: Most concepts one what-if may pretend at a time.
MAX_PRETEND_IDS = 25
#: Most concepts one "Plan these" may add at a time.
MAX_PLAN_IDS = 10
#: Most slip rows one exam answer carries.
MAX_SLIP_ROWS = 10
