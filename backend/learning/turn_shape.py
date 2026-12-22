"""The loop tutor's structured turn (spec §3.3/§3.4; PKG-07 unblock S1). Pure:
stdlib, pydantic types, learning.params and the two pure text modules
learning.turn_math and learning.tex_plain only (invariant 2) — no LLM, no
I/O. Rungs are plain ints (Rung is an IntEnum): importing learning.ladder here
would make this module a PKG-06 importer, which the inertness scan
(tests/test_learning_zpd_policy.py) allows only on the loop route.

The tutor returns a `LoopTurnOut` (key idea, body, question) instead of free
text, so the spec §3.4 turn bound holds by construction: `render_turn` puts the
question last (feedback never ends on the answer), `turn_limits` sizes the body
by the ceiling rung, and `validate_turn` names what a FINAL output got wrong.
`render_partial` turns a streamed partial into the completed-sentence prefix
for SSE deltas (a later step strips leaks on the cumulative text).

Spec §13 A121 (the turn template): code, not the model, decides three things
per turn and `TurnTemplate` carries them to the render. Always: a turn that
poses a check ends without a question of its own (the check card is its one
open prompt). With the `loop_tutor_v2` flag on (the answer-verdict
variant, `LoopTurnOutV2`): the "Key idea:" label marks only a turn that
brings new content (`labels_new_content`: a teach or hint turn at H2 or above,
where RUNG_INTENT first allows content), and a teach turn answering the
student's reply to the tutor's own question opens with the plain verdict line
(`ANSWER_VERDICT_LEADS`, from the model's `answer_verdict` field) before
anything else. Off, `LoopTurnOut` and the label are exactly 7fa9cd0e's, so
every recorded loop eval stays valid.

`sentences` is the ONE sentence splitter for the loop: the tutor evals
(tests/evals/loop_tutor.py `_sentences`) should count with it too.

Spec §13 A174 (rendered math): the tutor writes LaTeX on every turn (`$…$`,
`$$…$$`), so a closed math span is ATOMIC here (learning/turn_math.py): its
punctuation ends no sentence, a display block on its own lines is no sentence
of its own, and `render_partial` never shows text past a delimiter that is
still open. `repair_turn` rewrites `\\(…\\)` / `\\[…\\]` to dollar delimiters
and puts back the LaTeX backslashes the JSON parse ate.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Annotated, Any, Literal, Mapping, TypedDict, get_args

from pydantic import Field

from learning import params
from learning.tex_plain import has_tex, plain
from learning.turn_math import (
    MATH_FILLER,
    definition_commands,
    dollar_delimiters,
    mask_math,
    math_spans,
    repair_escapes,
)

# Mirrors agents/loop_tutor.py LOOP_PHASES (learning/ may not import agents/).
TURN_PHASES = ("teach", "hint", "feedback")
TURN_FIELDS = ("key_idea", "body", "question")
KEY_IDEA_PREFIX = "Key idea: "
FIELD_JOIN = "\n\n"

#: Spec §13 A121: the tutor's judgement of the student's reply to the question
#: its previous turn asked — asked for only on such a turn (the phase block's
#: [ANSWER CHECK] line), and only ever about the tutor's own question.
ANSWER_VERDICT_FIELD = "answer_verdict"
AnswerVerdict = Literal["correct", "partly_correct", "incorrect", "not_an_answer"]
ANSWER_VERDICTS: tuple[str, ...] = get_args(AnswerVerdict)
#: The plain line the turn opens with, from code (A121). `not_an_answer` (the
#: reply asked something else, or said "I don't know") opens with none.
ANSWER_VERDICT_LEADS: dict[str, str] = {
    "correct": "That's right.",
    "partly_correct": "That's partly right.",
    "incorrect": "Not quite.",
}

#: Spec §13 A121: the session opener while the session is in the probe phase —
#: a template, never a model turn: a neutral welcome and the check-in's intro.
#: It teaches nothing and asks nothing (the check-in's first question follows it).
LOOP_PROBE_OPENER = (
    "Welcome! We'll start with a quick check-in to see where you are, then plan "
    "your session together."
)
#: The same opener for a course with no check items: its probe ends at once and
#: the plan follows (services/loop/probe.py::probe_next, `no_check_items`).
LOOP_PLAN_OPENER = (
    "Welcome! This course has no check-in questions yet, so we'll go straight to "
    "planning your session."
)
#: The opener of a quiz-ask session served without a model (the tutor's hard
#: budget level, A27): a quiz-ask session has no check-in and no plan — it works
#: on the quiz question's concept from its first turn (A99) — so it never
#: promises either. Neutral, like the others: it teaches nothing and asks nothing.
LOOP_QUIZ_ASK_OPENER = "Welcome! We'll work through the idea behind your quiz question together."
#: #866 K01: a study guide's Ask (services/guide_ask.py) has no check-in to promise.
LOOP_GUIDE_ASK_OPENER = "Welcome! Let's work through your question about the study guide together."
#: Tutor hierarchy (owner's call 3): a just-ask chat (services/just_ask.py) has
#: no opener: it starts on the student's own message, so no greeting is saved.


@dataclass(frozen=True)
class TurnTemplate:
    """How one structured turn is served (spec §13 A121); code decides each.

    `label`: the key idea carries "Key idea: " (a turn with new content only).
    `question`: the model's question closes the turn — False on a turn that
    poses a check, whose card is the one open prompt. `answer_check`: the turn
    answers the student's reply to the tutor's own question, so the model's
    `answer_verdict` leads it as a plain line (and then no label: one lead).
    `question_text` (spec §13 A139): code's question served IN PLACE of the
    model's — a self-explanation prompt at a code-decided juncture; the turn
    still has exactly one question. None (the default): the model's."""

    label: bool = True
    question: bool = True
    answer_check: bool = False
    question_text: str | None = None


