"""Builders for the showcase bank's drafts (db/showcase_loop_items.py)."""

from __future__ import annotations

from learning.checks import CheckItemDraft, OptionDraft

FREE = "free"
TEACHBACK = "teachback"
MC_REASON = "mc_reason"

# ── builders ────────────────────────────────────────────────────────────────


def _reference(body: str, final: str) -> str:
    """A34: the model answer closes with 'Final answer: <final_answer>.'."""
    return f"{body} Final answer: {final}."


def _open(
    fmt: str,
    concept: str,
    difficulty: int,
    prompt: str,
    body: str,
    final: str,
    rubric: list[str],
    wrong: list[tuple[str, str]],
    *,
    numeric: str = "",
) -> CheckItemDraft:
    """A free or teachback draft. `wrong` pairs each common wrong reason's
    snake_case key with its sentence; `numeric` is the canonical value of an
    item whose whole answer is one number."""
    return CheckItemDraft(
        concept=concept,
        format=fmt,
        difficulty=difficulty,
        prompt=prompt,
        reference_answer=_reference(body, final),
        final_answer=final,
        rubric=rubric,
        wrong_keys=[key for key, _ in wrong],
        wrong_texts=[text for _, text in wrong],
        answer_kind="numeric" if numeric else "free",
        canonical_answer=numeric,
    )


def _free(*args, **kwargs) -> CheckItemDraft:
    return _open(FREE, *args, **kwargs)


def _teach(*args, **kwargs) -> CheckItemDraft:
    return _open(TEACHBACK, *args, **kwargs)


def _mc(
    concept: str,
    difficulty: int,
    prompt: str,
    body: str,
    correct: str,
    distractors: list[tuple[str, str, str]],
    rubric: list[str],
) -> CheckItemDraft:
    """An mc_reason draft: the correct option's text (also the final answer),
    then each distractor as (text, misconception_key, misconception_text).
    Code letters the options and places the correct one at write time (A37)."""
    options = [OptionDraft(text=correct, is_correct=True)] + [
        OptionDraft(text=text, is_correct=False, misconception_key=key, misconception_text=why)
        for text, key, why in distractors
    ]
    return CheckItemDraft(
        concept=concept,
        format=MC_REASON,
        difficulty=difficulty,
        prompt=prompt,
        options=options,
        reference_answer=_reference(body, correct),
        final_answer=correct,
        rubric=rubric,
    )
