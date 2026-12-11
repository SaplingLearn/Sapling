"""What of a question a client may be sent, and when (spec invariant 6).

"The key is not shown until after attempt 2" is a rule about the response
body, not only the screen: anything in a body is one network tab away. The
answer response already holds back everything that describes the right
answer while a second attempt is possible (`items._held_back`). The session
view did not. It sent each question's stored payload whole, and the writer
keeps the explanation in the payload, so every explanation was in the
browser before its question was answered; and it sent each answer's stored
feedback whole, so a reload after a wrong first attempt handed over the
marks and the explanation the answer response had just withheld.

This is the one rule for both. A question is OPEN while the student can
still earn credit on it:

* it has no answer yet, or
* the session is still in its main round and the only answer is a first
  attempt that Try again is offered after.

An open question is sent without its explanation, with its answers'
feedback reduced to the verdict, and without its key. Everything else is
sent as stored: a closed question is over, and the summary and the history
exist to show what was right.

Pure: no reads. Applied in `wire`, where rows leave for a route. The rows
`sessions.render` returns stay whole, because grading, the retry plan and
the summary's arithmetic read them on the server.
"""
from __future__ import annotations

from services.quiz_v2 import items as item_rules
from services.quiz_v2 import store

#: Payload fields that describe the right answer. The writer's explanation
#: is the only one: each type's payload model carries the question alone and
#: its key is stored apart (`types.SERVER_OWNED`).
WITHHELD_PAYLOAD = frozenset({"explanation"})

#: Session states in which the main round is over, so no main-round answer
#: can be tried again.
# Not `abandoned`: a left quiz is resumable (§9.2), so Leave must not reveal
# the key of a question the student can still come back and answer.
MAIN_ROUND_OVER = frozenset({store.RETRY, store.COMPLETED})


def is_open(item: dict, session: dict | None) -> bool:
    """True while the student could still earn credit on this question."""
    responses = item.get("responses") or []
    if not responses:
        return True
    session = session or {}
    if str(session.get("status") or "") in MAIN_ROUND_OVER:
        return False
    if str(session.get("entry") or "") in item_rules.ONE_ATTEMPT_ENTRIES:
        return False
    last = responses[-1]
    try:
        attempt = int(last.get("attempt") or 0)
    except (TypeError, ValueError):
        return True
    return (
        last.get("round") == store.MAIN
        and attempt < item_rules.MAX_ATTEMPTS
        and last.get("outcome") in item_rules.TRY_AGAIN_AFTER
    )


def for_client(item: dict, session: dict | None) -> dict:
    """One item row as a client may see it. The row given is not changed."""
    if not is_open(item, session):
        return item
    out = {k: v for k, v in item.items() if k != "key"}
    payload = item.get("payload")
    if isinstance(payload, dict):
        out["payload"] = {
            k: v for k, v in payload.items() if k not in WITHHELD_PAYLOAD}
    if item.get("responses"):
        out["responses"] = [
            {**row, "feedback": item_rules.held_back_feedback(row.get("feedback"))}
            for row in item["responses"]
        ]
    return out


def items_for_client(items: list[dict], session: dict | None) -> list[dict]:
    return [for_client(item, session) for item in items]


__all__ = ["MAIN_ROUND_OVER", "WITHHELD_PAYLOAD", "for_client", "is_open",
           "items_for_client"]
