"""Whether a tutor turn needs course context at all (#639).

`_prepare_chat_run` used to assemble the catalog block, a RAG retrieval and
the graph block on EVERY turn — acknowledgements included. On a "thanks!"
the 0.55 similarity floor drops every chunk anyway, but the embedding call
is paid, three DB reads are paid, and whatever does squeeze past the floor
is prompt tokens spent on a turn that needed none.

This module is the heuristic that decides. #640 replaces it with the typed
decision seam; until then it is deliberately the dumbest thing that can only
be wrong in the cheap direction.

**What this issue does NOT do.** #639 also asked for Gemini explicit context
caching of the shared preamble. That half is moot: the tutor runs on Claude
(ADR 0030, #747), there is no Gemini chat slot left to cache for, and
Anthropic automatic prompt caching already covers the preamble
(`agents/_providers._ANTHROPIC_CACHED_TASKS`). Note that this heuristic does
not fight that caching: the blocks it skips are prefixed onto the USER
message, which is the cacheable prefix's suffix, so skipping them changes no
cached prefix.
"""
from __future__ import annotations

import logging
import re

from services.feature_flags import flag_on

logger = logging.getLogger("routes.learn")

#: Flag gating the skip (`services/feature_flags.py::REGISTRY`). Off = the
#: pre-#639 behaviour, context on every turn. Per student, so a rollout can
#: measure the saving before it is everyone's.
CONDITIONAL_CONTEXT_FLAG = "tutor_conditional_context"

#: Longest message that may be judged contentless. A real question about
#: course material does not fit in 60 characters often, and when it does
#: ("what is a monad?") it is caught by the vocabulary check below, not by
#: this. Belt and braces: it bounds how much text one wrong judgement can
#: cost the student.
MAX_ACK_CHARS = 60

#: Most words a message may have and still be judged contentless. Past this
#: the student is saying something, whatever the words are.
MAX_ACK_WORDS = 8

#: An acknowledgement, a pleasantry or a bare yes/no: a word whose whole
#: meaning is carried by the conversation the model already has in
#: `message_history`. A contentless turn must contain at least ONE of these.
_ACK_WORDS: frozenset[str] = frozenset("""
    ah aha ahh alright amazing appreciate appreciated awesome bye certainly
    cheers clear clearer cool cya done excellent exactly fair fine good
    goodbye got gotcha great haha hahaha heard hello helped helpful helps
    hey hi hmm huh k kk later lol love lovely mhm morning neat nice night
    no nope np oh ok okay oof oops perfect sense sick sorry sounds sure
    sweet ty thank thanks thx understood whoa wow yea yeah yep yes yup
""".split())

#: Words that may appear AROUND an acknowledgement without making the turn
#: substantive ("ok got it", "that makes sense", "thanks so much"). They
#: carry no acknowledgement of their own, which is the point: a message made
#: only of these is not a pleasantry, it is usually a question with its
#: question mark missing — "what does this do" is every one of these words
#: and needs the course's material as much as any other question does.
_FILLER_WORDS: frozenset[str] = frozenset("""
    a all and did do does for get getting i ill im is it its makes many
    much my now of please said see so that thats the this to very was well
    what you youre your
""".split())

_SMALL_TALK = _ACK_WORDS | _FILLER_WORDS

#: Anything in here is content, whatever the words are: a question mark asks
#: for an answer, a digit is a number from a problem, and `$`/backtick/`\\`
#: are the LaTeX and code the tutor's own prompt asks students to use.
_CONTENT_MARKERS = ("?", "$", "`", "\\", "=")

_WORD = re.compile(r"[^\W\d_]+", re.UNICODE)


def needs_course_context(message: str) -> bool:
    """Whether this student turn needs course material, the catalog and the
    graph assembled for it.

    True for anything that is not unmistakably an acknowledgement. The cost
    of a false True is one turn of today's behaviour; the cost of a false
    False is a question answered without the student's course material, so
    the bar for False is high:

      * no content marker (`?`, a digit, LaTeX/code punctuation);
      * at most `MAX_ACK_CHARS` characters and `MAX_ACK_WORDS` words;
      * every word in `_ACK_WORDS` or `_FILLER_WORDS`;
      * and at least one word in `_ACK_WORDS` — filler alone is not an
        acknowledgement, it is a question with its question mark missing.

    A message with no words at all (an emoji, "...", "👍") also needs
    nothing: there is no question in it to retrieve against.
    """
    text = (message or "").strip()
    if not text:
        return False
    if len(text) > MAX_ACK_CHARS:
        return True
    if any(marker in text for marker in _CONTENT_MARKERS):
        return True
    if any(ch.isdigit() for ch in text):
        return True
    words = [w.lower() for w in _WORD.findall(text)]
    if not words:
        # Emoji / punctuation only. Nothing to retrieve against.
        return False
    if len(words) > MAX_ACK_WORDS:
        return True
    if not all(w in _SMALL_TALK for w in words):
        return True
    # Filler alone is not an acknowledgement. "ok got it" is; "what does
    # this do" is the same word class with a missing question mark.
    return not any(w in _ACK_WORDS for w in words)


def should_inject_context(message: str, *, user_id: str) -> bool:
    """`needs_course_context`, gated by the `tutor_conditional_context` flag.

    Flag off (the default) returns True unconditionally — the pre-#639
    behaviour, context on every turn. A flag-read failure is answered by
    `flag_on`'s own fail-closed "off", which here means "inject", so a flag
    store outage can never silently cost a student their course material.
    """
    try:
        if not flag_on(CONDITIONAL_CONTEXT_FLAG, user_id):
            return True
    except Exception:  # noqa: BLE001 — a flag read must never cost a turn its context
        logger.debug(
            "could not read %s; injecting context", CONDITIONAL_CONTEXT_FLAG,
            exc_info=True,
        )
        return True
    if needs_course_context(message):
        return True
    logger.info(
        "tutor turn judged contentless; skipping catalog, retrieval and "
        "graph context (#639)"
    )
    return False
