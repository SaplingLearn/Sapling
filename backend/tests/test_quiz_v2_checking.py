"""Nothing broken reaches a student (plan Phase 2 step 16; spec §6.5).

The checking step is the last thing between a model's output and a question
on a student's screen, so these tests are mostly about the ways a model is
WRONG while sounding right: a key naming an option that does not exist, a
worked solution whose arithmetic does not check out, a question the gates
disputed.

The other half is the rule that drops must not cascade. Spec §11 is explicit
that a few dropped items shorten a session rather than failing it, and the
tests below pin both ends of that: a short quiz is served, a quiz of two is
not.
"""
from __future__ import annotations

import pytest

from learning.quiz_evidence import EVIDENCE_EXCLUDING_FLAGS
from quiz_v2_fixtures import ITEMS
from services.quiz_v2 import checking
from services.quiz_v2.checking import (
    ARITHMETIC,
    GATE_DROPPED,
    MIN_SERVABLE_ITEMS,
    NOT_USEFUL,
    REPEAT,
    SHAPE,
    Candidate,
    check,
    check_batch,
    enough_to_serve,
    keep_best,
)
from services.quiz_v2.shared.identity import (
    CHOICE_KEYS,
    NOT_THE_QUESTION,
    payload_hash,
    question_hash,
)
from services.quiz_v2.usefulness import MIN_USEFULNESS, Signals


def candidate(type_key: str = "mc", slot: int = 0, **kw) -> Candidate:
    fixture = ITEMS[type_key]
    base = {
        "slot": slot,
        "type_key": type_key,
        "payload": fixture["payload"],
        "key": fixture["key"],
    }
    base.update(kw)
    return Candidate(**base)


# ── 1. shape ────────────────────────────────────────────────────────────────


def test_every_fixture_item_passes_every_check():
    """The 26 types the catalog names are all servable as written.

    This is the floor the rest of the suite stands on: a checking rule that
    rejected a valid item of some type would otherwise show up as a
    mysterious empty quiz for whichever student got that type.
    """
    for index, type_key in enumerate(ITEMS):
        result = check(candidate(type_key, slot=index))
        assert result.servable, f"{type_key}: {result.reason}"


def test_a_key_naming_an_option_that_does_not_exist_is_dropped():
    item = candidate("mc", key={"correct": [99]})
    assert check(item).reason == SHAPE


def test_a_payload_missing_what_its_type_requires_is_dropped():
    item = candidate("mc", payload={"prompt": "Why?"})
    assert check(item).reason == SHAPE


# ── 2. arithmetic ───────────────────────────────────────────────────────────


def test_a_worked_solution_whose_arithmetic_is_wrong_is_dropped():
    """The case this check exists for: the model is fluent and wrong."""
    key = {**ITEMS["calc"]["key"], "worked": ["6.4 pg / 2 = 3.4 pg"]}
    assert check(candidate("calc", key=key)).reason == ARITHMETIC


def test_units_and_prose_around_the_numbers_do_not_fail_an_item():
    """A worked line is allowed to be a sentence. Stripping the units is what
    makes this check usable on real items rather than only on bare sums."""
    key = {
        **ITEMS["calc"]["key"],
        "worked": [
            "6.4 pg / 2 = 3.2 pg after meiosis I",
            "halve it again: 3.2 pg / 2 = 1.6 pg",
        ],
    }
    assert check(candidate("calc", key=key)).servable


def test_a_rounded_worked_line_passes():
    assert checking._line_checks("1 / 3 = 0.33")


def test_a_line_with_no_arithmetic_passes():
    assert checking._line_checks("Both daughter cells are haploid.")
    assert checking._line_checks("Let n = the number of chromosomes")


def test_a_line_the_parser_cannot_read_passes_rather_than_failing_closed():
    """Refusing what we cannot check would throw away correct items for using
    a notation the parser does not know, which is a worse failure than missing
    one bad sum."""
    assert checking._line_checks("f(x) dx = F(b) - F(a)")


def test_a_step_that_grades_one_value_and_shows_another_is_dropped():
    """Otherwise the step marks a right answer wrong and then tells the
    student their right answer was wrong."""
    original = ITEMS["steps"]["key"]["steps"]
    steps = [dict(original[0], show="3.4 pg"), *original[1:]]
    key = {**ITEMS["steps"]["key"], "steps": steps}
    assert check(candidate("steps", key=key)).reason == ARITHMETIC


def test_a_step_whose_shown_value_matches_what_it_grades_is_served():
    assert check(candidate("steps")).servable


def test_a_step_shown_as_prose_rather_than_a_number_is_not_second_guessed():
    original = ITEMS["steps"]["key"]["steps"]
    steps = [dict(original[0], show="half of the original"), *original[1:]]
    key = {**ITEMS["steps"]["key"], "steps": steps}
    assert check(candidate("steps", key=key)).servable


def test_a_type_with_no_worked_solution_is_not_arithmetic_checked():
    assert checking._arithmetic_ok("mc", {"correct": [0]})


# ── 3. the gates (A145) ─────────────────────────────────────────────────────


