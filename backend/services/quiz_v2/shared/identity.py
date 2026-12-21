"""Stable identity for one quiz item (#543 addendum E5).

Moved here from ``services/quiz/identity.py`` (quiz-v2 plan Phase 2 step 0):
quiz v2 keys its repetition guard and its item statistics on the same hash,
and Phase 4 deletes the old package. ``services/quiz/identity.py`` re-exports
every name, so nothing that imported it had to change.

Pure: hashlib and services.fingerprint only.

Before this module a generated question had no identity at all: it was
written into the encrypted `quiz_attempts.questions_json` blob, graded, and
forgotten. Nothing could ask "have we asked this before?" (the repetition
guard, E6), "was this grounded in course material?" (E8), or — the audit's
missing-capture #9 — "how often do students across this course miss THIS
question?", because there was nothing to key such an aggregate on.

`question_hash` is that key. The properties it has to hold:

* **Stable across processes, machines and deploys** — a plain SHA-256 over
  normalized text, no salt, no `hash()`, no randomness. A hash that changed
  per process would silently re-key every historical item.
* **Insensitive to presentation** — whitespace, casing and option ORDER are
  noise: the same item with its options rearranged is a repeat, not a new
  question.
* **Sensitive to content** — a different stem, or genuinely different
  answer choices, is a different item.

The `v1` version tag is part of the hashed body on purpose. If the
normalization above ever has to change, bumping the tag makes old and new
identities visibly disjoint instead of quietly colliding across the change.

Truncated to 64 bits: this is a correlation key, not a security boundary
(same reasoning as services/fingerprint.py, whose SEPARATOR this reuses so
option text containing punctuation can't smear across field boundaries).
"""

from __future__ import annotations

import hashlib
from typing import Any, Iterable

from services.fingerprint import SEPARATOR
from services.quiz_v2.shared.text import normalize_text

# 16 hex chars = 64 bits. Item statistics key on this; 64 bits is far past
# the birthday bound for any plausible question corpus.
QUESTION_HASH_LEN = 16

_HASH_VERSION = "v1"

#: Separates the choices from the rest of an item's text in the hashed body.
_CONTENT_MARK = "\x00content"

#: The payload keys whose list is an item's choices, the first one present
#: winning: E5's original identity was the prompt plus this list.
CHOICE_KEYS = ("options", "items", "blocks", "chips")

#: Payload fields that are not the question: which concept it is filed
#: under, where it was grounded (chunk ids, a retrieval score) and the
#: explanation served after the answer. The same question written from
#: another passage, or explained in other words, is still the same question.
NOT_THE_QUESTION = ("concept", "source", "explanation")

#: What a fill item's gap is in its identity and its do-not-repeat line.
BLANK_MARK = "___"

#: How much of an item a do-not-repeat list shows the writer.
MAX_STEM_CHARS = 240


def question_hash(
    stem: Any,
    options: Iterable[Any],
    *,
    content: Iterable[Any] = (),
    length: int = QUESTION_HASH_LEN,
) -> str:
    """Return the stable identity of one quiz item.

    Options are sorted after normalization, so option order does not affect
    identity — but duplicates are NOT collapsed, or a malformed item with a
    repeated option would collide with the distinct-option item it was
    derived from.
    """
    parts = [_HASH_VERSION, normalize_text(stem)]
    parts.extend(sorted(normalize_text(o) for o in options))
    # Everything else the student reads. Appended only when there is some,
    # behind its own marker, so an item made of a stem and options keeps
    # the identity it has always had.
    extra = sorted(t for t in (normalize_text(c) for c in content) if t)
    if extra:
        parts.append(_CONTENT_MARK)
        parts.extend(extra)
    body = SEPARATOR.join(parts)
    # errors="replace": lone surrogates from upstream text handling must not
    # raise here. Identity is metadata hanging off generation, never a gate.
    return hashlib.sha256(body.encode("utf-8", errors="replace")).hexdigest()[:length]


