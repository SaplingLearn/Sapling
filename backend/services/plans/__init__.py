"""The Tutor's plans (docs/design/tutor-plans-backend.md; wire contract
`frontend/src/lib/plans/types.ts`, mirrored by `models/plans.py`).

A plan is a stored goal worked through in a few tutor sessions: what it is for
(an exam, an assignment, the whole course or the student's own pick of
concepts), its concepts in learning order, and its sessions, each with a
planned day that never shifts on its own and is never "due". One active plan
per course per student. No LLM call anywhere in the package.

- `store`: the tables `plans` and `plan_sessions` (and `sessions.plan_id`),
  the only reader and writer of them. Rows in, wire-shaped dicts out; the
  student's note is the one 🔒 column.
- `errors`: the domain errors (`PlanError` and its subclasses) that
  `routes/learn_plans.py` maps to HTTP.

- `sessions`: a plan's tutor sessions: `start_plan_session`, and
  `after_session`, the loop close's hook (`services/loop/closing.py`).
- `service` (the routes' bodies), `options`, `beliefs` and `split` (how the
  learn sessions are cut, on every path) live beside these.
"""
from services.plans.errors import (
    PlanActive,
    PlanEnded,
    PlanError,
    PlanInvalid,
    PlanNotFound,
    PlanSessionLocked,
)
from services.plans.sessions import after_session, start_plan_session
from services.plans.store import (
    active_plan,
    get_plan,
    insert_plan,
    list_plans,
    new_plan_id,
    plan_for_session,
    release_session_start,
    replace_open_sessions,
    set_session_finished,
    set_session_started,
    update_plan,
)

__all__ = [
    "PlanActive", "PlanEnded", "PlanError", "PlanInvalid", "PlanNotFound", "PlanSessionLocked",
    "active_plan", "after_session", "start_plan_session", "get_plan", "insert_plan", "list_plans", "new_plan_id", "plan_for_session",
    "release_session_start", "replace_open_sessions", "set_session_finished", "set_session_started", "update_plan",
]
