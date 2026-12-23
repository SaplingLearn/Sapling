"""learning/turn_shape.py — the loop tutor's structured turn (PKG-07 unblock S1).

Pure: no LLM, no I/O. The shape makes the spec §3.4 turn bound (at most
STEP_MAX_SENTENCES sentences, exactly STEP_QUESTIONS_PER_TURN question, a
`Key idea:` line, question last) true by construction instead of by prompt.
"""

from __future__ import annotations

import json

import pytest
from pydantic import TypeAdapter, ValidationError

from learning import params
from learning.ladder import Rung
from learning.turn_math import math_spans
from learning.turn_shape import (
    LoopTurnOut,
    LoopTurnOutV2,
    TurnLimits,
    TurnTemplate,
    clamp_model_ceiling,
    render_partial,
    render_turn,
    repair_turn,
    sentences,
    turn_limits,
    validate_turn,
)

GOOD: LoopTurnOut = {
    "key_idea": "The derivative measures an instantaneous rate of change.",
    "body": "Look at how the slope behaves near the point.",
    "question": "What happens to the secant slope as h shrinks?",
}


def _codes(problems: list[str]) -> set[str]:
    return {p.split(":", 1)[0] for p in problems}


# ── sentences ────────────────────────────────────────────────────────────────


def test_sentences_decimal_safe():
    assert sentences("Pi is about 3.14 here. Next one.") == ["Pi is about 3.14 here.", "Next one."]
    assert sentences("Use 0.5 m/s. Then 2.75 s.") == ["Use 0.5 m/s.", "Then 2.75 s."]


def test_sentences_question_and_exclamation_end_sentences():
    assert sentences("Nice! Why? Because.") == ["Nice!", "Why?", "Because."]


def test_sentences_abbreviations_do_not_split():
    assert sentences("Use a unit, e.g. meters. Then i.e. seconds vs. minutes.") == [
        "Use a unit, e.g. meters.",
        "Then i.e. seconds vs. minutes.",
    ]


def test_sentences_blank_line_is_a_boundary_and_blank_text_is_empty():
    assert sentences("Key idea: slope\n\nLook closer.") == ["Key idea: slope", "Look closer."]
    assert sentences("   ") == []
    assert sentences("No terminator") == ["No terminator"]


def test_sentences_closing_quote_stays_with_its_sentence():
    assert sentences('He said "stop." Then left.') == ['He said "stop."', "Then left."]


# ── sentences: a math span is atomic (spec §13 A174) ─────────────────────────


def test_punctuation_inside_math_ends_no_sentence():
    assert sentences("Take $0.5$ of it. Then $n!$ grows. Is $f(x) = 2.$ the limit?") == [
        "Take $0.5$ of it.",
        "Then $n!$ grows.",
        "Is $f(x) = 2.$ the limit?",
    ]
    # a terminator right before the closing delimiter, then a space
    assert sentences("We get $a. b$ here. Done.") == ["We get $a. b$ here.", "Done."]
    # a currency dollar is no span: the text splits as it always did
    assert sentences("It costs \\$5. Then \\$6.") == ["It costs \\$5.", "Then \\$6."]
    # ...and so does an unclosed dollar: it is not math, the text splits as before
    assert sentences("It costs $5. Next one.") == ["It costs $5.", "Next one."]


def test_a_display_block_is_not_a_sentence_of_its_own():
    matrix = "$$\n\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}\n$$"
    body = f"Multiply rows by columns.\n\n{matrix}\n\nThen add the products."
    assert sentences(body) == [f"Multiply rows by columns.\n\n{matrix}", "Then add the products."]
    # ...so it does not count against the body's sentence limit
    limits = turn_limits("teach", Rung.H3, answer_released=False)
    assert limits.body_max_sentences == 2
    assert validate_turn({**GOOD, "body": body}, limits) == []
    three = body + " And check the size."
    assert "body_sentences:3>2" in validate_turn({**GOOD, "body": three}, limits)
    # a blank line INSIDE the block splits nothing
    derivation = "Expand it.\n\n$$\na &= b\n\nc &= d\n$$\n\nThen compare."
    assert len(sentences(derivation)) == 2
    # a block that comes first belongs to the sentence after it; alone it is one
    assert sentences(f"{matrix}\n\nRead its rows.") == [f"{matrix}\n\nRead its rows."]
    assert sentences(matrix) == [matrix]
    assert sentences("$x$") == ["$x$"]
    # the rendered turn: five sentences plus a display block still fits the step bound
    turn = {"key_idea": "A product has rows.", "body": body, "question": "What is row one?"}
    assert len(sentences(render_turn(turn))) == 4 <= params.STEP_MAX_SENTENCES


# ── render_turn ──────────────────────────────────────────────────────────────


def test_render_turn_orders_key_idea_body_question():
    out = render_turn(GOOD)
    assert out == (
        "Key idea: The derivative measures an instantaneous rate of change.\n\n"
        "Look at how the slope behaves near the point.\n\n"
        "What happens to the secant slope as h shrinks?"
    )
    assert out.endswith("?")  # question always last: feedback never ends on the answer


