"""The `dialogue` type's turns (spec §4.15).

A `dialogue` item puts the student in a conversation — a confused classmate,
a patient, a sceptical reviewer — and the thing being measured is whether
they can explain the idea to that person. The turns get them there; the
graded answer at the end is the measurement.

Three rules keep it a question rather than a chat:

1. **Six turns, then the answer.** A conversation with no end is a chat
   window, and a student who wanted a chat window has one in the Tutor.
2. **The turns are never evidence** (invariant 2). Only the explicit answer
   at the end is graded, so nothing a student says mid-conversation moves
   their mastery — in either direction.
3. **The character does not know the answer.** It is prompted to stay in
   role and to keep being confused; a classmate who caves and explains the
   concept back has taught the student nothing and given away the item.

Turns are stored on the response row with the answer, encrypted like every
other thing a student wrote.
"""

from __future__ import annotations

import logging

from services.quiz_v2 import errors, store

logger = logging.getLogger("routes.quiz_v2")

#: Spec §4.15.
MAX_TURNS = 6

#: What the character is told, beyond the item's own role text. Separate
#: from the item so a writer cannot drop it: an item whose role text happens
#: to omit "do not explain it back" would otherwise leak on every turn.
ROLE_GUARD = (
    "Stay in character. You do NOT understand the concept and you must not "
    "explain it, correct it, or state the answer — your job is to be "
    "convinced, or to stay confused. Ask one short question back when their "
    "explanation leaves something out. Never say what the right answer is."
)


def turns_so_far(responses: list[dict]) -> int:
    """How many turns this student has spent on the item."""
    return sum(
        len((r.get("answer") or {}).get("turns") or [])
        for r in responses
    )


def take_turn(item_id: str, *, user_id: str, text: str, reply_with=None) -> dict:
    """One turn of the conversation.

    `reply_with` is injected so the turn logic is testable without a model.
    The route passes the real one; it is the tutor's character agent, run
    with the item's role and the guard above.
    """
    found = store.get_item(item_id, user_id=user_id)
    if found is None:
        raise errors.item_not_found()
    if found["type"] != "dialogue":
        # Asking for a turn on an `mc` item is a client bug, and answering
        # it would start a conversation the grader has nowhere to put.
        raise errors.answer_shape_invalid({"type": found["type"]})

    responses = store.responses_for([item_id]).get(item_id, [])
    spent = turns_so_far(responses)
    if spent >= MAX_TURNS:
        raise errors.dialogue_turns_exhausted()

    reply = reply_with(found, text) if reply_with else ""
    store.log_item_event(
        session_id=str(found["session_id"]),
        item_id=item_id,
        event_type="dialogue_turn",
        # Counts only: what the student SAID lives encrypted on the response
        # row, never in the plaintext event table (invariant 14).
        meta={"turn": spent + 1, "remaining": MAX_TURNS - spent - 1},
    )
    return {
        "reply": reply,
        "turn": spent + 1,
        "remaining": MAX_TURNS - spent - 1,
        # The client shows "give your answer" rather than the input box once
        # this is false, so the conversation ends somewhere deliberate.
        "can_continue": spent + 1 < MAX_TURNS,
    }


def role_prompt(payload: dict) -> str:
    """What the character is told: the item's role, then the guard.

    The guard goes LAST so it is the most recent instruction, and it is
    appended rather than merged so an item cannot overwrite it.
    """
    role = str(payload.get("role") or "a classmate who is confused")
    scenario = str(payload.get("stem") or payload.get("prompt") or "")
    return f"You are {role}.\n\n{scenario}\n\n{ROLE_GUARD}"


__all__ = ["MAX_TURNS", "ROLE_GUARD", "role_prompt", "take_turn", "turns_so_far"]
