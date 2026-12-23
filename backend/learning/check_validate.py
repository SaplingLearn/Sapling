"""Check-item draft validation and what a valid draft is stored as (spec §3.4;
§13 A17, A22, A34, A37, A75, A77).

`validate_draft` names every remaining fault by its rule; `stored_rubric`
and `lettered_options` turn a valid draft into its stored form. Pure. Split
out of learning/checks.py, which re-exports every name here.
"""

from __future__ import annotations

import hashlib
import hmac
import math
import re
import string
from collections.abc import Iterable, Sequence
from decimal import Decimal, InvalidOperation

from learning.answer_tokens import (
    _EXPONENT,
    AnswerToken,
    answer_run,
    answer_tokens,
    contains_run,
)
from learning.check_models import (
    _DETERMINERS,
    _HYPHEN,
    _IES,
    _LEAK_TOKEN,
    _MC_REASON,
    _MIN_TOKEN_LEN,
    _NUMERIC,
    _PLURAL_ENDINGS,
    _STEP_LINE,
    _VOWELS,
    _WORD,
    _Y,
    CheckItemDraft,
    Option,
    OptionDraft,
    RubricItem,
    common_wrong,
    normalize,
    question_hash,
)
from learning.check_repair import (
    _OPTION_END,
    _blank,
    _option_form,
    _shown,
    _states_misconception,
    wrong_key_form,
)
from learning.params import (
    CHECK_ITEM_ANSWER_KINDS,
    CHECK_ITEM_DIFFICULTIES,
    CHECK_ITEM_FINAL_ANSWER_MAX_TOKENS,
    CHECK_ITEM_FORMATS,
    CHECK_ITEM_MC_OPTIONS,
    CHECK_ITEM_MIN_RUBRIC,
    CHECK_ITEM_MIN_WRONG,
    CHECK_ITEM_STEPWISE_MIN_STEPS,
)

# ── validation ─────────────────────────────────────────────────────────────


def _words(value) -> str:
    """normalize(), then punctuation dropped: the word sequence of a text."""
    return " ".join(_WORD.findall(normalize(value)))


def _leak_tokens(value) -> str:
    """normalize(), then the _LEAK_TOKEN sequence, space-joined."""
    return " ".join(_LEAK_TOKEN.findall(normalize(value)))


def leak_in_prompt(prompt, reference_answer) -> bool:
    """True when the (normalized, non-empty) reference answer appears verbatim
    inside the (normalized) prompt, compared as whole tokens: sentence
    punctuation is ignored, so a reference ending in "." still leaks into a
    prompt that continues the sentence, while math operators and decimals are
    kept, so "x = 2" does not leak into "Solve x + 2 = 4"."""
    ref = _leak_tokens(reference_answer)
    if not ref:
        return False
    return f" {ref} " in f" {_leak_tokens(prompt)} "


def _finite_float(text: str) -> float | None:
    try:
        value = float(text)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


def is_finite_number(text) -> bool:
    """Whether `text` reads as one finite number — validate_draft's own
    reading of a numeric canonical_answer (spec §13 A140: the varied drafter
    states the canonical value and code reads the answer kind from it)."""
    return _finite_float(text) is not None


def numbered_steps(reference: str | None) -> int:
    """How many numbered step lines ('1.' or '2)' at a line start) a
    reference holds — the count the `stepwise` rules read (A17/A22; spec §13
    A140: the varied drafter numbers its steps and code reads them)."""
    return len(_STEP_LINE.findall(reference or ""))


