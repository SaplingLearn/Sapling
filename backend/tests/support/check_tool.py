"""Shared by the grader tests: a free-text item, its deps and a grading reply (#927)."""

from __future__ import annotations

from agents.deps import SaplingDeps
from learning.checks import CheckItem, Option, RubricItem, WrongReason


REFERENCE = "The base case stops the recursion; without it the stack grows until overflow."


def _item(**over) -> CheckItem:
    """A decrypted CheckItem (A2 keys, A22 columns)."""
    base = dict(
        id="ci-1",
        course_id="c1",
        concept_key="recursion",
        format="free",
        difficulty=1,
        prompt="Why does every recursive function need a base case?",
        reference_answer=REFERENCE,
        rubric=[
            RubricItem(id="r1", text="names the base case"),
            RubricItem(id="r2", text="explains unbounded growth"),
        ],
        common_wrong=[WrongReason(key="w_loop", text="confuses recursion with a loop")],
        options=None,
        correct_option=None,
        answer_kind="free",
        canonical_answer=None,
        tolerance=None,
        canonical_verified=False,
        stepwise=False,
        source_chunk_ids=[],
        question_hash="qh-1",
        final_answer="the stack grows until overflow",  # A34, verbatim from REFERENCE
    )
    base.update(over)
    return CheckItem(**base)


def _mc_item(**over) -> CheckItem:
    options = [
        Option(letter=letter, text=text, wrong_key=key)
        for letter, text, key in (
            ("A", "It stops the recursion", None),
            ("B", "It makes recursion faster", "w_speed"),
            ("C", "Recursion is a loop that ends on its own", "w_loop"),
        )
    ]
    base = dict(
        format="mc_reason",
        options=options,
        correct_option="A",
        final_answer="It stops the recursion",  # A37: the correct option's text
        common_wrong=[
            WrongReason(key="w_loop", text="confuses recursion with a loop"),
            WrongReason(key="w_speed", text="says the base case is only for speed"),
        ],
    )
    base.update(over)
    return _item(**base)


def _numeric_item(**over) -> CheckItem:
    base = dict(
        answer_kind="numeric", canonical_answer="9.81", tolerance=0.01, canonical_verified=True
    )
    base.update(over)
    return _item(**base)


def _deps(**over) -> SaplingDeps:
    kw = dict(
        user_id="u1",
        course_id="c1",
        supabase=None,
        request_id="r1",
        session_id="s1",
        feature="tutor",
    )
    kw.update(over)
    return SaplingDeps(**kw)


def _good(conf: float = 0.9) -> dict:
    return {
        "addresses_grader": False,
        "contradicts_reference": False,
        "item_results": ["r1:yes", "r2:yes"],
        "confidence": conf,
        "matched_wrong_key": "",
        "feedback_hint": "Think about what stops the calls.",
    }


def _result(**over):
    import agents.grader as g

    base = dict(
        item_results={"r1": True, "r2": True},
        all_yes=True,
        confidence=0.9,
        feedback_hint="Think about what stops the calls.",
        backend="gemini",
    )
    base.update(over)
    return g.GradeResult(**base)


def _answer(**over):
    from agents.tools.check import CheckAnswer

    kw = dict(question_hash="qh-1", answer_text="It stops the calls.")
    kw.update(over)
    return CheckAnswer(**kw)