DEFAULT_TEMPLATE = TurnTemplate()


def labels_new_content(phase: str, rung: int) -> bool:
    """Spec §13 A121: whether a model turn served at `rung` brings new content —
    a teach or hint turn at TURN_NEW_CONTENT_MIN_RUNG (H2, the concept pointer)
    or above. H0/H1 add no content by definition (ladder.RUNG_INTENT), and a
    feedback turn relays a verdict: neither carries the "Key idea:" label."""
    return phase in ("teach", "hint") and int(rung) >= params.TURN_NEW_CONTENT_MIN_RUNG


def verdict_lead(out: Mapping[str, str], template: TurnTemplate) -> str:
    """The plain verdict line an answer-check turn opens with ("" when none)."""
    if not template.answer_check:
        return ""
    return ANSWER_VERDICT_LEADS.get(str(out.get(ANSWER_VERDICT_FIELD) or "").strip(), "")


# The DEFAULT wire type (spec §13 A121: the `loop_tutor_v2` flag off).
# 7fa9cd0e's fields, field descriptions AND docstring (pydantic-ai sends the
# docstring as the schema's description) but for the body's math clause
# (spec §13 A174: LaTeX on every turn). Every recorded loop eval cassette is
# pinned to this schema's hash: change it only with a recorded eval behind the
# change.
class LoopTurnOut(TypedDict, total=False):
    """One structured tutor turn. A TypedDict (not a BaseModel) so pydantic's
    partial validation can parse the streamed output; `total=False` because a
    partial lacks keys — `validate_turn` checks the final one has all three."""

    key_idea: Annotated[
        str,
        Field(
            description=(
                "The one idea this turn teaches, as a single declarative sentence. "
                "No question mark. Rendered after 'Key idea: ' — do not write that label."
            ),
            max_length=params.TURN_KEY_IDEA_MAX_CHARS,
        ),
    ]
    body: Annotated[
        str,
        Field(
            description=(
                "The explanation, within the turn's sentence limit. No question mark; "
                "math in LaTeX inside $...$."
            ),
            max_length=params.TURN_BODY_MAX_CHARS,
        ),
    ]
    question: Annotated[
        str,
        Field(
            description=(
                "Exactly one question for the student's next step: one sentence ending "
                "in a single '?'. Never states the answer."
            ),
            max_length=params.TURN_QUESTION_MAX_CHARS,
        ),
    ]