def wire_question_hash(question: Any) -> str | None:
    """Identity of a question in the STORED wire shape, or None if the shape
    has no usable identity.

    Two callers, two reasons this exists:

    * E6's repetition guard reads attempts written BEFORE E5 shipped, whose
      questions carry no `question_hash` — recomputing from the stored stem
      and options gives the guard retroactive coverage on day one.
    * Rows written after E5 carry their own hash, which is TRUSTED over a
      recompute: if the normalization above is ever revised, stored items
      keep the identity they were written with instead of silently re-keying.
    """
    if not isinstance(question, dict):
        return None
    stored = question.get("question_hash")
    if isinstance(stored, str) and stored.strip():
        return stored.strip()
    stem = question.get("question")
    options = question.get("options")
    if not stem or not isinstance(options, list) or not options:
        return None
    texts: list[str] = []
    for opt in options:
        if isinstance(opt, dict):
            if "text" not in opt:
                return None
            texts.append(str(opt.get("text") or ""))
        elif isinstance(opt, str):
            texts.append(opt)
        else:
            return None
    return question_hash(stem, texts)


def _leaves(value: Any) -> list[str]:
    """Every string and number in a payload value, in reading order.

    Booleans are switches (`multi`, `calculation`), not text the student
    reads, and leaving them out keeps an options-only item's old identity.
    """
    if isinstance(value, bool) or value is None:
        return []
    if isinstance(value, str):
        return [value] if value.strip() else []
    if isinstance(value, float) and value.is_integer():
        # 40.0 is the 40 the student sees (JSON keeps the two apart).
        return [repr(int(value))]
    if isinstance(value, (int, float)):
        return [repr(value)]
    if isinstance(value, dict):
        return [leaf for k in sorted(value) for leaf in _leaves(value[k])]
    if isinstance(value, (list, tuple)):
        return [leaf for v in value for leaf in _leaves(v)]
    return []


def _split(payload: dict) -> tuple[str, list[str], list[str]]:
    """A quiz v2 payload as (prompt, choices, the rest of its text)."""
    prompt = str(payload.get("prompt") or "")
    choice_key = next((k for k in CHOICE_KEYS if payload.get(k)), None)
    choices = [str(o) for o in payload[choice_key]] if choice_key else []
    seen = {k: v for k, v in payload.items()
            if k not in ("prompt", choice_key, *NOT_THE_QUESTION)}
    # A shared scenario's stem and chart are read; its id and place in the
    # group are bookkeeping. A picture is its alt text, not its URL.
    if isinstance(seen.get("group"), dict):
        seen["group"] = {k: seen["group"].get(k) for k in ("stem", "chart")}
    if isinstance(seen.get("media"), list):
        seen["media"] = [m.get("alt") if isinstance(m, dict) else m
                         for m in seen["media"]]
    # A fill gap is shown by its place in the sentence, not its id or width.
    if isinstance(seen.get("segments"), list):
        seen["segments"] = [BLANK_MARK if isinstance(s, dict) and "blank" in s else s
                            for s in seen["segments"]]
    return prompt, choices, _leaves(seen)


def payload_hash(payload: dict) -> str:
    """The identity of one quiz v2 item, from what the student sees.

    The prompt alone is not the question for most types: a true/false
    item's prompt is "True or false?" and its statement is the question; a
    fill item's is "Complete the sentence."; a case, a passage, a matching
    or a sorting item carries its substance in fields of its own. Hashing
    only the prompt and the choices made every true/false item on a concept
    the same item, so after one quiz the repeat guard refused each new one
    and a second quiz on the same concepts could not be built.
    """
    prompt, choices, rest = _split(payload if isinstance(payload, dict) else {})
    return question_hash(prompt, choices, content=rest)


def display_stem(payload: dict) -> str:
    """What a do-not-repeat list shows of an item: its prompt and the text
    that makes it this question ("True or false? Crossing over happens in
    prophase II."), capped."""
    prompt, _choices, rest = _split(payload if isinstance(payload, dict) else {})
    text = " ".join(" ".join([prompt, *rest]).split())
    if len(text) > MAX_STEM_CHARS:
        text = text[:MAX_STEM_CHARS - 1].rstrip() + "…"
    return text


__all__ = [
    "CHOICE_KEYS",
    "NOT_THE_QUESTION",
    "QUESTION_HASH_LEN",
    "display_stem",
    "normalize_text",
    "payload_hash",
    "question_hash",
    "wire_question_hash",
]
