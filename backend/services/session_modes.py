"""`sessions.mode` values shared by the tutor and the learning loop's review queue.

A `sessions` row with mode 'review' is a learning-loop daily review session
(learning/review.py, PKG-12; spec §13 A9): one per user, course and UTC day, whose
`loop_state` holds the successive-relearning counters. It is NOT a tutor session:
every reader that lists, counts, resumes or personalises from tutor sessions adds
`NOT_REVIEW` to its filters (sessions.mode is NOT NULL, 0025, so `neq` never drops a
row with a NULL mode). A review session announces itself with the
`review.session_started` event, never `session.started`.

Plain constants, no imports: the legacy readers import this module, so it must not
pull in the (gated) learning layer.
"""

REVIEW_MODE = "review"

#: PostgREST filter fragment: every session except the review queue's.
NOT_REVIEW: dict[str, str] = {"mode": f"neq.{REVIEW_MODE}"}


# ── Session kinds (docs/design/tutor-plans-hierarchy.md "Session kinds") ──────
#
# What the Tutor lists and opens a session as, derived from data every session
# already has (no column of its own):
#
# - "plan": a plan session — its loop document names the plan (`plan_id`, written
#   by services/plans/sessions.py::start_plan_session) or the row's own
#   `sessions.plan_id` column does;
# - "chat": a free chat — a "Just ask" session (`origin == JUST_ASK_ORIGIN`), or a
#   legacy tutor row with no loop document at all;
# - "session": any other learning-loop session (plan-less loop sessions, a quiz's
#   or a study guide's Ask).

#: The loop document's origin of a free chat (services/just_ask.py re-exports it).
JUST_ASK_ORIGIN = "just_ask"

PLAN_KIND = "plan"
CHAT_KIND = "chat"
SESSION_KIND = "session"
SESSION_KINDS = (PLAN_KIND, CHAT_KIND, SESSION_KIND)


def session_plan_id(loop_state: object, plan_id: object = None) -> str | None:
    """The plan a session belongs to: the `sessions.plan_id` column when given,
    else its loop document's `plan_id`; None for a session of no plan."""
    if isinstance(plan_id, str) and plan_id:
        return plan_id
    if isinstance(loop_state, dict):
        found = loop_state.get("plan_id")
        if isinstance(found, str) and found:
            return found
    return None


def session_kind(loop_state: object, plan_id: object = None, *, loop: bool = False) -> str:
    """"plan" | "chat" | "session" for one session (see above). `loop_state` is
    the row's loop document (or the keys of it a reader selected: `origin`,
    `plan_id`, `phase`); `plan_id` the row's `sessions.plan_id`. `loop`: the
    caller knows the session is a learning-loop one even when its document is
    still empty (a lazily started loop session before its first loop write), so
    an empty document then reads as "session", never as a legacy chat. Pure."""
    if session_plan_id(loop_state, plan_id):
        return PLAN_KIND
    state = loop_state if isinstance(loop_state, dict) else {}
    if state.get("origin") == JUST_ASK_ORIGIN:
        return CHAT_KIND
    if not any(v is not None for v in state.values()):
        return SESSION_KIND if loop else CHAT_KIND
    return SESSION_KIND