# An option named by its letter — "option B", "choice (C)", "Options B and D",
# "Options: A. …", "Option B's claim", "option (b)", "option d". Code letters
# the options after validation (A37), so a letter the agent wrote names
# nothing, and a reference that says "Option A is correct" would tell the
# grader the wrong option once code moved it. Only a letter code assigns
# (A–D for CHECK_ITEM_MC_OPTIONS = 4) counts, right after the word: in
# brackets in either case; bare, uppercase or b–d, standing alone or as a
# possessive ("B's"). A bare lowercase "a" is the article ("option a student
# picks") unless a ")" follows it; "optional", "option, A-level", "option
# B-tree" and "the option I prefer" do not count. A bare "(A)" with no
# "option" before it is not read: a stem names its variables that way ("the
# area of a circle (A)").
_OPTION_LETTERS = string.ascii_uppercase[:CHECK_ITEM_MC_OPTIONS]
_ALONE = r"(?![\w-]|['\u2019](?!s\b))"  # nothing word-like follows, a possessive 's aside
_LETTER_REF = re.compile(
    r"\b(?i:options?|choices?)\s*:?\s*(?:"
    rf"[(\[](?i:[{_OPTION_LETTERS}])[)\]]"  # (b), [C]
    rf"|[{_OPTION_LETTERS}][).:]?{_ALONE}"  # B, B), B., B's
    rf"|[{_OPTION_LETTERS[1:].lower()}]{_ALONE}"  # b, c, d
    rf"|[{_OPTION_LETTERS.lower()}]\){_ALONE}"  # a), b)
    ")"
)


# The model's own working, written into an mc_reason reference instead of a
# model answer (third review of A37): "Let's assume 'Appeal to Fear' is an
# option.", "I must generate options." — the planning "let's"/"let me", or
# the pronoun "I" (at the start of a sentence or clause, so "DNA polymerase I
# can" and "World War I will" are not it) with a verb of planning or doubt.
# The reference is the grader's gold standard and reaches the H4/H6 hint
# payloads, so such a draft is dropped. Measured on the 877 references the
# A37 runs recorded: 5 of 763 mc_reason references match, every one of them
# deliberation, and 0 of 114 free or teachback ones. "Let us write …" and
# "Let x be …" are a derivation's idiom and do not count. The words the rule
# reads (the named group: "let's", "I will") are not working when they lie
# inside a verbatim quote of the final answer, of an option's text or of a
# line the stem puts in quote marks: A37's closing "Final answer: I will visit
# Paris." quotes a language item's answer, and "I think, therefore I am" is a
# quotation (`_working`). A quote is compared with ' and ’ as one character
# and without the quote marks that wrap it, as A34's final-answer check reads
# the closing sentence.
_DELIBERATION = re.compile(
    r"\b(?P<let>(?i:let['’]s|let\s+me))\b"
    r"|(?:^|[.!?:;,]\s+|\b(?i:so|and|but|then|now|here|first|next)\s+)"
    r"(?P<i>I(?:['’](?:ll|m\s+going)|\s+(?:will|must|need|think|should|have\s+to)))\b"
)


# Curly quote marks and apostrophes, folded to straight ones one character
# for one, so a folded text keeps every offset of the original.
_QUOTE_FOLD = str.maketrans("\u2018\u2019\u201c\u201d", "''\"\"")
_QUOTE_MARKS = "\"'"
# A line the stem puts in quote marks (on folded text). A single quote mark
# opens only where no letter precedes it and closes only where none follows,
# so a possessive or a contraction ("Descartes' view", "isn't") opens none.
_STEM_QUOTE = re.compile(r'"([^"]+)"|(?<!\w)\'(.+?)\'(?!\w)')


def _stem_quotes(prompt: str | None) -> list[str]:
    """The lines `prompt` puts in quote marks."""
    return [a or b for a, b in _STEM_QUOTE.findall((prompt or "").translate(_QUOTE_FOLD))]


def _quoted_spans(reference: str, texts: Iterable[str]) -> list[tuple[int, int]]:
    """Where `reference` quotes one of `texts` verbatim: whole words, case
    and whitespace runs aside, ' and ’ (and " and “ ”) as one character, the
    text's wrapping quote marks and closing punctuation dropped."""
    folded = reference.translate(_QUOTE_FOLD)
    spans: list[tuple[int, int]] = []
    for text in texts:
        bare = (text or "").translate(_QUOTE_FOLD).strip()
        words = (
            bare.lstrip(_QUOTE_MARKS).rstrip(_QUOTE_MARKS + _OPTION_END + string.whitespace).split()
        )
        if not words:
            continue
        quote = r"(?<!\w)" + r"\s+".join(map(re.escape, words)) + r"(?!\w)"
        spans.extend(m.span() for m in re.finditer(quote, folded, re.IGNORECASE))
    return spans