def test_render_turn_strips_fields_and_rejects_missing_key():
    padded = {k: f"  {v}  " for k, v in GOOD.items()}
    assert render_turn(padded) == render_turn(GOOD)
    with pytest.raises(ValueError, match="body"):
        render_turn({"key_idea": "A.", "question": "B?"})


def test_rendered_valid_turn_fits_the_step_bound():
    limits = turn_limits("teach", Rung.H6, answer_released=False)
    turn: LoopTurnOut = {
        "key_idea": "Limits describe approach.",
        "body": "One. Two. Three.",
        "question": "What next?",
    }
    assert validate_turn(turn, limits) == []
    rendered = render_turn(turn)
    assert len(sentences(rendered)) <= params.STEP_MAX_SENTENCES
    assert rendered.count("?") == params.STEP_QUESTIONS_PER_TURN


# ── turn_limits / clamp_model_ceiling ────────────────────────────────────────


def test_model_ceiling_clamped_to_h5():
    assert clamp_model_ceiling(Rung.H6, answer_released=False) == Rung.H5
    assert clamp_model_ceiling(Rung.H6, answer_released=True) == Rung.H6
    assert clamp_model_ceiling(Rung.H2, answer_released=False) == Rung.H2
    assert clamp_model_ceiling(3, answer_released=True) == Rung.H3
    assert turn_limits("teach", Rung.H6, answer_released=False).ceiling == Rung.H5
    for bad in (-1, params.LADDER_MAX_RUNG + 1):
        with pytest.raises(ValueError, match="ceiling"):
            clamp_model_ceiling(bad, answer_released=True)


def test_turn_limits_body_sentences_by_ceiling():
    by_rung = {r: turn_limits("hint", r, answer_released=False).body_max_sentences for r in Rung}
    assert by_rung[Rung.H0] == by_rung[Rung.H1] == 1
    assert by_rung[Rung.H2] == by_rung[Rung.H3] == 2
    top = params.STEP_MAX_SENTENCES - 2
    assert by_rung[Rung.H4] == by_rung[Rung.H5] == by_rung[Rung.H6] == top


def test_turn_limits_rejects_bad_phase_and_release_outside_feedback():
    with pytest.raises(ValueError, match="phase"):
        turn_limits("check", Rung.H1, answer_released=False)
    with pytest.raises(ValueError, match="answer_released"):
        turn_limits("teach", Rung.H6, answer_released=True)
    limits = turn_limits("feedback", Rung.H6, answer_released=True)
    assert isinstance(limits, TurnLimits) and limits.answer_released and limits.ceiling == Rung.H6
    assert not turn_limits("feedback", Rung.H6, answer_released=False).answer_released
    assert not hasattr(limits, "latex_ok")  # spec §13 A174: LaTeX is no longer gated
    with pytest.raises(AttributeError):
        limits.answer_released = False  # type: ignore[misc]  # frozen


# ── validate_turn ────────────────────────────────────────────────────────────


def test_valid_turn_has_no_problems():
    for rung in Rung:
        assert validate_turn(GOOD, turn_limits("teach", rung, answer_released=False)) == []


def test_validate_turn_reports_missing_and_blank_keys():
    limits = turn_limits("teach", Rung.H3, answer_released=False)
    problems = validate_turn({"key_idea": "A.", "body": "   "}, limits)
    assert "missing:body" in problems and "missing:question" in problems


def test_validate_turn_rejects_control_tag_echo():
    limits = turn_limits("feedback", Rung.H3, answer_released=False)
    for tag in (
        "[LOOP PHASE: teach]",
        "[VERDICT: correct]",
        "[CHECK ITEM]",
        "[ACTION: x]",
        "[STUDENT QUESTION]",
        "[GRAPH CONTEXT]",
    ):
        turn = {**GOOD, "body": f"{tag} Look at the slope."}
        assert "control_tag:body" in validate_turn(turn, limits), tag
    assert "control_tag:key_idea" in validate_turn(
        {**GOOD, "key_idea": "[LOOP PHASE: hint] Slope."}, limits
    )


def test_validate_turn_rejects_question_in_body():
    limits = turn_limits("teach", Rung.H3, answer_released=False)
    problems = validate_turn({**GOOD, "body": "Is it the slope? Look closer."}, limits)
    assert "question_outside_question:body" in problems
    problems = validate_turn({**GOOD, "key_idea": "What is a limit?"}, limits)
    assert "question_outside_question:key_idea" in problems


def test_validate_turn_requires_exactly_one_question():
    limits = turn_limits("teach", Rung.H3, answer_released=False)
    bad = (
        "Try the next step.",  # no question mark
        "What is f(x)? And f'(x)?",  # two questions
        "Is it zero?? Maybe.",  # doubled mark, second sentence
        "Look at the slope. What is it?",  # two sentences
        "Why?? ",  # two marks in one sentence
    )
    for q in bad:
        assert "question_shape" in _codes(validate_turn({**GOOD, "question": q}, limits)), q


