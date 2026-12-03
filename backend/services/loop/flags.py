"""The loop's loop_state keys and claims, its fixed 409 details, and the
server-side `[ACTION: ...]` cues. (Once the home of the loop's per-student
feature flags, all retired when the learning system became the only tutor.)
"""
from __future__ import annotations


#: Spec §13 A121: loop_state key — True when the last SERVED turn ended with the
#: tutor's own open question (a model teach or feedback turn that rendered its
#: question; never a hint, a pose, a template or a turn that posed a check).
#: The next teach-phase chat message is then the student's reply to it, and
#: that turn opens with the verdict (`_LoopTurn._answer_check_due`). A marker
#: only: the question's text lives in the (encrypted) message history, never here.
OPEN_QUESTION_KEY = "open_question"


#: Spec §13 A138: the server cue of the turn that explains an answered
#: prequestion (trusted route text, like an [ACTION: …] turn's).
_PREQUESTION_CUE = "[ACTION: The student has just answered the prequestion; explain its answer now.]"


_NO_OPEN_PREQUESTION = "no open prequestion"


_NO_OPEN_SELF_EXPLAIN = "no open self-explanation prompt"


_GUESS_IN_FLIGHT = "your guess is being saved; try again in a moment"


#: Spec §13 A138: the help ledger's / learning_reveals' `source` for a
#: prequestion's pose and reveal (learning.help_ledger.SOURCES)
PREQUESTION_SOURCE = "prequestion"


#: Spec §13 A138 (review fix): the answer claim's keys on the card's record
_ANSWER_CLAIM = "answer_claim"


#: C2 / A52: the grading claim's keys on a step or probe item — the claim
#: token, and when it was taken (`state._live` reads `<key>_at`)
_GRADING_CLAIM = "grading_claim"
_GRADING_CLAIM_AT = f"{_GRADING_CLAIM}_at"


#: A38 06(q): the session close claim's keys on the loop-state document
_CLOSE_CLAIM = "close_claim"
_CLOSE_CLAIM_AT = f"{_CLOSE_CLAIM}_at"


#: The three "[ACTION: ...]" texts, copied verbatim from routes/learn.py::_action_turn
#: (:1406–1411), where they are a local dict.
_ACTION_PROMPTS = {
    "hint": "The student asked for a hint. Give a small scaffold or clue without giving away the answer.",
    "confused": "The student said they are confused. Identify the likely point of confusion and re-explain with a different analogy.",
    "skip": "The student wants to skip this concept. Acknowledge and transition to the next recommended concept.",
}