def _working(draft: CheckItemDraft) -> re.Match | None:
    """The first `_DELIBERATION` match in an mc_reason reference whose words
    do not lie wholly inside a quote of the final answer, an option's text or
    a line the stem puts in quote marks. Only a quote that holds the whole
    match hides it, so an option "I" never hides "So I think", and working
    beside a quote is still found."""
    reference = draft.reference_answer
    quoted = _quoted_spans(
        reference,
        [
            draft.final_answer,
            *(o.text for o in draft.options or ()),
            *_stem_quotes(draft.prompt),
        ],
    )
    for match in _DELIBERATION.finditer(reference):
        start, end = match.span("let") if match.group("let") else match.span("i")
        if not any(q_start <= start and end <= q_end for q_start, q_end in quoted):
            return match
    return None


#: The A37 option rules, by the word each reason of `_option_reasons` leads with.
MC_OPTION_RULES = (
    "option_count",
    "one_correct",
    "correct_misconception",
    "misconception_key",
    "misconception_text",
    "option_text",
    "letter",
)


def _misconception_reasons(options: list[OptionDraft]) -> list[str]:
    """correct_misconception, misconception_key and misconception_text:
    the correct option states none; every distractor states one (a text
    with no letter or digit, or a placeholder such as "N/A", states none),
    under a snake_case key of its own (keys compared in wrong_key_form, so
    "Foo" and "foo " are one key), and no two distractors state the same one
    (compared as option texts are: whitespace, case and closing punctuation
    aside)."""
    reasons = []
    keyed: dict[str, int] = {}
    stated: dict[str, int] = {}
    for n, option in enumerate(options, start=1):
        key, said = option.misconception_key, option.misconception_text
        if option.is_correct:
            if not (_blank(key) and _blank(said)):
                reasons.append(
                    f"correct_misconception: option {n} is marked correct and carries a "
                    "misconception (the correct option has none)"
                )
            continue
        form = wrong_key_form(key)
        if _blank(key):
            reasons.append(f"misconception_key: option {n} has no misconception_key")
        elif not form:
            reasons.append(
                f"misconception_key: option {n}'s key {_shown(key)} has no Latin letter or digit"
            )
        elif form in keyed:
            reasons.append(
                f"misconception_key: options {keyed[form]} and {n} share misconception_key "
                f"{_shown(form)} (each distractor has its own)"
            )
        else:
            keyed[form] = n
            if key != form:
                reasons.append(
                    f"misconception_key: option {n}'s key {_shown(key)} is not snake_case "
                    f"({_shown(form)})"
                )
        if _blank(said):
            reasons.append(f"misconception_text: option {n} has no misconception_text")
            continue
        if not _states_misconception(said):
            reasons.append(
                f"misconception_text: option {n} states no misconception ({_shown(said)})"
            )
            continue
        form = _option_form(said)
        if form in stated:
            reasons.append(
                f"misconception_text: options {stated[form]} and {n} state the same misconception"
            )
        else:
            stated[form] = n
    return reasons


def _option_reasons(draft: CheckItemDraft) -> list[str]:
    """The A37 option rules of an mc_reason draft, each reason led by its
    rule word (MC_OPTION_RULES). Options are numbered from 1 as the agent
    wrote them."""
    options = draft.options
    reasons = []
    if len(options) != CHECK_ITEM_MC_OPTIONS:
        reasons.append(
            f"option_count: {len(options)} options, but mc_reason needs exactly "
            f"{CHECK_ITEM_MC_OPTIONS}"
        )
    correct = [n for n, o in enumerate(options, start=1) if o.is_correct]
    if len(correct) != 1:
        reasons.append(f"one_correct: {len(correct)} options marked is_correct, not exactly 1")
    reasons.extend(_misconception_reasons(options))
    seen: dict[str, int] = {}
    for n, option in enumerate(options, start=1):
        form = _option_form(option.text)
        if not answer_run(option.text):
            reasons.append(f"option_text: option {n} states nothing")
        elif form in seen:
            reasons.append(f"option_text: options {seen[form]} and {n} read the same")
        else:
            seen[form] = n
    for field in ("prompt", "reference_answer"):
        hit = _LETTER_REF.search(getattr(draft, field))
        if hit:
            reasons.append(
                f"letter: the {field} names an option by its letter ({hit.group(0)!r}), "
                "but code letters the options"
            )
    return reasons