def test_a_dropped_item_is_served_to_no_one():
    assert check(candidate(gate_status="dropped")).reason == GATE_DROPPED


def test_a_practice_item_is_served_but_is_never_evidence():
    result = check(candidate(gate_status="practice"))
    assert result.servable
    assert not result.evidence_eligible


def test_a_verified_item_is_evidence():
    assert check(candidate(gate_status="verified")).evidence_eligible


@pytest.mark.parametrize("flag", sorted(EVIDENCE_EXCLUDING_FLAGS))
def test_an_item_with_an_evidence_excluding_lint_flag_is_served_but_not_evidence(flag):
    """A132: a cue a student could use instead of knowing the answer makes the
    answer no evidence. The question still counts for their score — the
    student did nothing wrong, the item did."""
    result = check(candidate(lint_flags=(flag,)))
    assert result.servable
    assert not result.evidence_eligible


def test_a_lint_flag_that_does_not_exclude_evidence_leaves_it_eligible():
    assert check(candidate(lint_flags=("negative_stem",))).evidence_eligible


# ── 4. repetition (E6) ──────────────────────────────────────────────────────


def test_an_item_this_student_saw_recently_is_dropped():
    item = candidate()
    assert check(item, recent_hashes=frozenset({item.hash_of()})).reason == REPEAT


def test_identity_is_the_stem_and_the_options_not_the_key():
    """Two items that look the same to a student ARE the same question,
    whatever their keys say — otherwise a model could re-serve a question by
    changing which option it called correct."""
    first = candidate("mc", key={"correct": [0]})
    second = candidate("mc", key={"correct": [1]})
    assert first.hash_of() == second.hash_of()


def test_a_different_stem_is_a_different_question():
    other = candidate("mc", payload={**ITEMS["mc"]["payload"], "prompt": "Else?"})
    assert candidate().hash_of() != other.hash_of()


def test_two_true_false_statements_are_two_questions():
    """A true/false item's prompt is "True or false?" and its statement is
    the question. When identity was the prompt and the options alone, every
    true/false item on a concept was one item: after one quiz the guard
    refused each new one, and a second quiz on the same concepts came up
    short and failed as `not_enough_items`."""
    base = ITEMS["tf"]["payload"]
    first = candidate("tf", payload={**base, "prompt": "True or false?",
                                     "statement": "Crossing over happens in prophase I."})
    second = candidate("tf", payload={**base, "prompt": "True or false?",
                                      "statement": "Sister chromatids part in anaphase I."})
    assert first.hash_of() != second.hash_of()
    assert check(second, recent_hashes=frozenset({first.hash_of()})).servable


@pytest.mark.parametrize("type_key", sorted(
    k for k in ITEMS if not any(ITEMS[k]["payload"].get(c) for c in CHOICE_KEYS)))
def test_a_type_without_options_is_told_apart_by_its_content(type_key):
    """Every type whose question lives outside `options`: change the text
    the student reads (not the prompt) and it is another question."""
    payload = ITEMS[type_key]["payload"]
    changed = _reword(payload)
    if changed == payload:
        pytest.skip(f"{type_key}'s fixture has no text besides its prompt")
    assert candidate(type_key).hash_of() != candidate(type_key, payload=changed).hash_of()


def test_an_options_only_item_keeps_the_identity_it_always_had():
    """Stored hashes stay meaningful: an item that is a stem and options
    hashes exactly as E5 first defined it, so nothing already asked is
    forgotten by the change."""
    payload = ITEMS["mc"]["payload"]
    assert candidate("mc").hash_of() == question_hash(payload["prompt"], payload["options"])


def test_where_a_question_came_from_is_not_what_it_asks():
    """The same question grounded in another passage, filed with other
    retrieval scores or explained in other words is still a repeat."""
    base = ITEMS["tf"]["payload"]
    moved = {**base, "source": {"kind": "material", "chunk_ids": ["c9"], "relevance": 0.9},
             "explanation": "Said another way."}
    assert candidate("tf").hash_of() == candidate("tf", payload=moved).hash_of()


def test_a_renamed_gap_is_the_same_fill_question():
    """The student sees a gap by its place in the sentence, never its id."""
    base = ITEMS["fill"]["payload"]
    renamed = {**base, "segments": [
        {"blank": "gap1", "width": 12} if isinstance(s, dict) else s
        for s in base["segments"]]}
    assert candidate("fill").hash_of() == candidate("fill", payload=renamed).hash_of()


def test_a_whole_float_is_the_number_it_shows():
    """40 and 40.0 render the same; 40 and 40.5 do not."""
    one = question_hash("p", [], content=["40"])
    assert payload_hash({"prompt": "p", "values": [40.0]}) == payload_hash(
        {"prompt": "p", "values": [40]}) == one
    assert payload_hash({"prompt": "p", "values": [40.5]}) != one


def _reword(value):
    """The payload with the first text below the prompt changed."""
    done = [False]
    skip = {"prompt", *NOT_THE_QUESTION}

    def walk(v, top=False):
        if isinstance(v, dict):
            return {k: (v[k] if top and k in skip else walk(v[k])) for k in v}
        if isinstance(v, list):
            return [walk(x) for x in v]
        if isinstance(v, str) and v.strip() and not done[0]:
            done[0] = True
            return v + " (reworded)"
        return v
    return walk(value, top=True)


