"""One line per session for the Tutor's session list (the course page's
"Six artifacts: a worked example, a step-through…" / "Reached Proficient").

Built in code from what the app already stores, never by a model and never
from the student's words: the level a wrapped-up loop session moved a concept
to (`sessions.close_json`'s `concepts`, decrypted under its bind and read for
the two probabilities only) and the KINDS of the artifacts made in it (the
plaintext `tutor_artifacts.kind`). The line names a level word and artifact
kinds, so it carries no course text, concept name or answer.
"""
from __future__ import annotations

import logging

from learning.bkt import LEVEL_WORDS, band
from services.encryption import bind, decrypt_json_column
from services.tutor_artifacts import STORED_ARTIFACT_KINDS, artifact_noun

logger = logging.getLogger("sapling.tutor.summary_line")

_BAND_ORDER = ("novice", "develop", "profic")

_COUNT_WORDS = ("Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten")


def _reached(row: dict) -> str | None:
    """The highest band a closed session moved any concept UP into, or None."""
    if row.get("close_json") is None:
        return None
    try:
        record = decrypt_json_column(row.get("close_json"), bind=bind("sessions", "close_json", row)) or {}
    except (ValueError, TypeError, KeyError):  # an unreadable close is no line, never a failed list
        logger.warning("session close unreadable for its summary line")
        return None
    best = -1
    for delta in record.get("concepts") or []:
        try:
            before, after = band(float(delta["p_before"])), band(float(delta["p_after"]))
        except (KeyError, TypeError, ValueError):
            continue
        if _BAND_ORDER.index(after) > _BAND_ORDER.index(before):
            best = max(best, _BAND_ORDER.index(after))
    return f"Reached {LEVEL_WORDS[_BAND_ORDER[best]]}" if best >= 0 else None


def _artifacts(kinds: list[str]) -> str | None:
    # every kind a chat makes, each named as the artifact registry names it
    known = [k for k in kinds if k in STORED_ARTIFACT_KINDS]
    if not known:
        return None
    n = len(known)
    count = _COUNT_WORDS[n] if n < len(_COUNT_WORDS) else str(n)
    phrases = [artifact_noun(k) or k for k in dict.fromkeys(known)]
    listed = phrases[0] if len(phrases) == 1 else ", ".join(phrases[:-1]) + " and " + phrases[-1]
    return f"{count} artifact{'s' if n != 1 else ''}: {listed}"


def summary_line(row: dict, kinds: list[str]) -> str | None:
    """The row's line: a level reached first, else what was made, else None."""
    return _reached(row) or _artifacts(kinds)