class LoopTurnOutV2(TypedDict, total=False):
    """One structured tutor turn of the v2 variant (spec §13 A121,
    the `loop_tutor_v2` flag on). answer_verdict comes first and only
    on a turn whose phase block has an [ANSWER CHECK] line; the system shows
    it to the student before anything else."""

    answer_verdict: Annotated[
        AnswerVerdict,
        Field(
            description=(
                "ONLY when the phase block has an [ANSWER CHECK] line, and then first: "
                "your verdict on the student's reply to the question your previous turn "
                "asked — correct, partly_correct, incorrect, or not_an_answer when the "
                "reply does not try to answer it. The system shows it to the student first. "
                "Leave this key out on every other turn."
            ),
        ),
    ]
    key_idea: Annotated[
        str,
        Field(
            description=(
                "The one idea this turn teaches, as a single declarative sentence. "
                "No question mark and no label: the system adds 'Key idea: ' only on a "
                "turn that brings new content."
            ),
            max_length=params.TURN_KEY_IDEA_MAX_CHARS,
        ),
    ]
    body: Annotated[
        str,
        Field(
            description=(
                "The explanation, within the turn's sentence limit. No question mark; "
                "math in LaTeX inside $...$."
            ),
            max_length=params.TURN_BODY_MAX_CHARS,
        ),
    ]
    question: Annotated[
        str,
        Field(
            description=(
                "Exactly one question for the student's next step: one sentence ending "
                "in a single '?'. Never states the answer. Empty (\"\") only when the "
                "phase block says a check question follows this turn."
            ),
            max_length=params.TURN_QUESTION_MAX_CHARS,
        ),
    ]


# ── the shared sentence splitter ─────────────────────────────────────────────

# A boundary is a run of terminators (plus closing quotes/brackets) followed by
# whitespace or the end of the text, or a blank line. Requiring whitespace
# after the terminator keeps "3.14" one sentence. A period that closes one of
# these abbreviations is not a boundary (so "e.g. meters" does not split; an
# abbreviation that really ends a sentence merges it with the next — the
# lenient direction). Deliberately simple: no initials, no "No.".
#
# Spec §13 A174: boundaries are read off the text with its closed math spans
# masked (turn_math.mask_math), so "$0.5$", "$n!$" and "$f(x) = 2.$" end
# nothing and a blank line inside a display block splits nothing.
_BOUNDARY = re.compile(r"[.!?]+[\"'”’)\]]*(?=\s|$)|\n[ \t]*\n")
_ABBREVIATIONS = frozenset(
    {
        "e.g.",
        "i.e.",
        "etc.",
        "vs.",
        "cf.",
        "approx.",
        "dr.",
        "mr.",
        "mrs.",
        "ms.",
        "prof.",
        "fig.",
        "eq.",
    }
)


def _boundaries(masked: str) -> list[tuple[int, int]]:
    """(end of sentence, start of the gap) for each sentence boundary of a
    text whose math spans are masked."""
    out: list[tuple[int, int]] = []
    for m in _BOUNDARY.finditer(masked):
        if m.group(0).startswith("\n"):
            out.append((m.start(), m.end()))
            continue
        head = masked[: m.end()].split()
        token = head[-1].lstrip("([\"'“‘").lower() if head else ""
        if m.group(0) == "." and token in _ABBREVIATIONS:
            continue
        out.append((m.end(), m.end()))
    return out


def _only_math(masked_part: str) -> bool:
    """A part that is nothing but math: a display block on its own lines."""
    stripped = masked_part.strip()
    return bool(stripped) and not stripped.strip(MATH_FILLER).strip()


def sentences(text: str) -> list[str]:
    """Split `text` into stripped, non-empty sentences. "?" and "!" end a
    sentence, "." does unless it is inside a number or closes a listed
    abbreviation, and a blank line ends one too. A math span is atomic (spec
    §13 A174): nothing inside `$…$` / `$$…$$` ends a sentence, and a part that
    is only math — a display block between blank lines — belongs to the
    sentence before it (the one after it, when it comes first) instead of
    counting as one."""
    masked = mask_math(text)
    cuts: list[tuple[int, int]] = []
    start = 0
    for end, gap in _boundaries(masked):
        cuts.append((start, end))
        start = gap
    cuts.append((start, len(text)))
    parts: list[tuple[int, int]] = []
    lead: int | None = None  # where a leading only-math part began
    for a, b in cuts:
        if not text[a:b].strip():
            continue
        if _only_math(masked[a:b]):
            if parts:
                parts[-1] = (parts[-1][0], b)
            elif lead is None:
                lead = a
            continue
        parts.append((a if lead is None else lead, b))
        lead = None
    if lead is not None:
        parts.append((lead, len(text)))  # the text is math and nothing else
    return [text[a:b].strip() for a, b in parts]