def test_validate_turn_body_limit_by_ceiling():
    two = "First look at the slope. Then look at the limit."
    four = "One. Two. Three. Four."
    low = turn_limits("hint", Rung.H1, answer_released=False)
    mid = turn_limits("hint", Rung.H3, answer_released=False)
    high = turn_limits("hint", Rung.H5, answer_released=False)
    assert "body_sentences" in _codes(validate_turn({**GOOD, "body": two}, low))
    assert validate_turn({**GOOD, "body": two}, mid) == []
    assert "body_sentences" in _codes(validate_turn({**GOOD, "body": four}, mid))
    assert "body_sentences" in _codes(validate_turn({**GOOD, "body": four}, high))
    assert validate_turn({**GOOD, "body": "One. Two. Three."}, high) == []


def test_validate_turn_key_idea_is_one_sentence():
    limits = turn_limits("teach", Rung.H5, answer_released=False)
    problems = validate_turn({**GOOD, "key_idea": "Slope matters. So does the limit."}, limits)
    assert "key_idea_sentences" in _codes(problems)


def test_latex_is_allowed_on_every_turn():
    """Spec §13 A174: the plain-text rule (A38 06(r), the `latex:<field>`
    problem) is gone — LaTeX is the tutor's math on every phase, rung and
    release state, in every field."""
    bodies = (
        r"The slope is $\frac{1}{2}$ here.",
        "The slope is $x^2$ here.",
        r"Use $a \cdot b$ to multiply.",
        "Stack them.\n$$\n\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}\n$$",
        # plain-text math and a lone dollar amount stay fine
        "The slope is (x^2 - 1)/(x - 1) at $5 each.",
    )
    every = [turn_limits(phase, rung, False) for phase in ("teach", "hint", "feedback") for rung in Rung]
    every.append(turn_limits("feedback", Rung.H6, answer_released=True))
    for limits in every:
        for body in bodies:
            assert validate_turn({**GOOD, "body": body}, limits) == [], (limits, body)
    math_everywhere = {
        "key_idea": r"The slope of $x^{2}$ is $2x$.",
        "body": r"Halve it: $\frac{1}{2}$.",
        "question": r"What is the slope of $x^{2}$ at $x = 3$?",
    }
    problems = validate_turn(math_everywhere, turn_limits("teach", Rung.H5, False))
    assert not [p for p in problems if p.startswith("latex")] and problems == []


# ── LoopTurnOut is a pydantic-validatable TypedDict ──────────────────────────


def test_loop_turn_out_validates_and_supports_partial():
    ta = TypeAdapter(LoopTurnOut)
    assert ta.validate_python(GOOD) == GOOD
    with pytest.raises(ValidationError):
        ta.validate_python({**GOOD, "body": "x" * (params.TURN_BODY_MAX_CHARS + 1)})
    partial = ta.validate_json(
        '{"key_idea": "Slope. ", "body": "Look', experimental_allow_partial="trailing-strings"
    )  # as pydantic-ai streams
    assert partial == {"key_idea": "Slope. ", "body": "Look"}


# ── render_partial ───────────────────────────────────────────────────────────


def test_render_partial_emits_completed_sentences_only():
    assert render_partial({}) == ""
    assert render_partial({"key_idea": "The deriv"}) == ""
    assert render_partial({"key_idea": "Pi is 3."}) == ""  # "3." may be "3.14"
    # a later key being present completes the earlier field
    assert render_partial({"key_idea": "Slope", "body": ""}) == "Key idea: Slope"
    assert (
        render_partial({"key_idea": "Slope.", "body": "Look. Then l"})
        == "Key idea: Slope.\n\nLook."
    )
    assert (
        render_partial({"key_idea": "Slope.", "body": "Look.", "question": "What is"})
        == "Key idea: Slope.\n\nLook."
    )


def test_render_partial_waits_for_earlier_fields():
    # out-of-order emission never skips ahead of a field that has not started
    assert render_partial({"question": "Why? "}) == ""
    assert render_partial({"key_idea": "Slope. ", "question": "Why? "}) == "Key idea: Slope."