#: The criterion code appends to every stored mc_reason rubric (§13 A37,
#: review): the grader checks each criterion strictly, and this one fails a
#: reason that only restates the chosen option. Without it a correct pick plus
#: "Because the answer is <option text>" passed 5 of 6 live items (the review)
#: and 21 of 28 stored items the fixer graded directly, since a correct option
#: often carries its own justification and the model's criteria can be met by
#: the pick; with it, 2 of 28, while the reference's own reason still passed 27
#: of 28. Its wording is measured: a version asking for a fact "the final
#: answer's own words do not already state" failed 9 of 12 reference reasons.
MC_REASON_CRITERION = (
    "The reason supports the choice with at least one fact, cause, mechanism or piece of "
    "evidence. A reason that only repeats or rewords the chosen answer earns no."
)


def stored_rubric(draft: CheckItemDraft) -> list[RubricItem]:
    """The rubric an item is stored with: the draft's non-blank criteria as
    r1..rn, then — on an mc_reason item — MC_REASON_CRITERION as r(n+1). It is
    not the model's, so it never counts toward CHECK_ITEM_MIN_RUBRIC."""
    return rubric_entries(draft.rubric, draft.format)


def rubric_entries(criteria: Iterable[str], format: str) -> list[RubricItem]:
    """`stored_rubric` over content criteria and a format: the non-blank
    criteria as r1..rn, then MC_REASON_CRITERION on an mc_reason item. The
    A119 alignment rewrites a stored item's rubric with it, so a trimmed
    rubric is numbered and closed exactly as a freshly stored one."""
    rubric = [
        RubricItem(id=f"r{i}", text=text)
        for i, text in enumerate((t for t in criteria if t.strip()), start=1)
    ]
    if format == _MC_REASON:
        rubric.append(RubricItem(id=f"r{len(rubric) + 1}", text=MC_REASON_CRITERION))
    return rubric


def content_criteria(item) -> list[str]:
    """A stored item's (decrypted CheckItem's) own criteria: its rubric texts
    without the system-appended MC_REASON_CRITERION of an mc_reason item —
    what the A119 alignment check judges."""
    return [
        r.text
        for r in getattr(item, "rubric", None) or []
        if not (getattr(item, "format", None) == _MC_REASON and r.text == MC_REASON_CRITERION)
    ]


def lettered_options(draft: CheckItemDraft, *, slot_key: bytes) -> tuple[list[Option], str]:
    """The stored options of a valid mc_reason draft and the correct letter
    (§13 A37): the distractors in the order the agent wrote them, the correct
    option inserted at a slot drawn from HMAC-SHA256(slot_key, question_hash)
    — uniform over the slots, stable for a prompt (a re-run upserts the same
    letters), never the agent's choice, and secret: the client is sent the
    question_hash, so a slot computed from it alone would give the answer
    away — then lettered A, B, C, … in that order. `slot_key` is the server's
    secret (the service derives it from ENCRYPTION_KEY); there is no default.
    The correct option stores no wrong_key; a distractor stores its
    misconception_key, the key common_wrong stores its misconception under.
    Raises ValueError unless exactly one option is marked correct
    (validate_draft first) or on an empty key."""
    if not isinstance(slot_key, bytes) or not slot_key:
        raise ValueError("slot_key must be the non-empty server secret (bytes)")
    correct = [o for o in draft.options if o.is_correct]
    if len(correct) != 1:
        raise ValueError(f"{len(correct)} options marked is_correct: exactly 1 must be")
    distractors = [o for o in draft.options if not o.is_correct]
    digest = hmac.new(slot_key, question_hash(draft.prompt).encode("ascii"), hashlib.sha256)
    slot = int(digest.hexdigest(), 16) % len(draft.options)
    ordered = distractors[:slot] + correct + distractors[slot:]
    options = [
        Option(letter=letter, text=o.text, wrong_key=None if o.is_correct else o.misconception_key)
        for letter, o in zip(string.ascii_uppercase, ordered, strict=False)
    ]
    return options, options[slot].letter


