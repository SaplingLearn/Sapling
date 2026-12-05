"""Did the student write this, or copy it off the screen? (spec §5.2, §19.4 Q9)

A written answer that quotes a run of the text the student was SHOWN for this
item — its stem, the group's scenario, the passage, the excerpt hint 2 pointed
at, the study-guide section they opened during it — is marked ``copied``.

It is still graded and still scored. What changes is what it is evidence OF:
a copied CORRECT answer counts as **assisted**, at half weight (A164), and the
feedback says "Try putting it in your own words." Copying the passage into the
answer box is a real thing students do, and it tells you nothing about whether
they understood it — but it is not cheating either, and marking it wrong would
teach the wrong lesson.

Three things it deliberately does not do:

* **It never reads text the student could not see.** The model answer, the
  rubric and the accepted phrasings are not in the haystack: an answer that
  matches the model answer is a student who knew it, and calling that "copied"
  would punish exactly the people the system is for.
* **It introduces no new threshold.** The run length is the learning loop's
  own ``LEAK_PROVENANCE_MIN_TOKENS``, and the matching is ``stem_match``'s
  lemma-run match — the same rule and the same primitives the integrity guard
  uses, so re-punctuation, homoglyphs and zero-width characters are already
  handled and a paraphrase already is not.
* **It never reaches the grader.** The flag is derived here and applied to the
  Evidence; the grader sees the student's text as data under the injection
  guard, exactly as before (invariant 8).

Pure: the loop's text primitives and nothing else. No I/O, no model, no
database.
"""

from __future__ import annotations

from collections.abc import Iterable

from learning import params
from learning.stem_match import Folded, tokens

#: Spec §19.4 Q9: the loop's own run length — no new tuned number.
MIN_RUN_TOKENS = params.LEAK_PROVENANCE_MIN_TOKENS

#: The types whose answers are written prose, and so the only ones that CAN
#: be copied (spec §5.2). A picked option is not a quote.
WRITTEN_TYPES: frozenset[str] = frozenset(
    {"short", "fill", "explain", "scenario", "flaw", "case", "dialogue", "compare"}
)


def shown_texts(payload, *, extra: Iterable[str] = ()) -> list[str]:
    """Everything the student had on screen for this item.

    The payload's own fields only — plus whatever the caller adds, which is
    how the hint-2 excerpt and an opened study-guide section get in. A field
    the student cannot see must never be added here: that is the difference
    between "you copied this" and "you knew this".
    """
    texts: list[str] = []
    for name in ("prompt", "stem", "statement", "opening", "persona", "key_points_hint"):
        value = getattr(payload, name, None)
        if isinstance(value, str) and value.strip():
            texts.append(value)
    # A passage, a worked solution's lines, a list of options or blocks: all
    # of them are on the screen, and all of them are quotable.
    for name in ("sentences", "lines", "options", "reasons", "blocks", "items", "chips"):
        value = getattr(payload, name, None)
        if isinstance(value, list):
            texts.extend(v for v in value if isinstance(v, str) and v.strip())
    group = getattr(payload, "group", None)
    if group is not None and getattr(group, "stem", None):
        texts.append(group.stem)
    for part in getattr(payload, "parts", None) or []:
        prompt = getattr(part, "prompt", None)
        if isinstance(prompt, str) and prompt.strip():
            texts.append(prompt)
    texts.extend(t for t in extra if isinstance(t, str) and t.strip())
    return texts


def is_copied(answer_text: str, shown: Iterable[str]) -> bool:
    """Whether `answer_text` quotes a run of anything in `shown`.

    A run of at least MIN_RUN_TOKENS consecutive tokens, matched up to
    inflection on the loop's detection fold — so "the homologous chromosomes
    separate" matches "homologous chromosome separates", and a genuine
    paraphrase does not.
    """
    answer_tokens = tokens(answer_text)
    if len(answer_tokens) < MIN_RUN_TOKENS:
        # Too short to contain a run. Also the reason a one-word answer is
        # never "copied": a student answering "chiasmata" has not plagiarised
        # the word chiasmata.
        return False
    runs = [
        tuple(t.value for t in answer_tokens[i:i + MIN_RUN_TOKENS])
        for i in range(len(answer_tokens) - MIN_RUN_TOKENS + 1)
    ]
    for text in shown:
        folded = Folded.of(text)
        if any(folded.holds(run) for run in runs):
            return True
    return False


def copied_answer(type_key: str, answer_text: str, payload, *,
                  extra_shown: Iterable[str] = ()) -> bool:
    """The flag for one answer: is this type written, and did it quote?

    ``extra_shown`` is what the item's payload does not know about — the
    passage hint 2 pointed at, a study-guide section opened during the item.
    """
    if type_key not in WRITTEN_TYPES or not answer_text.strip():
        return False
    return is_copied(answer_text, shown_texts(payload, extra=extra_shown))


#: Shown with the feedback when an answer was copied. Not a telling-off: the
#: student is told what to do differently, and their score is unchanged.
COPIED_FEEDBACK = "Try putting it in your own words."


__all__ = [
    "COPIED_FEEDBACK",
    "MIN_RUN_TOKENS",
    "WRITTEN_TYPES",
    "copied_answer",
    "is_copied",
    "shown_texts",
]