def test_render_partial_never_ends_inside_an_open_math_span():
    """Spec §13 A174: the reader never sees raw `$\\frac{1}{`."""
    k = {"key_idea": "Slope."}
    assert render_partial({**k, "body": "Halve it. Then $\\frac{1}{"}) == "Key idea: Slope.\n\nHalve it."
    # a terminator inside the open span is no cut point, whatever follows it
    assert render_partial({**k, "body": "Halve it. So $f(x) = 2. Then m"}) == (
        "Key idea: Slope.\n\nHalve it."
    )
    assert render_partial({**k, "body": "Halve it. So $f(x) = 2.$ Then m"}) == (
        "Key idea: Slope.\n\nHalve it."
    ), "closed, but its sentence is not complete yet"
    assert render_partial({**k, "body": "Halve it. So $f(x) = 2.$ holds. Then m"}) == (
        "Key idea: Slope.\n\nHalve it. So $f(x) = 2.$ holds."
    )
    # a display block opened after a blank line: shown only once it has closed
    opened = "Stack them.\n\n$$\n\\begin{bmatrix} 1 & 2 \\\\ 3"
    assert render_partial({**k, "body": opened}) == "Key idea: Slope.\n\nStack them."
    closed = opened + " & 4 \\end{bmatrix}\n$$\n\nThen a"
    assert render_partial({**k, "body": closed}) == "Key idea: Slope.\n\n" + closed[: -len("\n\nThen a")]
    # a finished field is whole, open delimiter or not (the next field started)
    assert render_partial({**k, "body": "It costs $5", "question": ""}) == (
        "Key idea: Slope.\n\nIt costs $5"
    )


#: Turns whose math holds everything a sentence splitter trips on: decimals,
#: "!" and "." inside spans, a display block with blank lines around and inside
#: it, a currency dollar, a span that ends a field, math in every field.
LATEX_TURNS = [
    {
        "key_idea": "Limits describe approach at 3.5 units.",
        "body": "Look at values near the point, e.g. 2.9. Then compare sides.",
        "question": "What value do both sides approach?",
    },
    {
        "key_idea": "The slope of $x^{2}$ at $x = 0.5$ is $1$.",
        "body": "Halve it: $\\frac{1}{2}$. Then $n!$ grows, so $f(n) = n!.$ holds for \\$5.",
        "question": "What is $\\frac{d}{dx} x^{2}$ at $x = 3.5$?",
    },
    {
        "key_idea": "A matrix product pairs rows with columns.",
        "body": (
            "Write the product.\n\n$$\n\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}"
            "\\begin{bmatrix} x \\\\ y \\end{bmatrix}\n$$\n\nThen read row one. It gives $x + 2y$."
        ),
        "question": "What does row two give?",
    },
    {
        "key_idea": "Expand before you compare $a.b$ terms",
        "body": "$$\n(a + b)^{2} = a^{2} + 2ab + b^{2}\n\n(a - b)^{2} = a^{2} - 2ab + b^{2}\n$$",
        "question": "Which term changes sign, in $(a - b)^{2}$?",
    },
    {
        "key_idea": "It costs $5 here.",  # an unescaped currency dollar: never closed
        "body": "Pay $5 now. Then $x$ more. Done.",  # ...and one that pairs with real math
        "question": "How much is $x$?",
    },
]


@pytest.mark.parametrize("final", LATEX_TURNS)
def test_render_partial_is_a_prefix_of_the_final_render(final):
    full = render_turn(final)
    seen = ""
    order = ("key_idea", "body", "question")
    for i, key in enumerate(order):
        for n in range(len(final[key]) + 1):
            partial = {k: final[k] for k in order[:i]}
            partial[key] = final[key][:n]
            text = render_partial(partial)
            assert full.startswith(text), (key, n, text)
            assert text.startswith(seen), (key, n)  # monotone: deltas only append
            seen = text
            # spec §13 A174: what is shown never stops inside a math span of the
            # final text — the reader never sees raw `$\frac{1}{`
            cut = [(a, b) for a, b in math_spans(full).closed if a < len(text) < b]
            assert not cut, (key, n, text)


def _wire(turn: dict, *, doubled: bool) -> str:
    """The JSON text a model sends for `turn`: every LaTeX backslash written
    twice (as the prompt asks), or — `doubled=False` — ONCE, which JSON then
    reads as an escape."""
    text = json.dumps(turn)
    return text if doubled else text.replace("\\\\", "\\")


#: Turns whose every LaTeX command begins with b, f, n, r or t, so the same
#: text with ONE backslash is still valid JSON — and parses to something else.
EATEN_TURNS = [
    {
        "key_idea": r"Half of $\beta$ is $\frac{\beta}{2}$.",
        "body": (
            r"So $x \neq 0$ here. Then $2 \times 3 \to 6$, and \frac{1}{2} too."
            "\nNext line starts here."
        ),
        "question": r"What is $\theta \times \rho$ when $\theta \neq 0$?",
    },
    {
        "answer_verdict": "partly_correct",
        "key_idea": r"Energy is $E = h\nu$.",
        "body": (
            "Stack it.\n\n"
            r"$$E = h\nu \neq \frac{h}{\nu}$$"
            "\n\n"
            r"Then $\tan \theta$ and $(a\right)$ follow."
        ),
        "question": r"Why is $\nu \neq 0$?",
    },
]


