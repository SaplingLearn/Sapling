"""Repairs a check-item draft needs no guess to make (spec §13 A37).

Misconception keys and slugs, citation-marker removal, and `repair_draft`,
which runs before `validate_draft`. Pure. Split out of learning/checks.py,
which re-exports every name here.
"""

from __future__ import annotations

import re
import unicodedata

from learning.answer_tokens import (
    answer_run,
    contains_run,
)
from learning.check_models import (
    _MC_REASON,
    _STEP_LINE,
    _STOPWORDS,
    CheckItemDraft,
    OptionDraft,
    _sha256,
    normalize,
)
from learning.params import (
    CHECK_ITEM_STEPWISE_MIN_STEPS,
)

# Closing punctuation an option's text may carry or not ("The loss value." is
# "The loss value").
_OPTION_END = ".,;:!?"


def _option_form(text: str) -> str:
    """How two option texts compare for the option_text rule: whitespace runs
    collapsed, casefolded, closing punctuation dropped — every other character
    kept, so "f'(g(x)) * g'(x)" and "f(g'(x)) * g'(x)" stay two options (the
    A34 answer tokens drop primes and brackets, which is right for a final
    answer's run and wrong here)."""
    return normalize(text).rstrip(_OPTION_END).rstrip()


def _blank(key: str | None) -> bool:
    return not (key or "").strip()


def _shown(value: str) -> str:
    """`value` quoted for a reason or a repair line. create_items joins those
    with "; ", so a model-written key holding one shows it as ", " instead."""
    return repr(value.replace("; ", ", "))


# ── mc_reason misconceptions (A37) ─────────────────────────────────────────
#
# Each distractor states its own misconception, and the item's common wrong
# reasons are read off the distractors (common_wrong), so the one thing left
# to check is that the distractors state DIFFERENT misconceptions under
# DIFFERENT keys. A key is only the misconception's id: when two distractors
# stating different misconceptions share one, or a distractor that states one
# gives no key, code keys it from its own text (misconception_slug) — no
# guess. Two distractors stating the same misconception are not two mistakes,
# and no key makes them so: that draft is dropped. Keys are compared and
# stored in one form, snake_case (wrong_key_form), in every format.

_SLUG_WORD = re.compile(r"[a-z0-9]+")
_APOSTROPHES = str.maketrans("", "", "'\u2019")  # "doesn't" is one word
# How many content words a derived key keeps, and how many hex digits of the
# text's digest tell two derived keys apart. Key-format literals, not loop
# tuning knobs, so they do not live in learning/params.py.
_SLUG_MAX_WORDS = 6
_SLUG_DIGEST_LEN = 8
_SLUG_FALLBACK = "misconception"
# The negations a derived key keeps although _STOPWORDS lists them: without
# its "not", "Thinks recursion does not need a base case." was keyed
# thinks_recursion_need_a_base_case, the opposite mistake (review of A37
# round 4). The "-n't" stems stand for a contraction whose apostrophe is not
# one _APOSTROPHES drops ("doesn`t").
_NEGATIONS = frozenset(
    """
    ain aren cannot couldn didn doesn don hadn hasn haven isn mightn mustn needn
    neither never none nor not nothing shan shouldn wasn weren without won wouldn
    """.split()
)
_SLUG_STOPWORDS = _STOPWORDS - _NEGATIONS
# What a model writes in misconception_text for "none" (compared as option
# texts are). Stored, it read as a common wrong reason: "COMMON WRONG REASON
# k1: N/A" in the grader's prompt (review of A37 round 4).
_NO_MISCONCEPTION = frozenset(
    {"n/a", "na", "none", "null", "nil", "nothing", "tbd", "todo", "unknown", "not applicable"}
)


def _states_misconception(text: str | None) -> bool:
    """Whether a distractor's misconception_text states a mistake at all: a
    letter or digit in any script, and not a placeholder (_NO_MISCONCEPTION)."""
    return any(ch.isalnum() for ch in text or "") and _option_form(text) not in _NO_MISCONCEPTION


def _form_digest(text: str) -> str:
    return _sha256(_option_form(text))[:_SLUG_DIGEST_LEN]


def _ascii_words(text: str) -> list[str]:
    """`text`'s Latin words and numbers: apostrophes dropped, accents folded
    to ASCII, casefolded."""
    folded = unicodedata.normalize("NFKD", text.translate(_APOSTROPHES))
    return _SLUG_WORD.findall(folded.encode("ascii", "ignore").decode("ascii").casefold())