def _completed_prefix(text: str) -> str:
    """The prefix of `text` up to its last boundary that more text cannot
    move: one followed by whitespace (a terminator at the very end may still
    grow into "3.14" or "e.g."), and never one past a math delimiter that is
    still open (spec §13 A174: the reader would see raw `$\\frac{1}{`)."""
    spans = math_spans(text)
    limit = len(text) if spans.open_at is None else spans.open_at
    done = 0
    for end, _gap in _boundaries(mask_math(text, spans)):
        if end < len(text) and end <= limit:
            done = end
    return text[:done].rstrip()


# ── limits ───────────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class TurnLimits:
    ceiling: int  # the MODEL ceiling rung (clamp_model_ceiling applied)
    body_max_sentences: int
    # The item's answer is released (feedback only): the turn may discuss it,
    # so the below-H4 invented-math rule is off. (Until spec §13 A174 this was
    # `latex_ok`: LaTeX was allowed only then. It is allowed on every turn now.)
    answer_released: bool
    # Spec §13 A121: False when the turn poses a check — its question is never
    # served, so validation neither requires nor judges it
    question: bool = True
    # Spec §13 A121: the turn must carry a valid `answer_verdict`
    answer_check: bool = False
    # Spec §13 A121: the run is the v2 variant (`loop_tutor_v2`
    # on): its own instructions and schema, so its own retry wording
    v2: bool = False


def clamp_model_ceiling(ceiling: int, answer_released: bool) -> int:
    """Model text never writes H6 (a full solution) unless the answer is
    released; below that the model's ceiling is at most H5
    (TURN_MODEL_CEILING_UNRELEASED). Returns a plain int rung: a
    learning.ladder.Rung is an IntEnum, so it compares equal and Rung(result)
    converts back."""
    rung = int(ceiling)
    if not 0 <= rung <= params.LADDER_MAX_RUNG:
        raise ValueError(f"ceiling {ceiling!r} outside H0..H{params.LADDER_MAX_RUNG}")
    return rung if answer_released else min(rung, params.TURN_MODEL_CEILING_UNRELEASED)


def turn_limits(
    phase: str,
    ceiling: int,
    answer_released: bool,
    *,
    question: bool = True,
    answer_check: bool = False,
    v2: bool = False,
) -> TurnLimits:
    """`question=False`: the turn poses a check (no question of its own, A121);
    `answer_check=True`: a teach turn answering the reply to the tutor's own
    question (A121) — both only in teach, the one phase whose turns do either.
    `v2`: the v2 variant (`loop_tutor_v2` on), the only
    one whose schema carries `answer_verdict`."""
    if phase not in TURN_PHASES:
        raise ValueError(f"unknown loop phase {phase!r}; the model sees {TURN_PHASES}")
    if answer_released and phase != "feedback":
        raise ValueError("answer_released is only meaningful in the feedback phase")
    if (answer_check or not question) and phase != "teach":
        raise ValueError("only a teach turn poses a check or answers a reply to its question")
    if answer_check and not v2:
        raise ValueError("an answer check needs the v2 variant (loop_tutor_v2)")
    rung = clamp_model_ceiling(ceiling, answer_released)
    remainder = (
        params.STEP_MAX_SENTENCES
        - params.TURN_KEY_IDEA_MAX_SENTENCES
        - params.STEP_QUESTIONS_PER_TURN
    )
    body = params.TURN_BODY_MAX_SENTENCES_BY_RUNG.get(rung, remainder)
    return TurnLimits(
        ceiling=rung,
        body_max_sentences=min(body, remainder),
        answer_released=answer_released,
        question=question,
        answer_check=answer_check,
        v2=v2,
    )


# ── JSON-eaten LaTeX backslashes (spec §13 A174) ─────────────────────────────


def repair_turn(out: Mapping[str, object]) -> dict[str, Any]:
    """A parsed turn (final or streamed partial) made canonical in its text
    fields: `\\(…\\)` / `\\[…\\]` rewritten to `$…$` / `$$…$$`
    (turn_math.dollar_delimiters), then the LaTeX backslashes the JSON parse
    ate put back (turn_math.repair_escapes: `\\frac` written once arrives as
    FORM FEED + "rac"). The delimiters go first, so a span the model opened
    with `\\(` is a span for the escape repair too. Every other key —
    `answer_verdict` — passes as it is. The caller is the ONE seam every reader
    of the turn sits behind: agents/loop_tutor.py's output function."""
    return {
        k: repair_escapes(dollar_delimiters(v)) if k in TURN_FIELDS and isinstance(v, str) else v
        for k, v in out.items()
    }