@pytest.mark.parametrize("turn", EATEN_TURNS)
def test_a_streamed_json_turn_with_eaten_backslashes_renders_as_a_monotone_prefix(turn):
    """The property the stream stands on, from the wire up: every prefix of
    the model's JSON text, parsed as pydantic-ai parses a partial and repaired
    at the one seam (`repair_turn`), renders to a prefix of the final served
    text, growing monotonically — and no control character JSON left behind
    is ever shown."""
    template = TurnTemplate(answer_check="answer_verdict" in turn)
    ta = TypeAdapter(LoopTurnOutV2)
    eaten = _wire(turn, doubled=False)
    assert json.loads(_wire(turn, doubled=True)) == turn
    parsed = json.loads(eaten)
    assert parsed != turn and set("".join(parsed.values())) & set("\x08\x0c\t\r")
    # the repaired turn is exactly the turn a doubling model sends
    assert repair_turn(ta.validate_json(eaten)) == turn
    full = render_turn(turn, template)
    seen = ""
    for n in range(len(eaten) + 1):
        try:
            partial = ta.validate_json(eaten[:n], experimental_allow_partial="trailing-strings")
        except ValidationError:
            continue  # not parseable yet: pydantic-ai shows nothing for it either
        text = render_partial(repair_turn(partial), template)
        assert full.startswith(text), (n, text)
        assert text.startswith(seen), (n, text, seen)  # monotone: deltas only append
        assert not set(text) & set("\x08\x0c\t\r"), (n, text)
        seen = text
    assert seen and full.startswith(seen)
    # the doubled wire streams to the same text
    doubled = _wire(turn, doubled=True)
    shown = [
        render_partial(
            repair_turn(ta.validate_json(doubled[:n], experimental_allow_partial="trailing-strings")),
            template,
        )
        for n in range(1, len(doubled) + 1)
    ]
    assert all(full.startswith(s) for s in shown) and shown[-1] and shown == sorted(shown, key=len)


#: Spec §13 A174: turns written with the delimiters the prompt forbids, and the
#: same turns as the student is served them. `\\[2pt]` is a row gap, not a
#: delimiter; `\)\(` and `$c$\(d\)` must stay two spans.
PAREN_TURNS = [
    (
        {
            "key_idea": r"The slope of \(x^{2}\) at \(x = 0.5\) is \(1\).",
            "body": (
                r"Halve it: \(\frac{1}{2}\). Then stack it."
                "\n\n"
                r"\[\begin{bmatrix} 1 & 2 \\[2pt] 3 & 4 \end{bmatrix}\]"
                "\n\n"
                r"So \(f(n) = n!.\) holds."
            ),
            "question": r"What is \(\frac{d}{dx} x^{2}\) at \(x = 3.5\)?",
        },
        {
            "key_idea": r"The slope of $x^{2}$ at $x = 0.5$ is $1$.",
            "body": (
                r"Halve it: $\frac{1}{2}$. Then stack it."
                "\n\n"
                r"$$\begin{bmatrix} 1 & 2 \\[2pt] 3 & 4 \end{bmatrix}$$"
                "\n\n"
                r"So $f(n) = n!.$ holds."
            ),
            "question": r"What is $\frac{d}{dx} x^{2}$ at $x = 3.5$?",
        },
    ),
    (
        {
            "key_idea": r"Two spans side by side stay two: \(a\)\(b\).",
            "body": r"Both $c$\(d\) and \(e\)$f$ work. And \[g. h\] is a block. Then \\( is text.",
            "question": r"Which of \(a\) and \[b\] is inline?",
        },
        {
            "key_idea": r"Two spans side by side stay two: $a$ $b$.",
            "body": r"Both $c$ $d$ and $e$ $f$ work. And $$g. h$$ is a block. Then \\( is text.",
            "question": r"Which of $a$ and $$b$$ is inline?",
        },
    ),
]


def _streams_as_a_monotone_prefix(partials, full: str, template=None) -> None:
    """Every partial, repaired at the one seam and rendered, is a prefix of
    `full`, only ever grows, shows no `\\(` / `\\[` and no eaten control
    character, and never stops inside one of the served text's math spans."""
    from learning.turn_shape import DEFAULT_TEMPLATE

    template = template or DEFAULT_TEMPLATE
    spans = math_spans(full).closed
    seen = ""
    for n, partial in partials:
        text = render_partial(repair_turn(partial), template)
        assert full.startswith(text), (n, text)
        assert text.startswith(seen), (n, text, seen)
        assert not set(text) & set("\x08\x0c\t\r"), (n, text)
        bare = text.replace("\\\\", "")  # an escaped backslash is no delimiter
        assert "\\(" not in bare and "\\[" not in bare, (n, text)
        assert not [1 for a, b in spans if a < len(text) < b], (n, text)
        seen = text
    assert seen and full.startswith(seen)


def _json_prefixes(wire: str, ta: TypeAdapter):
    """(n, parsed partial) for every prefix of the JSON text pydantic-ai could
    parse: what the stream is handed, one character at a time."""
    for n in range(len(wire) + 1):
        try:
            yield n, ta.validate_json(wire[:n], experimental_allow_partial="trailing-strings")
        except ValidationError:
            continue