def wrong_key_form(key: str | None) -> str:
    """The form a wrong-reason key is compared and stored in, in every format:
    snake_case — apostrophes dropped, accents folded to ASCII, casefolded, and
    every run of other characters one "_" ("Confuses-Ethos " ->
    "confuses_ethos"); "" for a key with no Latin letter or digit. A key is
    only an id, so writing it this way guesses nothing (review of A37 round
    4: "Foo", "foo" and "foo " had passed as three keys, and 33 of 276 live
    distractor keys were stored in kebab or mixed case beside code's
    snake_case ones)."""
    return "_".join(_ascii_words(key or ""))


def misconception_slug(text: str) -> str:
    """A snake_case key for a misconception, from its own text: its first
    _SLUG_MAX_WORDS words that are not English function words (_STOPWORDS,
    except the _NEGATIONS, which a key keeps so that it never names the
    opposite mistake), accents folded to ASCII, apostrophes dropped;
    "misconception_<digest>" for a text with no Latin letter or digit.
    Deterministic."""
    words = _ascii_words(text)
    content = [w for w in words if w not in _SLUG_STOPWORDS] or words
    if not content:
        return f"{_SLUG_FALLBACK}_{_form_digest(text)}"
    return "_".join(content[:_SLUG_MAX_WORDS])


# The markers agents.check_items.build_prompt puts before each passage: "[chunk
# <id>]" or "[passage]". Never course content — only an agent that copied one
# into its text writes it there, alone or as one bracket listing several ids
# ("[chunk a, chunk b]", "[chunks a and b]"; the live check of the A37 review
# round 2 stored 8 such texts). Copied markers come in runs ("[chunk a],
# [chunk b]", "(see [chunk a] and [chunk b])"), so a run goes as one: markers
# joined by a comma, semicolon, slash, "&", "and", "or" or nothing, with a
# "see"/"cf." before it, and the brackets around it when they hold nothing
# else. No quantifier precedes the first bracket or lead word, so a long
# whitespace run is scanned once per bracket (the whitespace before a run is
# trimmed by _seam, not matched); inside a bracket, ids are parted by a
# separator, never by whitespace alone, so "chunk" as an id or as a prefix is
# decided at once. An id holds no separator character and is taken whole
# (possessive: it never gives back the "and" of "x.and.y"), so where one id
# ends is decided once — when an id could hold "/" or "&", each one after an
# unclosed "[chunk " was read both ways, and 27 slashes took 29 s (third
# review of A37). _unmarked resumes each search near the gap (_resume_at).
_MARKER_ID = r"[^\s\[\],;/&]++"
_MARKER_ID_SEP = r"[ \t]*(?:[,;/&]|and\b|or\b)[ \t]*"
_MARKER = (
    rf"\[(?:chunks?[ \t]+{_MARKER_ID}(?:{_MARKER_ID_SEP}(?:chunks?[ \t]+)?{_MARKER_ID})*"
    r"|passage)\]"
)
_MARKER_RUN = rf"(?:\b(?:see|cf\.?)[ \t]+)?{_MARKER}(?:\s*(?:[,;/&]\s*|(?:and|or)\s+)?{_MARKER})*"
_CHUNK_MARKER = re.compile(rf"[(\[]\s*{_MARKER_RUN}\s*[)\]]|{_MARKER_RUN}", re.IGNORECASE)
# Punctuation that can meet across a removed run, and the marks that end a
# sentence (kept over a comma, semicolon or colon).
_SEAM = ".,;:!?"
_TEXT_FIELDS = ("prompt", "reference_answer", "final_answer")
_TEXT_LISTS = ("rubric", "wrong_texts")


def _seam(left: str, right: str) -> str:
    """`left` + `right` once a marker run between them is gone: the spaces
    before the run go with it, and where punctuation meets across the gap
    one mark stays — left's, unless only right's ends a sentence ("7;" + "."
    is "7."); at the start of the text, right's is dropped."""
    left = left.rstrip(" \t")
    body = right.lstrip()
    mark = body[: len(body) - len(body.lstrip(_SEAM))]
    if not mark:
        return left + right
    core = left.rstrip(_SEAM)
    ours = left[len(core) :]
    if not left.strip():
        return left + body[len(mark) :]
    if not ours:
        return left + body
    end = next((c for c in mark if c in _SENTENCE_END), "")
    if end and not any(c in _SENTENCE_END for c in ours):
        return core + end + body[len(mark) :]
    return left + body[len(mark) :]


