"""The helpers quiz v2 and the old quiz share (quiz-v2 plan Phase 2 step 0).

Phase 4 deletes ``services/quiz/``, so everything v2 also needs had to move
into ``services/quiz_v2/shared/`` first. These tests pin two things:

1. the move changed no behaviour — the old import paths still resolve, and the
   old module objects still carry the names callers import from them;
2. the normalisers and the parser keep the properties the graders rely on
   (spec §5.2), so a later edit to one of them is caught here and not in a
   student's score.
"""
from __future__ import annotations

from fractions import Fraction

import pytest

from services.quiz_v2.shared import identity, numbers, text


# ── The move kept every old path working ────────────────────────────────────


def test_the_old_grading_module_still_exports_the_moved_names():
    from services.quiz import grading

    assert grading.normalize_answer is text.normalize_answer
    assert grading.numeric_value is numbers.numeric_value


def test_the_old_identity_module_still_exports_the_moved_names():
    from services.quiz import identity as old

    assert old.question_hash is identity.question_hash
    assert old.wire_question_hash is identity.wire_question_hash
    assert old.normalize_text is text.normalize_text
    assert old.QUESTION_HASH_LEN == identity.QUESTION_HASH_LEN


def test_the_flat_shim_still_aliases_the_identity_module():
    """``services/quiz_identity.py`` is a sys.modules alias (#118); the move
    must not have turned it into a second copy."""
    import services.quiz.identity as pkg
    import services.quiz_identity as shim

    assert shim is pkg


def test_the_package_exports_each_shared_name_lazily():
    import services.quiz_v2 as v2

    assert v2.normalize_answer is text.normalize_answer
    assert v2.normalize_text is text.normalize_text
    assert v2.numeric_value is numbers.numeric_value
    assert v2.question_hash is identity.question_hash
    with pytest.raises(AttributeError):
        _ = v2.not_a_name


# ── normalize_answer (spec §5.2 "Text") ─────────────────────────────────────


@pytest.mark.parametrize(
    "written,key",
    [
        ("The base case.", "base case"),
        ("  BASE   case ", "base case"),
        ("“Mitosis”", "mitosis"),
        ("a nucleus", "nucleus"),
        ("An enzyme,", "enzyme"),
        ("the\tcell\nwall", "cell wall"),
    ],
)
def test_normalize_answer_folds_presentation_on_both_sides(written, key):
    assert text.normalize_answer(written) == text.normalize_answer(key)


@pytest.mark.parametrize("value", ["C#", "C++", "n!", "p53"])
def test_normalize_answer_keeps_characters_that_carry_meaning(value):
    """The wrapping set is deliberately short: stripping every punctuation
    character would collapse "C#" to "c" and mark a right answer wrong."""
    assert text.normalize_answer(value) == value.casefold()


def test_normalize_answer_strips_only_one_leading_article():
    assert text.normalize_answer("the the cell") == "the cell"


# ── normalize_text (identity, weaker on purpose) ────────────────────────────


def test_normalize_text_folds_whitespace_and_case_but_not_punctuation():
    assert text.normalize_text("Hello,  World") == "hello, world"
    assert text.normalize_text("re\n wrapped") == "re wrapped"
    assert text.normalize_text(None) == ""


def test_normalize_text_keeps_punctuation_so_two_items_stay_two_items():
    """Identity must not be changed by punctuation: "Is X?" and "Is X" are
    different questions, and collapsing them would hide a repeat that is not
    one — or, worse, merge two items' statistics."""
    assert text.normalize_text("Is X?") != text.normalize_text("Is X")


# ── numeric_value (spec §5.2 "Numbers") ─────────────────────────────────────


@pytest.mark.parametrize(
    "written,expected",
    [
        ("1/2", Fraction(1, 2)),
        ("0.5", Fraction(1, 2)),
        ("50%", Fraction(1, 2)),
        ("1,200", Fraction(1200)),
        ("3.2e-3", Fraction(32, 10000)),
        ("-4", Fraction(-4)),
        ("−4", Fraction(-4)),  # U+2212, what a word processor pastes
        ("1 1/2", Fraction(3, 2)),
        ("-1 1/2", Fraction(-3, 2)),
        ("1⁄2", Fraction(1, 2)),  # U+2044 fraction slash
        (".25", Fraction(1, 4)),
    ],
)
def test_numeric_value_parses_the_notations_the_spec_lists(written, expected):
    assert numbers.numeric_value(written) == expected


@pytest.mark.parametrize(
    "written",
    [
        "",
        "   ",
        "abc",
        "3.2 pg",       # a unit is the key's business, never guessed here
        "2x + 1",       # algebra is not evaluated
        "1,5",          # ambiguous: a comma is only a thousands group of three
        "1/0",
        "9" * 200,      # past the length bound
    ],
)
def test_numeric_value_refuses_what_it_cannot_parse_exactly(written):
    assert numbers.numeric_value(written) is None