# ── render / validate ────────────────────────────────────────────────────────


def render_turn(out: Mapping[str, str], template: TurnTemplate = DEFAULT_TEMPLATE) -> str:
    """The served turn, in this order (spec §13 A121): the plain verdict line on
    an answer-check turn; the key idea, labelled "Key idea: " only when
    `template.label` and no verdict line leads; the body; the question — always
    last, and absent when the turn poses a check. The default template is the
    original "Key idea: {key_idea}\\n\\n{body}\\n\\n{question}". An empty key
    idea is left out (code serves none at an H0/H1 correct-verdict feedback)."""
    own_question = template.question and template.question_text is None
    required = ("key_idea", "body") + (("question",) if own_question else ())
    missing = [k for k in required if k not in out]
    if missing:
        raise ValueError(f"render_turn: missing {missing}")
    lead = verdict_lead(out, template)
    key_idea = (out.get("key_idea") or "").strip()
    parts = [lead] if lead else []
    if key_idea:
        parts.append((KEY_IDEA_PREFIX if template.label and not lead else "") + key_idea)
    parts.append((out.get("body") or "").strip())
    if template.question:
        parts.append(
            template.question_text
            if template.question_text is not None
            else (out.get("question") or "").strip()
        )
    return FIELD_JOIN.join(parts)


_CONTROL_TAG = re.compile(
    r"\[(LOOP PHASE|VERDICT|ANSWER CHECK|PLAN FOCUS|CHECK ITEM|ACTION|STUDENT QUESTION"
    r"|STUDENT MESSAGE|GRAPH CONTEXT|PREQUESTION|SELF-EXPLANATION)"
    r"|<<(?:end_)?student_text"
)

# A math expression of the model's own (review round 3): a run of letters,
# digits, "^" and "." that is a power with a digit ("x^3", "3x^2", "n^2") or a
# coefficient on a one-letter variable ("2x", "0.5n"). Letters-only notation
# ("x^n", "n*x^(n-1)" splits into "x^", "n", "1") and chemical formulas
# ("H2O") are not expressions of this kind.
_MATH_RUN = re.compile(r"[A-Za-z0-9^.]+")
_COEFFICIENT = re.compile(r"[0-9]+(?:\.[0-9]+)?[a-z]")
# A coefficient is math only beside an operator ("2x + 3", "(2x)"), never in
# prose ("3d printing", "5s to load") — fix round 2.
_OPERATORS = frozenset("+-*/=()<>^")


def _beside_operator(text: str, start: int, end: int) -> bool:
    before = text[:start].rstrip()
    after = text[end:].lstrip()
    return bool((before and before[-1] in _OPERATORS) or (after and after[0] in _OPERATORS))


def _math_atoms(text: str, *, in_context: bool = True) -> list[str]:
    """Powers with a digit, and — beside an operator (`in_context`; every one
    when reading the given text, whose copies are all allowed) — coefficients."""
    atoms: list[str] = []
    text = text or ""
    for m in _MATH_RUN.finditer(text):
        run = m.group().strip(".")
        power = "^" in run and any(c.isdigit() for c in run)
        coefficient = bool(_COEFFICIENT.fullmatch(run)) and (
            not in_context or _beside_operator(text, m.start(), m.end())
        )
        if (power or coefficient) and run not in atoms:
            atoms.append(run)
    return atoms


