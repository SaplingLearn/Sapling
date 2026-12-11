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
#: A lasso quiz is over this many concepts (spec 7.8).
LASSO_MIN = 2
LASSO_MAX = 6
#: The most a reported map size is believed: an ``opened`` event's counts
#: come from the browser, so they are bounded rather than trusted.
MAX_REPORTED_CONCEPTS = 5000
MAX_REPORTED_COURSES = 200
#: Most slip rows one exam answer carries.
MAX_SLIP_ROWS = 10