def _decimal(text: str) -> Decimal | None:
    try:
        return Decimal(text.strip())
    except (InvalidOperation, ValueError):
        return None


_E_NOTATION = ("e",)
_TIMES_TEN = ("10", _EXPONENT)
_X_TIMES_TEN = ("x", *_TIMES_TEN)
_SIGNS = ("-", "+")
_RELATIONS = frozenset({"=", "≈"})
_FRACTION = "/"


# The most tokens an exponent spans after its number: "x", "10", "^", a sign
# and the digits.
_EXPONENT_SPAN = len(_X_TIMES_TEN) + 2


def _exponent(after: Sequence[str]) -> tuple[str, int]:
    """The integer exponent written right after a number ("e23", "× 10^23",
    "x 10^-3"), as text, and how many tokens of `after` it spans; ("0", 0)
    when there is none."""
    for lead in (_E_NOTATION, _TIMES_TEN, _X_TIMES_TEN):
        if tuple(after[: len(lead)]) != lead:
            continue
        rest = list(after[len(lead) : _EXPONENT_SPAN])
        sign = rest.pop(0) if rest and rest[0] in _SIGNS else ""
        if rest and rest[0].isdigit():
            return sign + rest[0], len(lead) + len(sign) + 1
    return "0", 0


def written_value(values: Sequence[str], i: int) -> tuple[Decimal | None, int]:
    """The magnitude of the number `values[i]` (answer-token values) scaled by
    an exponent written right after it ("2.5 × 10^-3" and "2.5e-3" are
    0.0025), and the index of the last token it spans (i when there is no
    exponent). Reads at most _EXPONENT_SPAN tokens, so a scan over every
    number stays linear."""
    exponent, used = _exponent(values[i + 1 : i + 1 + _EXPONENT_SPAN])
    return _decimal(f"{values[i]}e{exponent}"), i + used


def _stated_value(tokens: list[AnswerToken]) -> Decimal | None:
    """The value a numeric final answer states: the first number after its
    last '=' or '≈' (from the start when it has none, so "v_0 = 5 m/s" states
    5, not the subscript), negative after a '-', the quotient when '/' and a
    second number follow it ("1/2" states 0.5; "m/s" is no fraction), else
    scaled by an exponent written right after it; None when it states no
    number (or divides by zero)."""
    values = [t.value for t in tokens]
    start = max((i + 1 for i, v in enumerate(values) if v in _RELATIONS), default=0)
    for i in range(start, len(tokens)):
        if not tokens[i].number:
            continue
        sign = "-" if i and values[i - 1] == "-" else ""
        if values[i + 1 : i + 2] == [_FRACTION] and i + 2 < len(tokens) and tokens[i + 2].number:
            numerator, denominator = _decimal(f"{sign}{values[i]}"), _decimal(values[i + 2])
            return numerator / denominator if numerator is not None and denominator else None
        value, _ = written_value(values, i)
        return -value if sign and value is not None else value
    return None


def stated_value(text: str | None) -> Decimal | None:
    """The value a numeric answer states, read by the A34 final-answer rule
    (`_stated_value`): "v = 5 m/s" states 5, "1/2" 0.5, "2.5 × 10^-3" 0.0025;
    None when it states no number. The A124 key check reads the independent
    solve's numeric answer with it."""
    return _stated_value(answer_tokens(text))


def _correct_option_text(draft: CheckItemDraft) -> str | None:
    correct = [o.text for o in draft.options if o.is_correct]
    return correct[0] if len(correct) == 1 else None  # else the one_correct rule reports it


def _unhyphenated(run: tuple[str, ...]) -> tuple[str, ...]:
    """`run` with every '-' between two words dropped: "base-case" is spelled
    "base case" (between numbers or symbols a '-' is an operator and stays)."""
    return tuple(
        t
        for i, t in enumerate(run)
        if not (
            t == _HYPHEN and 0 < i < len(run) - 1 and run[i - 1].isalpha() and run[i + 1].isalpha()
        )
    )