# Spec §13 A174: the same expressions arrive as LaTeX — "x^{3}", "3x^{2}",
# "2 \cdot x". `_as_shown` reads a text as it renders (tex_plain.plain), with a
# LaTeX product of a number and a variable folded to the coefficient a plain
# text writes ("2 \cdot x" is "2x"; a plain "2*x" is left as it always was).
# Not after an exponent: "e^2 \cdot x" is not "e^2x".
_TEX_PRODUCT = re.compile(r"(?<=[0-9])(?<!\^[0-9])\s*\\(?:cdot|times)(?![A-Za-z])\s*(?=[A-Za-z])")
# What one spelling of an expression adds that another leaves out: grouping
# ("e^(2x)" for "e^{2x}"), an explicit product, a delimiter, and the gap a
# plain text leaves after a fraction ("1/2 x^2" for "\frac{1}{2}x^{2}").
_GROUPING = re.compile(r"[(){}*$]")
_NUMBER_GAP = re.compile(r"(?<=[0-9])[ \t]+(?=[A-Za-z])")
# Where an exponent ends and a factor (or the next word) begins. Marked before
# the grouping goes, or "e^2*x" and "e^(2x)" would both read "e^2x".
_AFTER_EXPONENT = re.compile(
    r"(\^(?:\([^()]*\)|\{[^{}]*\}|-?[A-Za-z0-9.]+))(?:[ \t]*\*[ \t]*|[ \t]+)(?=[A-Za-z0-9(])"
)


def _squash(shown: str) -> str:
    """`shown` with what only spells an expression removed, each exponent's
    end kept."""
    return _NUMBER_GAP.sub("", _GROUPING.sub("", _AFTER_EXPONENT.sub(r"\1·", shown)))


def _as_shown(text: str) -> str:
    return plain(_TEX_PRODUCT.sub("", text or ""))


def _stands_in(atom: str, squashed: str) -> bool:
    """Whether `atom` stands in `squashed` as a whole expression (not inside a
    longer number, name or power)."""
    found = re.search(
        r"(?<![A-Za-z0-9^.])" + re.escape(atom) + r"(?![A-Za-z0-9^]|\.[0-9])", squashed
    )
    return found is not None


def invented_math(
    out: Mapping[str, str], source: str, fields: tuple[str, ...] = TURN_FIELDS
) -> list[str]:
    """The math expressions in the turn's served `fields` that `source`
    (everything the model was given: the prompt, the history, tool results)
    never wrote — an example or exercise of the model's own. Structural
    provenance, no word list.

    Spec §13 A174: an expression is the same expression in either spelling.
    The turn is read as it renders (`_as_shown`: "$3x^{2}$" is "3x^2"); the
    source is read both as written and as it renders, so an expression copied
    from a plain item into LaTeX — or from a LaTeX turn into plain text — is
    given, and a new one is invented whichever way it is spelled. A LaTeX
    turn's expression is also given when the source holds it under a
    different grouping ("e^(2x)" for "$e^{2x}$", "1/2 x^2" for
    "$\\frac{1}{2}x^{2}$"). A turn and a source with no LaTeX are read exactly
    as before. The names returned are the plain spellings."""
    text = " ".join((out.get(k) or "") for k in fields)
    shown = _as_shown(source)
    given = set(_math_atoms(source or "", in_context=False))
    given.update(_math_atoms(shown, in_context=False))
    own = [a for a in _math_atoms(_as_shown(text)) if a not in given]
    if own and has_tex(text):
        squashed = _squash(shown)
        own = [a for a in own if not _stands_in(a, squashed)]
    return own