@pytest.mark.parametrize("written, served", PAREN_TURNS)
def test_a_turn_written_with_paren_delimiters_is_served_with_dollars(written, served):
    """`repair_turn` makes the turn canonical, so the validator, the spans,
    the stream and the saved message meet dollar delimiters only — and the
    prefix property holds from the wire up, field by field and JSON character
    by JSON character."""
    from learning.turn_math import unrendered_math

    assert repair_turn(written) == served
    assert repair_turn(served) == served, "idempotent"
    full = render_turn(served)
    assert unrendered_math(full) == []
    assert validate_turn(repair_turn(written), turn_limits("teach", Rung.H5, False)) == []
    # field by field
    order = ("key_idea", "body", "question")
    by_field = []
    for i, key in enumerate(order):
        for n in range(len(written[key]) + 1):
            partial = {k: written[k] for k in order[:i]}
            partial[key] = written[key][:n]
            by_field.append(((key, n), partial))
    _streams_as_a_monotone_prefix(by_field, full)
    # every prefix of the JSON text (each LaTeX backslash doubled, as the prompt asks)
    wire = json.dumps(written)
    _streams_as_a_monotone_prefix(_json_prefixes(wire, TypeAdapter(LoopTurnOutV2)), full)


def test_a_paren_span_is_a_span_for_the_escape_repair_too():
    """Delimiters first, then the escapes: `\\(x \\neq 0\\)` whose `\\neq` JSON
    ate (the delimiters were doubled, the command was not) is still repaired,
    and streams as a monotone prefix."""
    wire = '{"key_idea": "Halves.", "body": "So \\\\(x \\neq 0\\\\) holds. Then \\\\[\\frac{1}{2}\\\\] too.", "question": "Why?"}'
    parsed = json.loads(wire)
    assert parsed["body"] == "So \\(x \neq 0\\) holds. Then \\[\x0crac{1}{2}\\] too."
    served = {**parsed, "body": r"So $x \neq 0$ holds. Then $$\frac{1}{2}$$ too."}
    assert repair_turn(parsed) == served
    _streams_as_a_monotone_prefix(
        _json_prefixes(wire, TypeAdapter(LoopTurnOutV2)), render_turn(served)
    )


# ── spec §13 A174: no macro definitions, no low-level commands ───────────────


def test_validate_turn_names_a_definition_or_low_level_command():
    from learning.turn_math import DEFINITION_COMMANDS

    limits = turn_limits("teach", Rung.H5, answer_released=False)
    for name in sorted(DEFINITION_COMMANDS):
        body = f"So $\\{name}" + r"{a}{b}$ holds."
        assert validate_turn({**GOOD, "body": body}, limits) == ["tex_command:body"], name
    hidden = r"So $\def\a{6x}\a^{2}$ is the slope."  # renders 6x², reads as nothing
    assert validate_turn({**GOOD, "body": hidden}, limits) == ["tex_command:body"]
    assert "tex_command:key_idea" in validate_turn({**GOOD, "key_idea": r"A $\gdef\x{1}$."}, limits)
    assert "tex_command:question" in validate_turn(
        {**GOOD, "question": r"What is $\let\a=\b \a$?"}, limits
    )
    # released or not, every phase: a turn never needs one
    released = turn_limits("feedback", Rung.H6, answer_released=True)
    assert validate_turn({**GOOD, "body": hidden}, released) == ["tex_command:body"]
    # the whole control word only: ordinary LaTeX is no problem
    fine = r"So $\left( \frac{a}{b} \right) \le c$ and $x \leftarrow y$."
    assert validate_turn({**GOOD, "body": fine}, limits) == []
    # a question that is never served is not judged (A121)
    posing = turn_limits("teach", Rung.H3, False, question=False)
    assert validate_turn({**GOOD, "question": r"$\def\a{1}$ why?"}, posing) == []


#: Turns that hold a definition: (turn, what may be shown at most). Nothing
#: from the command on is ever streamed, finished field or not.
DEFINITION_TURNS = [
    (
        {
            "key_idea": "The slope is a power.",
            "body": r"Start here. Then $\gdef\a{6x}\a^{2}$ is the slope. And more.",
            "question": "Why?",
        },
        "Key idea: The slope is a power.\n\nStart here.",
    ),
    (
        {
            "key_idea": r"The slope $\def\s{6x}\s$ is a power.",
            "body": "Start here. And more.",
            "question": "Why?",
        },
        "",
    ),
    (
        {
            "key_idea": "The slope is a power.",
            "body": "Start here. And more.",
            "question": r"What is \href{https://x.test}{this}?",
        },
        "Key idea: The slope is a power.\n\nStart here. And more.",
    ),
    (
        {
            "key_idea": "The slope is a power.",
            "body": "One.\n\n$$\n\\newcommand{\\R}{\\mathbb{R}}\nx \\in \\R\n$$\n\nTwo.",
            "question": "Why?",
        },
        "Key idea: The slope is a power.\n\nOne.",
    ),
]