_LEAD_WORDS = ("see", "cf.", "cf")


def _resume_at(text: str, pos: int) -> int:
    """Where the next marker search starts once a run ending at `pos` is
    gone: before the whitespace, the "see"/"cf." and the bracket that
    `text[:pos]` ends with, since each can now open a run with the text after
    the gap ("([chunk a] cf. [chunk b])" -> "(cf. [chunk b])" is one bracket
    that holds nothing else). No run started any earlier, so the removals of
    one text read it about once, not once each (8,000 markers took 2 s when
    each removal searched from the start). A marker that removing another
    would complete inside an unclosed bracket ("[chunk x[chunk a]]") is not
    read: the text never held it."""

    def before_space(i: int) -> int:
        while i and text[i - 1].isspace():
            i -= 1
        return i

    pos = before_space(pos)
    for word in _LEAD_WORDS:
        start = pos - len(word)
        if start >= 0 and text[start:pos].casefold() == word:
            if not start or not text[start - 1].isalnum():
                pos = before_space(start)
            break
    return pos - 1 if pos and text[pos - 1] in "([" else pos


def _unmarked(text: str) -> str:
    if not _CHUNK_MARKER.search(text):
        return text
    pos = 0
    while (hit := _CHUNK_MARKER.search(text, pos)) is not None:
        left = text[: hit.start()]
        text = _seam(left, text[hit.end() :])
        # _seam keeps `left` up to its trailing spaces and marks.
        pos = _resume_at(text, len(left.rstrip(" \t").rstrip(_SEAM)))
    return text.strip()


def _remove_markers(draft: CheckItemDraft) -> list[str]:
    """Remove the passage markers from every text `draft` stores, in place;
    the names of the fields that carried one."""
    marked = []
    for name in _TEXT_FIELDS:
        clean = _unmarked(getattr(draft, name))
        if clean != getattr(draft, name):
            setattr(draft, name, clean)
            marked.append(name)
    for name in _TEXT_LISTS:
        clean = [_unmarked(t) for t in getattr(draft, name)]
        if clean != getattr(draft, name):
            setattr(draft, name, clean)
            marked.append(name)
    for option in draft.options:
        for name in ("text", "misconception_text"):
            value = getattr(option, name)
            clean = _unmarked(value) if value is not None else None
            if clean != value:
                setattr(option, name, clean)
                if "options" not in marked:
                    marked.append("options")
    return marked


# A reference's closing sentence names its final answer (A34): "Final answer:".
_FINAL_LABEL = re.compile(r"\bfinal\s+answer\b", re.IGNORECASE)
_SENTENCE_END = (".", "!", "?")


def _closed(reference: str, final_answer: str) -> str:
    """`reference` with A34's closing sentence, "Final answer: <final_answer>.",
    appended — the final answer verbatim, one full stop between sentences."""
    body, answer = reference.rstrip(), final_answer.strip()
    if not body.endswith(_SENTENCE_END):
        body += "."
    return f"{body} Final answer: {answer}" + ("" if answer.endswith(_SENTENCE_END) else ".")


def _keys_from_texts(keys: list[str | None], texts: list[str | None]) -> dict[int, str]:
    """The key-from-text repair of repair_draft over one list of wrong
    reasons — an mc_reason draft's distractors, or a free or teachback
    draft's wrong_keys paired with wrong_texts: index -> the key derived from
    that reason's own text (misconception_slug; with the text's digest
    appended when another reason already holds it), for each key whose
    wrong_key_form is blank (no key, or none with a Latin letter or digit) or
    shared with another reason's key. {} unless every text states a
    misconception and no two state the same one: each key is then only the
    id of a stated text, so deriving it guesses nothing and keeps every key
    distinct."""
    if not all(_states_misconception(t) for t in texts):
        return {}
    said = [_option_form(t) for t in texts]
    if len(set(said)) != len(said):
        return {}
    held = [wrong_key_form(k) for k in keys]
    taken = {form for form in held if form and held.count(form) == 1}
    derived: dict[int, str] = {}
    for i, (form, text) in enumerate(zip(held, texts, strict=True)):
        if form and held.count(form) == 1:
            continue
        slug = misconception_slug(text)
        key = next((k for k in (slug, f"{slug}_{_form_digest(text)}") if k not in taken), None)
        if key is None:  # a digest collision: left for validation to drop
            continue
        taken.add(key)
        derived[i] = key
    return derived