def _number_forms(a: str, b: str) -> bool:
    """Whether one word is the other's regular plural ("case" / "cases",
    "class" / "classes", "fallacy" / "fallacies" after a consonant, never
    "relay" / "relaies"); a word shorter than _MIN_TOKEN_LEN has none ("i" /
    "is", "a" / "as")."""
    short, long = sorted((a, b), key=len)
    if len(short) < _MIN_TOKEN_LEN or not short.isalpha():
        return False
    forms = {short + ending for ending in _PLURAL_ENDINGS}
    if short.endswith(_Y) and short[-2] not in _VOWELS:
        forms.add(short[: -len(_Y)] + _IES)
    return long in forms


def _in_a_spelling(concept: tuple[str, ...], run: tuple[str, ...]) -> bool:
    """Whether `run` occurs in the concept name as a hint may spell it: word
    for word, except that the name's LAST word may take the other number
    ("base cases" for "Base Case"; "bases" is in no spelling of it)."""
    k, last = len(run), len(concept) - 1
    return bool(run) and any(
        all(
            c == r or (i + j == last and _number_forms(c, r))
            for j, (c, r) in enumerate(zip(concept[i : i + k], run, strict=True))
        )
        for i in range(len(concept) - k + 1)
    )


def _names_the_concept(run: tuple[str, ...], concept: tuple[str, ...]) -> bool:
    """Whether a final answer is (part of) the concept name as a hint may
    spell it — a determiner aside, a hyphen between words as a space, the
    name's last word in either number: "The base case.", "Base cases" and
    "the base-case" name "Base Case" as surely as "base case" does, and each
    would block every hint that says it. An irregular plural ("matrices" for
    "Matrix") is another word to this rule."""
    run, concept = _unhyphenated(run), _unhyphenated(concept)
    if _in_a_spelling(concept, run):
        return True
    core = tuple(t for t in run if t not in _DETERMINERS)
    return _in_a_spelling(tuple(t for t in concept if t not in _DETERMINERS), core)


def final_answer_names_concept(final_answer: str | None, concept: str | None) -> bool:
    """A34's concept rule over plain text: the final answer is (part of) the
    name of the concept the item is filed under, so every hint that says the
    concept would be blocked as a leak. `validate_draft` applies it against
    the concept a draft was written for; a move to another concept (an A119
    re-tag) must apply it again against the new one (learning.item_alignment
    .align)."""
    run = answer_run(final_answer)
    return bool(run) and _names_the_concept(run, answer_run(concept))


def _final_answer_reasons(draft: CheckItemDraft) -> list[str]:
    """A34: the final answer the reference concludes with, stated verbatim."""
    run = answer_run(draft.final_answer)
    if not run:
        return ["final_answer is empty"]
    reasons = []
    if len(run) > CHECK_ITEM_FINAL_ANSWER_MAX_TOKENS:
        reasons.append(
            f"final_answer has {len(run)} tokens, at most {CHECK_ITEM_FINAL_ANSWER_MAX_TOKENS}"
        )
    if not contains_run(answer_run(draft.reference_answer), run):
        reasons.append("final_answer does not occur in reference_answer")
    if contains_run(answer_run(draft.prompt), run):
        reasons.append(
            "final_answer occurs in the prompt: an answer the question prints is no secret"
        )
    if _names_the_concept(run, answer_run(draft.concept)):
        reasons.append("final_answer is (part of) the concept name: it would block every hint")
    if draft.answer_kind == _NUMERIC and _finite_float(draft.canonical_answer) is not None:
        stated = _stated_value(answer_tokens(draft.final_answer))
        if stated is None or stated != _decimal(draft.canonical_answer):
            reasons.append(
                f"final_answer states {stated if stated is not None else 'no number'}, "
                f"not canonical_answer {draft.canonical_answer!r}"
            )
    if draft.format == _MC_REASON:
        # Equal, not merely containing it: the leak check matches the WHOLE
        # final answer, so "A: <text>" would let a hint quote <text> unflagged.
        option = _correct_option_text(draft)
        if option is not None and run != answer_run(option):
            reasons.append("final_answer is not the correct option's text")
    return reasons