# ── 5. usefulness (§16.3) ───────────────────────────────────────────────────


def test_an_item_below_the_usefulness_floor_is_dropped():
    useless = Signals(relevance=0.05, grounding="general", bloom="remember",
                      mastery=0.99)
    result = check(candidate(signals=useless))
    assert result.reason == NOT_USEFUL
    assert result.usefulness is not None and result.usefulness < MIN_USEFULNESS


def test_an_item_with_no_signals_is_not_judged_on_usefulness():
    """Usefulness is measured where it can be. An item whose signals were
    never gathered is served, not thrown away for a measurement we did not
    take."""
    assert check(candidate(signals=None)).servable


# ── the batch, and the rule that drops do not cascade ───────────────────────


def test_a_batch_reports_how_short_it_is():
    good = [candidate(slot=i) for i in range(3)]
    bad = [candidate("mc", slot=9, key={"correct": [99]})]
    outcome = check_batch(good + bad, wanted=6)
    assert len(outcome.served) == 3
    assert outcome.short_by == 3


def test_the_drop_counts_are_enums_and_numbers_only():
    """Invariant 14: nothing a student wrote, and nothing a model wrote,
    reaches the operator's analytics."""
    items = [
        candidate("mc", slot=0, key={"correct": [99]}),
        candidate("mc", slot=1, key={"correct": [99]}),
        candidate("mc", slot=2, gate_status="dropped"),
    ]
    counts = check_batch(items, wanted=3).counts
    assert counts == {SHAPE: 2, GATE_DROPPED: 1}
    assert all(isinstance(v, int) for v in counts.values())


def test_a_short_session_is_served_rather_than_failed():
    """Spec §11: a few drops shorten the quiz; they do not fail it."""
    served = [check(candidate(slot=i)) for i in range(MIN_SERVABLE_ITEMS)]
    assert enough_to_serve(served)


def test_a_session_of_two_is_not_a_session():
    served = [check(candidate(slot=i)) for i in range(MIN_SERVABLE_ITEMS - 1)]
    assert not enough_to_serve(served)


def test_one_top_up_round_not_a_retry_loop():
    """A retry loop on a drifting model burns tokens without converging."""
    assert checking.MAX_TOPUP_ROUNDS == 1


# ── keeping the best of a surplus (§16.3) ───────────────────────────────────


def test_a_surplus_keeps_the_most_useful_items():
    results = [
        check(candidate(slot=0, signals=Signals(relevance=0.2, grounding="general"))),
        check(candidate(slot=1, signals=Signals(relevance=0.95, grounding="material"))),
        check(candidate(slot=2, signals=Signals(relevance=0.6, grounding="catalog"))),
    ]
    kept = keep_best(results, 2)
    assert [r.candidate.slot for r in kept] == [1, 2]


def test_what_is_kept_is_served_in_the_sessions_own_order():
    """The planner interleaved the types for a reason; keeping the best must
    not reshuffle what survives into usefulness order."""
    results = [
        check(candidate(slot=i, signals=Signals(relevance=r, grounding="material")))
        for i, r in enumerate([0.9, 0.3, 0.95, 0.4])
    ]
    kept = keep_best(results, 3)
    assert [r.candidate.slot for r in kept] == sorted(r.candidate.slot for r in kept)


def test_keeping_more_than_there_are_keeps_them_all():
    results = [check(candidate(slot=i)) for i in range(2)]
    assert len(keep_best(results, 10)) == 2


def test_two_identical_runs_serve_the_same_quiz():
    """Ties break on slot, not on dict order, so a session is reproducible."""
    results = [
        check(candidate(slot=i, signals=Signals(relevance=0.8, grounding="material")))
        for i in range(5)
    ]
    assert keep_best(results, 3) == keep_best(list(reversed(results)), 3)


# ── an operation written as a word (found with the real writer) ─────────────


@pytest.mark.parametrize("line", [
    "square root of 0.09 = 0.3",
    "sqrt(0.16) = 0.4",
    "0.4 squared = 0.16",
    "half of 6.4 = 3.2",
    "25% = 0.25",
    "log 100 = 2",
])
def test_an_operation_written_as_a_word_is_not_read_as_a_wrong_sum(line):
    """Stripping "square root of" as if it were a unit left "0.09 = 0.3",
    and a correct item was dropped as wrong arithmetic."""
    assert checking._line_checks(line)


def test_a_step_showing_a_square_root_in_words_is_served():
    original = ITEMS["steps"]["key"]["steps"]
    steps = [dict(original[0], value="0.3", show="square root of 0.09 = 0.3"),
             *original[1:]]
    key = {**ITEMS["steps"]["key"], "steps": steps}
    assert check(candidate("steps", key=key)).servable


def test_plain_wrong_arithmetic_is_still_caught():
    assert not checking._line_checks("6.4 / 2 = 3.4")
    assert not checking._line_checks("6.4 pg / 2 = 3.4 pg")