def validate_turn(
    out: Mapping[str, str], limits: TurnLimits, *, source: str | None = None
) -> list[str]:
    """Named problems with a FINAL turn ([] = valid). Codes, "code:detail":
    missing:<field>, control_tag:<field>, tex_command:<field>,
    question_outside_question:<field>, key_idea_sentences:<n>>max,
    body_sentences:<n>>max, question_shape:<why>, answer_verdict:<why>, and —
    when `source` (what the model was given) is passed and the model ceiling
    is below H4, where no worked example, isomorph or practice problem is
    allowed — invented_math:<expr,...> (`invented_math`).

    Spec §13 A121: on a turn that poses a check (`limits.question` False) the
    question is never served, so it is neither required nor judged; on an
    answer-check turn `answer_verdict` must be one of ANSWER_VERDICTS (it is
    ignored on every other turn — code never serves it there).

    Spec §13 A174: LaTeX is no problem on any turn (the `latex:<field>` code
    is gone); sentences are counted with math spans atomic (`sentences`). A
    macro definition or low-level command is one (`tex_command:<field>`,
    turn_math.DEFINITION_COMMANDS): a turn never needs `\\def` or `\\href`, a
    definition hides an answer from the leak detector, and a `\\gdef` can
    outlive its message in the frontend."""
    problems: list[str] = []
    served = TURN_FIELDS if limits.question else ("key_idea", "body")
    text = {k: (out.get(k) or "").strip() for k in TURN_FIELDS}
    if limits.answer_check:
        verdict = str(out.get(ANSWER_VERDICT_FIELD) or "").strip()
        if verdict not in ANSWER_VERDICTS:
            problems.append(f"answer_verdict:{verdict or 'missing'}")
    problems += [f"missing:{k}" for k in served if not text[k]]
    for k in served:
        if _CONTROL_TAG.search(text[k]):
            problems.append(f"control_tag:{k}")
        if definition_commands(text[k]):
            problems.append(f"tex_command:{k}")
    for k in ("key_idea", "body"):
        if "?" in text[k]:
            problems.append(f"question_outside_question:{k}")
    n_key = len(sentences(text["key_idea"]))
    if n_key > params.TURN_KEY_IDEA_MAX_SENTENCES:
        problems.append(f"key_idea_sentences:{n_key}>{params.TURN_KEY_IDEA_MAX_SENTENCES}")
    n_body = len(sentences(text["body"]))
    if n_body > limits.body_max_sentences:
        problems.append(f"body_sentences:{n_body}>{limits.body_max_sentences}")
    q = text["question"] if limits.question else ""
    if q:
        n_q = len(sentences(q))
        marks = q.count("?")
        if n_q != 1:
            problems.append(f"question_shape:{n_q} sentences")
        elif marks != params.STEP_QUESTIONS_PER_TURN or not q.endswith("?"):
            problems.append(f"question_shape:{marks} '?', ends {q[-1]!r}")
    if (
        source is not None
        and limits.ceiling < params.TURN_OWN_EXAMPLE_MIN_RUNG
        and not limits.answer_released
    ):
        own = invented_math(out, source, served)
        if own:
            problems.append("invented_math:" + ",".join(own))
    return problems


def render_partial(partial: Mapping[str, str], template: TurnTemplate = DEFAULT_TEMPLATE) -> str:
    """The completed-sentence text of a streamed partial turn, in render order.

    A field counts only once every field before it (render order) has started,
    so out-of-order emission delays text instead of skipping ahead. A field
    followed by a started field is complete; the last started field contributes
    only its completed sentences. Under in-order emission the result is always
    a prefix of `render_turn(final, template)` and grows monotonically, so the
    caller can send the difference as a delta and flush with `render_turn` at
    the end.

    Spec §13 A121: an answer-check turn renders `answer_verdict` first, and its
    line only once a later field has started (the value is then whole); a turn
    that poses a check never renders its question, though a started question
    still completes the body before it.

    Spec §13 A174: the last started field never contributes text past a math
    delimiter that is still open, nor a sentence cut inside a closed span
    (`_completed_prefix`), so the prefix property holds for LaTeX turns too.
    A field that holds a macro definition or low-level command
    (turn_math.definition_commands) stops the render at the last completed
    sentence before it, finished field or not: the browser never typesets a
    `\\gdef` the final validation is about to reject."""
    order = ((ANSWER_VERDICT_FIELD,) if template.answer_check else ()) + TURN_FIELDS
    parts: list[str] = []
    lead = ""
    for i, key in enumerate(order):
        if key not in partial:
            break
        later_started = any(k in partial for k in order[i + 1 :])
        if key == ANSWER_VERDICT_FIELD:
            if not later_started:
                break
            lead = verdict_lead(partial, template)
            if lead:
                parts.append(lead)
            continue
        if key == "question" and not template.question:
            break
        if key == "question" and template.question_text is not None:
            # spec §13 A139: code's question replaces the model's; it is whole
            # from the moment the model's question starts (the body is done)
            parts.append(template.question_text)
            break
        raw = (partial[key] or "").lstrip()
        held = definition_commands(raw)
        if held:
            # spec §13 A174: nothing is shown from a definition or low-level
            # command on (`validate_turn` retries the final turn that holds
            # it): the field counts as unfinished at the command, and no later
            # field is reached
            raw, later_started = raw[: held[0][0]], False
        done = raw.rstrip() if later_started else _completed_prefix(raw)
        if done:
            label = key == "key_idea" and template.label and not lead
            parts.append(KEY_IDEA_PREFIX + done if label else done)
        if not later_started:
            break
    return FIELD_JOIN.join(parts)