@pytest.mark.parametrize("turn, most", DEFINITION_TURNS)
def test_a_partial_never_shows_a_definition_or_anything_after_it(turn, most):
    """The stream stops at the last completed sentence before the command and
    stays there, so the browser never typesets a `\\gdef` that the final
    validation rejects. Still a monotone prefix of the final render."""
    from learning.turn_math import DEFINITION_COMMANDS

    assert any(p.startswith("tex_command") for p in validate_turn(turn, turn_limits("teach", 5, False)))
    full = render_turn(turn)
    assert full.startswith(most)
    seen = ""
    for n, partial in _json_prefixes(json.dumps(turn), TypeAdapter(LoopTurnOutV2)):
        text = render_partial(repair_turn(partial))
        assert most.startswith(text), (n, text)
        assert text.startswith(seen), (n, text, seen)
        assert not [w for w in DEFINITION_COMMANDS if "\\" + w in text], (n, text)
        seen = text
    assert seen == most
    assert render_partial(turn) == most, "the whole turn as a partial: still held"


def test_repair_turn_touches_text_fields_only_and_keeps_a_partial_partial():
    assert repair_turn({}) == {}
    assert repair_turn({"key_idea": "A $\x0crac{1}{2}$"}) == {"key_idea": "A $\\frac{1}{2}$"}
    out = repair_turn({"answer_verdict": "correct", **GOOD})
    assert out == {"answer_verdict": "correct", **GOOD}
    assert list(out) == ["answer_verdict", "key_idea", "body", "question"], "key order is render order"


# ── review round 3: below H4 no math of the model's own (provenance) ────────


def test_invented_math_is_a_letter_digit_expression_the_inputs_never_wrote():
    from learning.turn_shape import invented_math

    turn = {
        "key_idea": "The power rule turns x^n into n*x^(n-1).",
        "body": "For example, the derivative of x^3 is 3x^2.",
        "question": "How would the rule apply to your 5x^4?",
    }
    source = "Student: can we practise derivatives like 5x^4?"
    assert invented_math(turn, source) == ["x^3", "3x^2"], (
        "x^n, n-1 and the student's 5x^4 are fine"
    )
    assert (
        invented_math({"key_idea": "At n == 0 it stops.", "body": "", "question": "Why?"}, "") == []
    )
    assert (
        invented_math({"key_idea": "It is O(n^2).", "body": "", "question": "Why?"}, "O(n^2) time")
        == []
    )


def test_validate_turn_retries_invented_math_below_h4_only():
    from learning.turn_shape import turn_limits, validate_turn

    turn = {
        "key_idea": "The power rule differentiates a power.",
        "body": "For example, x^3 becomes 3x^2.",
        "question": "Where would you use it?",
    }
    below = validate_turn(turn, turn_limits("teach", 3, False), source="practise derivatives")
    assert "invented_math:x^3,3x^2" in below
    assert validate_turn(turn, turn_limits("teach", 4, False), source="practise derivatives") == []
    released = turn_limits("feedback", 3, True)
    assert not any(p.startswith("invented_math") for p in validate_turn(turn, released, source=""))
    assert validate_turn(turn, turn_limits("teach", 3, False)) == [], "no source: not judged"


def test_a_coefficient_counts_only_next_to_a_math_operator():
    """Fix round 2: "3d printing" and "5s" are prose, "2x + 3" is math."""
    from learning.turn_shape import invented_math

    prose = {
        "key_idea": "Think of 3d printing.",
        "body": "It takes 5s to load.",
        "question": "Why?",
    }
    assert invented_math(prose, "") == []
    math_turn = {"key_idea": "Take 2x + 3.", "body": "", "question": "Why?"}
    assert invented_math(math_turn, "") == ["2x"]


# ── spec §13 A174: the same expression in either spelling ────────────────────


def _own(body: str, source: str) -> list[str]:
    from learning.turn_shape import invented_math

    return invented_math({"key_idea": "", "body": body, "question": "Why?"}, source)


def test_a_latex_expression_of_the_models_own_is_invented():
    """`x^{3}`, `3x^{2}` and `2 \\cdot x` are the atoms `x^3`, `3x^2` and `2x`:
    a new one is invented in LaTeX exactly as it was in plain text."""
    assert _own(r"For example, $x^{3}$ becomes $3x^{2}$.", "practise derivatives") == [
        "x^3",
        "3x^2",
    ]
    assert _own(r"Take the line $2 \cdot x + 3$.", "lines") == ["2x"]
    assert _own(r"Take the line $2\times x + 3$.", "lines") == ["2x"]
    assert _own(r"It is $O(n^{2})$.", "how fast is it") == ["n^2"]
    # letters-only notation and prose stay what they were
    assert _own(r"The rule turns $x^{n}$ into $n x^{n-1}$.", "") == []
    assert _own(r"Think of 3d printing for \$5.", "") == []
    # the same turn in plain text names the same atoms
    assert _own("For example, x^3 becomes 3x^2.", "practise derivatives") == ["x^3", "3x^2"]