def _had(key: str | None) -> str:
    """What a reason re-keyed by _keys_from_texts had, for its repair line."""
    form = wrong_key_form(key)
    if form:
        return f"the shared key {_shown(form)}"
    if _blank(key):
        return "no key"
    return f"the key {_shown(key)}, which has no Latin letter or digit"


def _rekey_misconceptions(options: list[OptionDraft]) -> list[str]:
    """The misconception_key repair of repair_draft, in place on `options`
    (exactly one of them marked correct); one line per distractor keyed."""
    numbered = [(n, o) for n, o in enumerate(options, start=1) if not o.is_correct]
    derived = _keys_from_texts(
        [o.misconception_key for _, o in numbered], [o.misconception_text for _, o in numbered]
    )
    lines = []
    for i, key in derived.items():
        n, option = numbered[i]
        was = _had(option.misconception_key)
        option.misconception_key = key
        lines.append(
            f"misconception_key: option {n} had {was}, so it was keyed {_shown(key)} from its "
            "own misconception_text (repaired)"
        )
    return lines


def _repair_wrong_keys(draft: CheckItemDraft) -> list[str]:
    """The wrong_keys repair of repair_draft for a free or teachback draft,
    in place on `draft`; one line per key rewritten. As for mc_reason
    distractors: a key with a form of its own is written in that form, and
    one whose form is blank or shared with another key is keyed from its own
    wrong text (_keys_from_texts) when the two lists are paired."""
    keys, texts = draft.wrong_keys, draft.wrong_texts
    forms = [wrong_key_form(k) for k in keys]
    lines = []
    for i, (key, form) in enumerate(zip(keys, forms, strict=True)):
        if form and form != key and forms.count(form) == 1:
            keys[i] = form
            lines.append(
                f"wrong_keys: key {_shown(key)} was written in snake_case as {_shown(form)} "
                "(repaired)"
            )
    if len(keys) != len(texts):
        return lines
    for i, key in _keys_from_texts(keys, texts).items():
        was = _had(keys[i])
        keys[i] = key
        lines.append(
            f"wrong_keys: wrong reason {i + 1} had {was}, so it was keyed {_shown(key)} from its "
            "own wrong text (repaired)"
        )
    return lines


def _snake_case_keys(options: list[OptionDraft]) -> list[str]:
    """The distractor half of the key-form repair of repair_draft, in place on
    `options`; one line per key rewritten. A key with no Latin letter or digit,
    or one whose form another distractor's key shares, is left for the
    misconception_key repair (_keys_from_texts), which keys it from its own
    misconception_text."""
    forms = [wrong_key_form(o.misconception_key) for o in options if not o.is_correct]
    lines = []
    for n, option in enumerate(options, start=1):
        key = option.misconception_key
        form = wrong_key_form(key)
        if option.is_correct or not form or form == key or forms.count(form) > 1:
            continue
        option.misconception_key = form
        lines.append(
            f"misconception_key: option {n}'s key {_shown(key)} was written in snake_case as "
            f"{_shown(form)} (repaired)"
        )
    return lines


