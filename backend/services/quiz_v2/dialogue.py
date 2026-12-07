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

# What the character is told lives with the character
# (`agents/quiz_v2_dialogue.py`): it is a fixed system prompt, so an item's
# own text cannot drop the rule that the classmate never explains.


#: A turn is a line of conversation. Longer is cut, not refused: the reply
#: is context for a character, and the graded answer is sent separately.
MAX_TURN_CHARS = 2_000

TURN_EVENT = "dialogue_turn"


def earlier_turns(transcript) -> list[dict]:
    """The conversation the client says has happened, made safe to quote.

    It comes from the browser, so it is treated as the student's text
    throughout: bounded in length and count, and only ever context for the
    character. It is never evidence and never stored from here.
    """
    turns = []
    for turn in transcript if isinstance(transcript, list) else []:
        if not isinstance(turn, dict):
            continue
        said = str(turn.get("text") or "").strip()[:MAX_TURN_CHARS]
        if said:
            turns.append({
                "speaker": "student" if turn.get("speaker") == "student" else "persona",
                "text": said,
            })
    return turns[-(MAX_TURNS * 2):]


def take_turn(item_id: str, *, user_id: str, text: str, reply_with=None,
              transcript=None) -> dict:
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

    said = str(text or "").strip()[:MAX_TURN_CHARS]
    if not said:
        raise errors.answer_shape_invalid({"text": "empty"})
    # Counted from the recorded turns. A turn is stored nowhere else until
    # the answer is given, so the stored answer always said none were spent
    # and the six-turn limit was the browser's alone.
    spent = store.count_item_events(item_id, TURN_EVENT)
    if spent >= MAX_TURNS:
        raise errors.dialogue_turns_exhausted()

    reply = (reply_with(found, said, earlier_turns(transcript))
             if reply_with else "")
    store.log_item_event(
        session_id=str(found["session_id"]),
        item_id=item_id,
        event_type=TURN_EVENT,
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


__all__ = ["MAX_TURNS", "MAX_TURN_CHARS", "TURN_EVENT", "earlier_turns",
           "take_turn"]