def test_numeric_value_is_exact_not_floating_point():
    """Fractions, not floats: 0.1 + 0.2 == 0.3 has to hold when a student
    writes a third as 1/3 and the key says 0.333… would not match it."""
    assert numbers.numeric_value("1/3") * 3 == 1
    assert numbers.numeric_value("0.1") + numbers.numeric_value("0.2") == numbers.numeric_value("0.3")


# ── question_hash (E5) ──────────────────────────────────────────────────────


def test_question_hash_ignores_presentation_and_option_order():
    a = identity.question_hash("Which organelle makes ATP?", ["Mitochondrion", "Nucleus"])
    b = identity.question_hash("which   organelle makes ATP?", ["Nucleus", "mitochondrion"])
    assert a == b


def test_question_hash_separates_genuinely_different_items():
    a = identity.question_hash("Which organelle makes ATP?", ["Mitochondrion", "Nucleus"])
    b = identity.question_hash("Which organelle makes ATP?", ["Mitochondrion", "Ribosome"])
    assert a != b


def test_question_hash_is_stable_across_processes():
    """The value the pre-move code produced, recorded here: a hash that changed
    per process, per deploy, or in this move would silently re-key every
    historical item."""
    assert identity.question_hash("Q", ["a", "b"]) == "e443921b8c8dc2bd"
    assert len(identity.question_hash("Q", ["a"])) == identity.QUESTION_HASH_LEN


def test_question_hash_keeps_duplicate_options_distinct():
    assert identity.question_hash("Q", ["a", "a"]) != identity.question_hash("Q", ["a"])


def test_wire_question_hash_trusts_a_stored_hash_over_a_recompute():
    stored = {"question": "Q", "options": [{"text": "a"}], "question_hash": "deadbeefdeadbeef"}
    assert identity.wire_question_hash(stored) == "deadbeefdeadbeef"


def test_wire_question_hash_recomputes_for_rows_written_before_e5():
    legacy = {"question": "Q", "options": [{"text": "a"}, {"text": "b"}]}
    assert identity.wire_question_hash(legacy) == identity.question_hash("Q", ["a", "b"])


@pytest.mark.parametrize(
    "value",
    [None, "not a dict", {}, {"question": "Q"}, {"question": "Q", "options": []},
     {"question": "Q", "options": [{"no_text": 1}]}, {"question": "Q", "options": [7]}],
)
def test_wire_question_hash_is_none_when_the_shape_has_no_identity(value):
    assert identity.wire_question_hash(value) is None


# ── The modules that moved whole, as sys.modules aliases ────────────────────


@pytest.mark.parametrize(
    "old,flat,new",
    [
        ("services.quiz.algebra", "services.quiz_algebra", "services.quiz_v2.shared.algebra"),
        ("services.quiz.repetition", "services.quiz_repetition",
         "services.quiz_v2.shared.repetition"),
    ],
)
def test_a_module_that_moved_whole_is_one_object_under_every_path(old, flat, new):
    """``algebra`` and ``repetition`` moved into shared/ wholesale. Both old
    paths are sys.modules ALIASES, not re-exports, so a
    ``patch("services.quiz.repetition.<name>")`` — which the E6 tests use —
    still reaches the code that runs. A re-export would silently stop
    intercepting."""
    import importlib

    assert importlib.import_module(old) is importlib.import_module(new)
    assert importlib.import_module(flat) is importlib.import_module(new)


def test_algebra_still_decides_equivalence_the_same_way():
    from services.quiz_v2.shared import algebra

    assert algebra.equivalent_algebra("2x + 1", "1 + 2*x")
    assert algebra.equivalent_algebra("2xy", "2*x*y")
    assert not algebra.equivalent_algebra("2x + 1", "2x + 2")
    with pytest.raises(ValueError):
        algebra.parse_algebra("sin(x)")  # functions are outside the grammar


def test_shared_modules_never_import_the_old_quiz_package():
    """The dependency points one way only: Phase 4 deletes services/quiz/, and
    anything in shared/ that reached back into it would break on that day."""
    import ast
    import pathlib

    def imported_modules(tree):
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                yield from (alias.name for alias in node.names)
            elif isinstance(node, ast.ImportFrom) and node.module and not node.level:
                yield node.module

    shared = pathlib.Path(__file__).resolve().parents[1] / "services" / "quiz_v2" / "shared"
    offenders = sorted(
        f"{path.name} -> {module}"
        for path in shared.glob("*.py")
        for module in imported_modules(ast.parse(path.read_text(encoding="utf-8")))
        if module == "services.quiz" or module.startswith("services.quiz.")
        or (module.startswith("services.quiz_") and not module.startswith("services.quiz_v2"))
    )
    assert offenders == []