def repair_draft(draft: CheckItemDraft) -> tuple[CheckItemDraft, list[str]]:
    """`draft` with the repairs that need no guess made (§13 A37), and one
    line per repair, led by the rule it satisfies. The input is never mutated.

    correct_misconception — an mc_reason draft with EXACTLY one option marked
    is_correct whose misconception_key or misconception_text is not null (a
    value, or "") gets both cleared: is_correct is explicit, so which option
    is correct is not in doubt, and A34's rule that final_answer equal the
    correct option's text still cross-checks the flag.

    misconception_key / wrong_keys — a key is only an id, so a key with a
    Latin letter or digit is written in its snake_case form (wrong_key_form):
    each distractor's key in an mc_reason draft with exactly one option marked
    is_correct, and each wrong key of a free or teachback draft, unless
    another's key has the same form (a shared key, below). Then, in an
    mc_reason draft with exactly one option marked is_correct where every
    distractor states a misconception_text and no two state the same one, or
    in a free or teachback draft whose wrong_keys and wrong_texts are paired
    where every wrong text states a misconception and no two state the same
    one, a key that is blank in that form (none, or none with a Latin letter
    or digit: "误解") or shared with another is keyed from its own text
    (misconception_slug; a key another already holds gets the text's digest
    appended; _keys_from_texts). Each wrong reason is stated, so its key is
    only an id: re-keying guesses nothing, and every key stays distinct. A
    draft where two reasons state one misconception, or one states none, is
    left as it is and dropped.

    final_answer — an mc_reason reference that names no "Final answer" and
    does not contain the final answer gets A34's closing sentence, "Final
    answer: <final_answer>.", when exactly one option is marked is_correct and
    final_answer is that option's text: the draft states its answer twice,
    explicitly and in agreement, and only the sentence quoting it is missing.
    A reference whose closing sentence names something else is a
    contradiction, not an omission, and stays dropped. So does a reference
    that contains any distractor's text anywhere: it may be arguing for that
    option, and telling an endorsement from a rebuttal would be a guess. So
    does a free or teachback reference, whose final answer has no second
    statement to agree with (A34's containment check is what ties it to the
    reference).

    chunk_marker — a "[chunk <id>]" or "[passage]" marker the agent copied
    from its prompt into any text the item stores (prompt, reference, final
    answer, rubric, wrong texts, option texts) is removed, in every format:
    it is the prompt builder's, never course content, and the reference
    reaches the grader and the tutor's H4/H6 hint payloads. A run of markers
    goes as one, with its separators, a "see"/"cf." before it and brackets
    that held nothing else, and where punctuation meets across the gap one
    mark stays, so no "Afro-Eurasia.," or "(,)." is left behind. chunk_ids is
    untouched. Runs first, so every other rule reads the clean text.

    stepwise — a draft that claims `stepwise` while its reference has fewer
    than CHECK_ITEM_STEPWISE_MIN_STEPS numbered lines drops the claim: code
    measures the reference, and an item that is not stepwise only stops being
    an H4 sibling candidate (A17).

    Nothing else is repaired: which option is correct (none or several
    marked) is never inferred, a distractor's missing misconception is never
    invented, and two distractors stating one misconception are never told
    apart."""
    fixed = draft.model_copy(deep=True)
    repairs: list[str] = []
    marked = _remove_markers(fixed)
    if marked:
        repairs.append(
            f"chunk_marker: the {', '.join(marked)} carried a [chunk <id>] or [passage] "
            "marker, which was removed (repaired)"
        )
    correct = [o for o in fixed.options if o.is_correct]
    mc_one = fixed.format == _MC_REASON and len(correct) == 1
    if mc_one and (
        correct[0].misconception_key is not None or correct[0].misconception_text is not None
    ):
        n = fixed.options.index(correct[0]) + 1
        correct[0].misconception_key = correct[0].misconception_text = None
        repairs.append(
            f"correct_misconception: option {n} is marked correct, so its misconception "
            "was cleared (repaired)"
        )
    if mc_one:
        repairs.extend(_snake_case_keys(fixed.options))
        repairs.extend(_rekey_misconceptions(fixed.options))
    if fixed.format != _MC_REASON:
        repairs.extend(_repair_wrong_keys(fixed))
    final = answer_run(fixed.final_answer)
    reference = answer_run(fixed.reference_answer)
    if (
        mc_one
        and final
        and final == answer_run(correct[0].text)
        and fixed.reference_answer.strip()
        and not _FINAL_LABEL.search(fixed.reference_answer)
        and not contains_run(reference, final)
        and not any(
            contains_run(reference, answer_run(o.text)) for o in fixed.options if not o.is_correct
        )
    ):
        fixed.reference_answer = _closed(fixed.reference_answer, fixed.final_answer)
        repairs.append(
            "final_answer: the reference had no closing 'Final answer:' sentence, so one "
            "quoting the option marked correct was appended (repaired)"
        )
    if fixed.stepwise:
        steps = len(_STEP_LINE.findall(fixed.reference_answer))
        if steps < CHECK_ITEM_STEPWISE_MIN_STEPS:
            fixed.stepwise = False
            repairs.append(
                f"stepwise: the reference has {steps} numbered step(s), fewer than "
                f"{CHECK_ITEM_STEPWISE_MIN_STEPS}, so the stepwise claim was dropped (repaired)"
            )
    return (fixed, repairs) if repairs else (draft, [])
