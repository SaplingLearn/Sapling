"""Tutor redesign ("Just ask a question", owner decision 2026-11-26), and the
Tutor hierarchy (docs/design/tutor-plans-hierarchy.md, owner's calls
2026-12-05): a free chat with the tutor. A `just_ask` session starts teaching
at once, on no planned concept (the shape an empty plan leaves, as a study
guide's open Ask does), with no greeting at all: it starts on the student's
own message (services/loop/teach.py::start_session). It has no plan, no probe
and no session progress:

- no check is posed by a teach turn (`services/loop/cursor.py::_auto_poses_checks`)
  and the plan's "Check me" (/check/next) is refused (409 `UNGRADED_DETAIL`);
- no teach turn ends in an open question whose reply would get a verdict
  (spec §13 A121, `services/loop/turn.py::_asks_open_question`);
- the student may ask for a quick check on ONE course concept ("Check me on
  <concept>", services/loop/quick_check.py): its step is marked `chat_check`,
  it is answered, hinted and graded exactly as a plan's check (the same
  grader, the same evidence path to the graph), and only such a step is
  graded in a chat (`grades_in_chat`). It moves no plan cursor: the chat has
  none (services/loop/practice.py::_count_feedback_and_move).

What the tutor reveals of a check item is still recorded by the served-text
scan, as on every loop turn.
"""
from __future__ import annotations

from services.session_modes import JUST_ASK_ORIGIN

__all__ = [
    "CHAT_CHECK_KEY",
    "JUST_ASK_ORIGIN",
    "UNGRADED_DETAIL",
    "grades_in_chat",
    "is_just_ask",
    "just_ask_state",
]

UNGRADED_DETAIL = "This session isn't graded: start a session to be checked"

#: The step key that marks a chat's quick check (services/loop/quick_check.py).
CHAT_CHECK_KEY = "chat_check"


def just_ask_state() -> dict:
    """The loop document a just-ask session starts with: `teach`, no planned
    concept, marked with its origin."""
    return {"phase": "teach", "origin": JUST_ASK_ORIGIN, "plan": {"approved": [], "cursor": 0}}


def is_just_ask(state: dict | None) -> bool:
    return isinstance(state, dict) and state.get("origin") == JUST_ASK_ORIGIN


def grades_in_chat(state: dict | None, question_hash: str | None) -> bool:
    """Whether a just-ask chat may grade the answer to `question_hash`: only
    when it names one of the chat's quick checks (a step marked `chat_check`).
    Pure."""
    steps = state.get("steps") if isinstance(state, dict) else None
    entry = steps.get(question_hash) if isinstance(steps, dict) and question_hash else None
    return isinstance(entry, dict) and entry.get(CHAT_CHECK_KEY) is True