def _wrong_list_reasons(draft: CheckItemDraft) -> list[str]:
    """A free or teachback draft's paired wrong_keys / wrong_texts (A22),
    its keys compared and stored in wrong_key_form: a key that is blank, or
    has no Latin letter or digit, is named as such, and two keys of one form
    are a duplicate (repair_draft keys either from its own wrong text). Each
    wrong text states a misconception, as a distractor's misconception_text
    does: one with no letter or digit, or a placeholder such as "N/A", states
    none (_states_misconception), and stored it would reach the grader as a
    common wrong reason."""
    reasons = []
    for i, text in enumerate(draft.wrong_texts, start=1):
        if not _states_misconception(text):
            reasons.append(
                f"wrong_texts: wrong reason {i} states no misconception ({_shown(text)})"
            )
    if len(draft.wrong_keys) != len(draft.wrong_texts):
        reasons.append(
            f"wrong_keys ({len(draft.wrong_keys)}) and wrong_texts "
            f"({len(draft.wrong_texts)}) differ in length"
        )
    if len(draft.wrong_keys) < CHECK_ITEM_MIN_WRONG:
        reasons.append(f"{len(draft.wrong_keys)} wrong reason(s), needs >= {CHECK_ITEM_MIN_WRONG}")
    forms = [wrong_key_form(k) for k in draft.wrong_keys]
    named = [form for form in forms if form]
    if len(set(named)) != len(named):
        reasons.append("duplicate wrong keys")
    if any(_blank(k) for k in draft.wrong_keys):
        reasons.append("blank wrong key")
    for key, form in zip(draft.wrong_keys, forms, strict=True):
        if not form and not _blank(key):
            reasons.append(f"wrong_keys: key {_shown(key)} has no Latin letter or digit")
        elif form and key != form:
            reasons.append(f"wrong_keys: key {_shown(key)} is not snake_case ({_shown(form)})")
    return reasons


def _field_reasons(draft: CheckItemDraft) -> list[str]:
    """`validate_draft`'s format, difficulty, prompt, reference and rubric rules."""
    reasons: list[str] = []
    if draft.format not in CHECK_ITEM_FORMATS:
        reasons.append(f"format {draft.format!r} is not one of {CHECK_ITEM_FORMATS}")
    if draft.difficulty not in CHECK_ITEM_DIFFICULTIES:
        reasons.append(f"difficulty {draft.difficulty!r} is not one of {CHECK_ITEM_DIFFICULTIES}")
    if not draft.prompt.strip():
        reasons.append("prompt is empty")
    if not draft.reference_answer.strip():
        reasons.append("reference answer is empty")
    rubric = [r for r in draft.rubric if r.strip()]
    if len(rubric) < CHECK_ITEM_MIN_RUBRIC:
        reasons.append(f"rubric has {len(rubric)} item(s), needs >= {CHECK_ITEM_MIN_RUBRIC}")
    return reasons


def _mc_reason_reasons(draft: CheckItemDraft) -> list[str]:
    """An mc_reason draft's A37 option rules, then its deliberation rule."""
    reasons = list(_option_reasons(draft))
    working = _working(draft)
    if working:
        reasons.append(
            f"deliberation: the reference_answer is the model's own working "
            f"({working.group(0).strip(' .!?:;,')!r}), not a model answer"
        )
    return reasons


def _numeric_reasons(draft: CheckItemDraft) -> list[str]:
    """A numeric draft's canonical-answer and tolerance rules."""
    reasons: list[str] = []
    if _finite_float(draft.canonical_answer) is None:
        reasons.append(f"canonical_answer {draft.canonical_answer!r} is not a number")
    if draft.tolerance != "":
        tol = _finite_float(draft.tolerance)
        if tol is None or tol < 0:
            reasons.append(f"tolerance {draft.tolerance!r} is not a number >= 0")
    return reasons


