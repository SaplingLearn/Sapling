"""W2.4 / W2.4b: the low-trust next-probe hint's request-path entry.

``learning.next_probe_hint`` is pure selection. This module opens the latest
graded step's ``reasoning_encrypted`` under the session bind (when plaintext
was not already supplied) and runs ``prefer`` over that prose plus
caller-supplied candidates. Never mastery / never a graph mutation.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence

from learning import check_reason
from learning import next_probe_hint as hint


def preferred_next_question_hash(
    user_id: str | None,
    text: str | None,
    candidates: Sequence[tuple[str, str]],
    *,
    session_id: str | None = None,
    state: Mapping | None = None,
) -> str | None:
    """Preferred next check hash, or ``None``.

    Opens the latest graded step's ``reasoning_encrypted`` (free/teachback only) under
    the session bind when ``text`` is None, then ``learning.next_probe_hint.prefer`` over that
    plaintext + candidates. Never writes mastery or evidence.
    """
    prose = text
    if prose is None:
        prose = check_reason.latest_plaintext(state, session_id)
    return hint.prefer(prose, candidates)
