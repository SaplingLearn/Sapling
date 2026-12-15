"""What the loop tutor's output check says and reads (PKG-07 unblock S1;
spec §13 A121, A174).

`agents/loop_tutor.py::_validate_loop_turn` judges every FINAL turn; this
module holds its parts that are text, not policy: the wording of an output
retry (`_retry_message`, which since A174 asks for LaTeX on every turn), the
leak retry (`LEAK_RETRY_MESSAGE`), and the provenance invented math is judged
against (`_given_text`). Moved out of `agents/loop_tutor.py` unchanged
(the source-file length ratchet, #1089); that module re-exports all three.
"""

from __future__ import annotations

from pydantic_ai.messages import (
    ModelRequest,
    ModelResponse,
    TextPart,
    ToolReturnPart,
    UserPromptPart,
)

from learning.turn_shape import TurnLimits


def _retry_message(problems: list[str], limits: TurnLimits) -> str:
    """The named problems of an output retry. Off the v2 variant the wording
    is 7fa9cd0e's (spec §13 A121) but for the math clause, which since spec
    §13 A174 asks for LaTeX on every turn."""
    return (
        "Your turn broke the loop's turn shape (" + "; ".join(problems) + "). "
        "Rewrite it: "
        + (
            "answer_verdict comes first and is exactly one of correct, "
            "partly_correct, incorrect, not_an_answer; "
            if limits.answer_check
            else ""
        )
        + "key_idea is ONE declarative sentence with no '?'; body has "
        f"at most {limits.body_max_sentences} sentence"
        f"{'s' if limits.body_max_sentences != 1 else ''} and no '?'; "
        + (
            'question is empty (""): a check question follows this turn. '
            if limits.v2 and not limits.question
            else "question is exactly one sentence ending in a single '?'. "
        )
        + "Never echo a [LOOP PHASE] or other bracketed control block; keep math "
        "in LaTeX inside $...$, every LaTeX backslash doubled in the JSON."
        + (
            " Below H4 use no example, exercise or expression of your own: only "
            "the ones the student or the item wrote."
            if any(p.startswith("invented_math") for p in problems)
            else ""
        )
        + (
            # spec §13 A174: a clause of its own, so every other retry's
            # wording is unchanged
            " Define no macros and use no low-level TeX commands (\\def, "
            "\\newcommand, \\let, \\href and the like): write the math out in "
            "plain LaTeX."
            if any(p.startswith("tex_command") for p in problems)
            else ""
        )
    )


def _run_start(messages: list) -> int:
    """The index of this run's prompt: the last request carrying a UserPromptPart."""
    for i in range(len(messages) - 1, -1, -1):
        m = messages[i]
        if isinstance(m, ModelRequest) and any(isinstance(p, UserPromptPart) for p in m.parts):
            return i
    return 0


def _given_text(messages: list) -> str:
    """Everything the model was GIVEN: the user prompts, the history's user rows
    AND the tutor's earlier served turns (fix round 2: restating its own prior
    expression is no invention), and tool results — never this run's own
    attempts nor the system prompt. The provenance `validate_turn` checks
    invented math against (the served leak check reads only what the STUDENT
    can see: services/loop/guard.py `_visible_text`)."""
    start = _run_start(messages)
    parts = []
    for i, m in enumerate(messages):
        if isinstance(m, ModelRequest):
            for p in m.parts:
                if isinstance(p, (UserPromptPart, ToolReturnPart)):
                    content = p.content if isinstance(p.content, str) else str(p.content)
                    parts.append(content)
        elif isinstance(m, ModelResponse) and i < start:
            parts += [p.content for p in m.parts if isinstance(p, TextPart)]
    return "\n".join(parts)


#: The named problem of a leak retry (fix round 2, N1). It never quotes the answer.
LEAK_RETRY_MESSAGE = (
    "Your turn states, implies or confirms the check item's answer, which this "
    "rung forbids. Rewrite all three fields so none of them gives the answer "
    "away (not in words, symbols, a letter or a paraphrase); copying the "
    "item's or the student's own wording is fine. Ask your one question instead."
)