def _stepwise_reasons(draft: CheckItemDraft) -> list[str]:
    """A stepwise draft's numbered-step rule."""
    steps = len(_STEP_LINE.findall(draft.reference_answer))
    if steps < CHECK_ITEM_STEPWISE_MIN_STEPS:
        return [
            f"stepwise reference has {steps} numbered step(s), "
            f"needs >= {CHECK_ITEM_STEPWISE_MIN_STEPS}"
        ]
    return []


def validate_draft(draft: CheckItemDraft) -> list[str]:
    """Every reason `draft` is unusable; [] when it may be stored. Each reason
    names the rule it is about (format, difficulty, prompt, reference, rubric,
    wrong, leak, answer_kind, canonical, tolerance, stepwise, final_answer; an
    mc_reason draft's A37 option rules lead with option_count, one_correct,
    correct_misconception, misconception_key, misconception_text, option_text
    or letter, and its reference is checked for the model's own working under
    deliberation). The wrong rules read a free or teachback draft's
    wrong_keys / wrong_texts; an mc_reason draft's wrong reasons are its
    distractors' misconceptions (common_wrong), and its own lists are not
    read. Run repair_draft first to store what it can repair."""
    reasons = _field_reasons(draft)
    if draft.format != _MC_REASON:  # an mc_reason item's are its distractors' (A37)
        reasons.extend(_wrong_list_reasons(draft))
    if draft.prompt.strip() and leak_in_prompt(draft.prompt, draft.reference_answer):
        reasons.append("leak: the reference answer appears in the prompt")
    if draft.answer_kind not in CHECK_ITEM_ANSWER_KINDS:
        reasons.append(f"answer_kind {draft.answer_kind!r} is not one of {CHECK_ITEM_ANSWER_KINDS}")
    if draft.format == _MC_REASON:
        reasons.extend(_mc_reason_reasons(draft))
    if draft.answer_kind == _NUMERIC:
        reasons.extend(_numeric_reasons(draft))
    if draft.stepwise:
        reasons.extend(_stepwise_reasons(draft))
    reasons.extend(_final_answer_reasons(draft))
    reasons.extend(_wrong_text_answer_reasons(draft))
    return reasons


def _wrong_text_answer_reasons(draft: CheckItemDraft) -> list[str]:
    """PKG-10 fix round F3, decided in fix round 4 (spec §13 A77): a common
    wrong reason never states the final answer. The confrontation line puts a
    stored wrong reason in front of the tutor while the answer may still be
    unreleased, and it withholds a text that states it — through
    learning.leak.confront_text_states_answer, the SAME function this lint
    calls, so a stored wrong reason is exactly one the line can serve (rounds 2
    and 3 kept a drafting-only role heuristic that drifted from the serve check
    in both directions). The drafter has no option letter yet (letters are
    placed after validation, A37): the correct option's TEXT is checked, the
    letter only at serve. No stated final answer: _final_answer_reasons
    refuses the draft."""
    if not answer_run(draft.final_answer):
        return []
    # lazy (learning.leak imports this module); drafting runs only with the loop on
    from learning.leak import confront_text_states_answer

    correct = next((o.text for o in draft.options if o.is_correct), None)
    return [
        f"wrong reason {w.key!r} states the final answer"
        for w in common_wrong(draft)
        if w.text
        and confront_text_states_answer(
            w.text,
            final_answer=draft.final_answer,
            canonical_answer=draft.canonical_answer,
            option_text=correct if draft.format == _MC_REASON else None,
        )
    ]


def parse_tolerance(draft: CheckItemDraft) -> float | None:
    """The stored `tolerance`: a float for a numeric item with one, else None."""
    if draft.answer_kind != _NUMERIC or draft.tolerance == "":
        return None
    return _finite_float(draft.tolerance)


def clean_chunk_ids(draft: CheckItemDraft, allowed: Iterable[str]) -> list[str]:
    """Cited ids that are in `allowed`, in cited order, deduplicated. An
    unknown citation is dropped, never fatal."""
    allowed = set(allowed)
    out: list[str] = []
    for cid in draft.chunk_ids:
        if cid in allowed and cid not in out:
            out.append(cid)
    return out