@pytest.mark.parametrize(
    "turn, source",
    [
        # copied from a PLAIN source into LaTeX
        (r"So $x^{3}$ becomes $3x^{2}$.", "Differentiate x^3: it becomes 3x^2."),
        (r"Start from $f(x) = 3x^{2} + 2x$.", "[CHECK ITEM] f(x) = 3x^2 + 2x"),
        (r"Take $2 \cdot x + 3$.", "the line 2x + 3"),
        (r"It is $O(n^{2})$.", "is it O(n^2) time"),
        # copied from a LATEX source into plain text
        ("So x^3 becomes 3x^2.", r"Differentiate $x^{3}$: it becomes $3x^{2}$."),
        ("Take 2x + 3.", r"the line $2 \cdot x + 3$"),
        # LaTeX to LaTeX, and plain to plain (as before A174)
        (r"So $x^{3}$ becomes $3x^{2}$.", r"Differentiate $x^{3}$: it becomes $3x^{2}$."),
        ("So x^3 becomes 3x^2.", "Differentiate x^3: it becomes 3x^2."),
        # the same expression under another grouping
        (r"Differentiate $e^{2x}$ first.", "what is the derivative of e^(2x)"),
        (r"So $\frac{1}{2}x^{2}$ is the area.", "the integral is 1/2 x^2"),
        (r"So $\frac{1}{2}x^{2}$ is the area.", "the integral is (1/2)x^2"),
    ],
)
def test_an_expression_copied_in_either_spelling_is_given(turn, source):
    assert _own(turn, source) == []
    limits = turn_limits("teach", 3, False)
    full = {"key_idea": "Restate it.", "body": turn, "question": "Why?"}
    assert validate_turn(full, limits, source=source) == []


@pytest.mark.parametrize(
    "turn, source, own",
    [
        # a different expression is invented whichever way either side spells it
        (r"So $x^{4}$ becomes $4x^{3}$.", "Differentiate x^3: it becomes 3x^2.", ["x^4", "4x^3"]),
        ("So x^4 becomes 4x^3.", r"Differentiate $x^{3}$: it becomes $3x^{2}$.", ["x^4", "4x^3"]),
        (r"Differentiate $e^{3x}$ first.", "what is the derivative of e^(2x)", ["e^3x"]),
        # never given by a longer number or power that merely contains it
        (r"Take $2x^{2}$ now.", "the item has 12x^2 in it", ["2x^2"]),
        (r"Take $x^{2}$ now.", r"the item has $x^{25}$ in it", ["x^2"]),
    ],
)
def test_a_new_expression_is_invented_in_either_spelling(turn, source, own):
    assert _own(turn, source) == own
    full = {"key_idea": "Restate it.", "body": turn, "question": "Why?"}
    below = validate_turn(full, turn_limits("teach", 3, False), source=source)
    assert below == ["invented_math:" + ",".join(own)]
    # the gating is what it was: H4 and above, or a released answer, may
    assert validate_turn(full, turn_limits("teach", 4, False), source=source) == []
    assert validate_turn(full, turn_limits("feedback", 3, True), source=source) == []


def test_the_tutors_own_earlier_turns_are_given_text():
    """Fix round 2: restating an expression the tutor itself served in an
    earlier turn is no invention (the validator's provenance includes the
    history's responses, never this run's own attempts)."""
    from pydantic_ai.messages import ModelRequest, ModelResponse, TextPart, UserPromptPart

    from agents.loop_tutor import _given_text

    history = [
        ModelRequest(parts=[UserPromptPart("teach me")]),
        ModelResponse(parts=[TextPart("Key idea: x^3 becomes 3x^2.")]),
        ModelRequest(parts=[UserPromptPart("why?")]),
        ModelResponse(parts=[TextPart("this run's own first attempt: 7x^6")]),
    ]
    given = _given_text(history)
    assert "3x^2" in given and "teach me" in given and "why?" in given
    assert "7x^6" not in given


@pytest.mark.parametrize("source", [
    "Differentiate e^2*x.", "Differentiate e^2 x.", "Differentiate e^(2)*x.",
    r"Differentiate $e^{2} \cdot x$.", r"Differentiate $e^2 \cdot x$.",
])
def test_a_factor_after_an_exponent_is_not_in_the_exponent(source):
    """e^2*x and e^{2x} are different expressions (A174)."""
    assert _own(source=source, body="Differentiate $e^{2x}$ first.") == ["e^2x"]


@pytest.mark.parametrize("source", ["Differentiate e^(2x).", "e^(2x) grows", "$e^{2x}$ grows"])
def test_the_same_exponent_under_another_grouping_is_given(source):
    assert _own(source=source, body="Differentiate $e^{2x}$ first.") == []
