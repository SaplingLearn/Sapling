"""How each question type actually performs (spec §13, §19.5).

Twenty-six types is a lot of types, and the honest position on day one is
that we do not know which of them teach. This report is how that gets
answered — and these tests are mostly about the ways a per-type table can
lie:

- by counting retries, which makes a type look easier the more students
  struggled with it;
- by counting partial credit as correct, which says a type is easier than
  the students found it;
- by reporting a confident number from four answers;
- by reporting 0.0 discrimination for a type every student got right, which
  reads as "measures nothing" when the truth is "everyone is at the
  ceiling";
- by computing a drop rate from stored items only, which is always zero,
  because a dropped item was never stored.
"""
from __future__ import annotations

import pytest

from services.quiz_v2 import item_stats


def items(*pairs):
    return [{"id": i, "type": t} for i, t in pairs]


def answer(item_id, *, user="u1", outcome="correct", round_=1, attempt=1):
    return {"item_id": item_id, "user_id": user, "outcome": outcome,
            "round": round_, "attempt": attempt}


def many(type_key, n, *, correct, user_prefix="u"):
    """n answers on n items of one type, `correct` of them right."""
    rows = items(*[(f"{type_key}{i}", type_key) for i in range(n)])
    answers = [
        answer(f"{type_key}{i}", user=f"{user_prefix}{i}",
               outcome="correct" if i < correct else "wrong")
        for i in range(n)
    ]
    return rows, answers


# ── counting ────────────────────────────────────────────────────────────────


def test_served_answered_and_correct_are_counted_per_type():
    stats = item_stats.tally(
        items(("i1", "mc"), ("i2", "mc"), ("i3", "calc")),
        [answer("i1"), answer("i2", outcome="wrong"), answer("i3")],
        [],
    )
    assert (stats["mc"].served, stats["mc"].answered, stats["mc"].correct) == (2, 2, 1)
    assert stats["calc"].correct == 1


def test_only_the_first_attempt_counts():
    """A retry is a second look at a question they have already seen.
    Counting it would make a type look easier the more they struggled."""
    stats = item_stats.tally(
        items(("i1", "mc")),
        [answer("i1", outcome="wrong", attempt=1),
         answer("i1", outcome="correct", attempt=2)],
        [],
    )
    assert stats["mc"].answered == 1
    assert stats["mc"].correct == 0


def test_a_later_round_is_not_a_fresh_attempt():
    stats = item_stats.tally(
        items(("i1", "mc")),
        [answer("i1", outcome="wrong", round_=1),
         answer("i1", outcome="correct", round_=2)],
        [],
    )
    assert stats["mc"].correct == 0


def test_the_stored_round_is_a_word():
    """The column holds `main` or `retry`. Reading it as a number raised on
    the first real row, and the admin report lost the whole quiz block."""
    stats = item_stats.tally(
        items(("i1", "mc")),
        [{"item_id": "i1", "outcome": "correct", "round": "retry", "attempt": 1,
          "answered_at": "2026-12-01T10:05:00+00:00"},
         {"item_id": "i1", "outcome": "wrong", "round": "main", "attempt": 1,
          "answered_at": "2026-12-01T10:00:00+00:00"}],
        [],
    )
    assert (stats["mc"].answered, stats["mc"].correct) == (1, 0)


@pytest.mark.parametrize("outcome", ["partial", "wrong", "ungraded", ""])
def test_only_full_credit_is_correct(outcome):
    """A partial is not a correct answer, and a p-value that counted it as
    one would say a type is easier than the students found it."""
    stats = item_stats.tally(items(("i1", "mc")),
                             [answer("i1", outcome=outcome)], [])
    assert stats["mc"].correct == 0
    assert stats["mc"].answered == 1


def test_a_response_to_an_unknown_item_is_ignored():
    """An item outside the range the scan read. Counting it would attribute
    an answer to whichever type happened to share the row."""
    stats = item_stats.tally(items(("i1", "mc")), [answer("gone")], [])
    assert stats["mc"].answered == 0


def test_reports_are_counted_per_type():
    stats = item_stats.tally(
        items(("i1", "mc"), ("i2", "calc")), [],
        [{"item_id": "i2"}, {"item_id": "i2"}],
    )
    assert stats["calc"].reported == 2
    assert stats["mc"].reported == 0


# ── the rates ───────────────────────────────────────────────────────────────


def test_a_p_value_needs_enough_answers():
    """A type three students have seen twice has an anecdote, not a
    p-value, and ranking types by anecdotes is how a planner learns to
    avoid something that was never bad."""
    rows, answers = many("mc", 4, correct=0)
    assert item_stats.tally(rows, answers, [])["mc"].p_value is None


def test_a_p_value_is_reported_once_there_are_enough():
    rows, answers = many("mc", item_stats.MIN_ANSWERS, correct=10)
    assert item_stats.tally(rows, answers, [])["mc"].p_value == 0.5


def test_the_drop_rate_comes_from_the_generation_rows():
    """A dropped item was never stored. Counting only what reached
    `quiz_v2_items` would make the drop rate zero for every type, every
    time — a number that looks fine and means nothing."""
    stats = item_stats.tally(
        items(("i1", "mc")), [], [],
        [{"mc": {"written": 4, "dropped": 3}}],
    )
    assert stats["mc"].drop_rate == 0.75


def test_drop_counts_add_up_across_sessions():
    stats = item_stats.tally(
        items(("i1", "mc")), [], [],
        [{"mc": {"written": 2, "dropped": 1}}, {"mc": {"written": 2, "dropped": 0}}],
    )
    assert stats["mc"].written == 4
    assert stats["mc"].drop_rate == 0.25


def test_a_type_nothing_was_written_for_has_no_drop_rate():
    assert item_stats.tally(items(("i1", "mc")), [], [])["mc"].drop_rate is None


def test_the_report_rate_is_of_served_not_of_answered():
    """A student can report a question they could not answer, and those are
    the reports that matter most."""
    stats = item_stats.tally(
        items(("i1", "mc"), ("i2", "mc")), [], [{"item_id": "i1"}])
    assert stats["mc"].report_rate == 0.5


def test_a_malformed_generation_block_is_skipped_not_crashed():
    stats = item_stats.tally(items(("i1", "mc")), [], [],
                             [{"mc": "nonsense"}, None, {}])
    assert stats["mc"].written == 0


# ── discrimination ──────────────────────────────────────────────────────────


def enough_students(type_key, other, *, agree):
    """One item of each type per student, `agree` deciding whether doing
    well on `type_key` goes with doing well on `other`."""
    rows, answers = [], []
    n = item_stats.MIN_SESSIONS_FOR_DISCRIMINATION + 2
    for i in range(n):
        strong = i % 2 == 0
        rows += items((f"a{i}", type_key), (f"b{i}", other))
        answers.append(answer(f"a{i}", user=f"u{i}",
                              outcome="correct" if strong else "wrong"))
        other_ok = strong if agree else not strong
        answers.append(answer(f"b{i}", user=f"u{i}",
                              outcome="correct" if other_ok else "wrong"))
    return rows, answers


def test_a_type_that_tracks_the_rest_discriminates_positively():
    rows, answers = enough_students("mc", "calc", agree=True)
    assert item_stats.discrimination(rows, answers)["mc"] > 0.9


def test_a_type_that_runs_against_the_rest_discriminates_negatively():
    """Worth surfacing rather than hiding: a type the strong students fail
    is usually a type with a wrong key."""
    rows, answers = enough_students("mc", "calc", agree=False)
    assert item_stats.discrimination(rows, answers)["mc"] < -0.9


def test_discrimination_is_none_below_the_minimum():
    """A confident-looking 0.0 from four students is worse than an honest
    blank."""
    rows = items(("a1", "mc"), ("b1", "calc"))
    answers = [answer("a1"), answer("b1")]
    assert item_stats.discrimination(rows, answers)["mc"] is None


def test_a_type_everyone_gets_right_is_none_not_zero():
    """No variance means the correlation is undefined, not zero. Reporting
    0.0 would read as "measures nothing" when the truth is "every student is
    at the ceiling"."""
    rows, answers = [], []
    for i in range(item_stats.MIN_SESSIONS_FOR_DISCRIMINATION + 2):
        rows += items((f"a{i}", "mc"), (f"b{i}", "calc"))
        answers += [answer(f"a{i}", user=f"u{i}"),
                    answer(f"b{i}", user=f"u{i}",
                           outcome="correct" if i % 2 else "wrong")]
    assert item_stats.discrimination(rows, answers)["mc"] is None


def test_a_student_with_only_one_type_is_not_a_comparison():
    """There is no "accuracy on everything else" to correlate against."""
    rows = items(*[(f"a{i}", "mc") for i in range(20)])
    answers = [answer(f"a{i}", user=f"u{i}") for i in range(20)]
    assert item_stats.discrimination(rows, answers)["mc"] is None


# ── the block ───────────────────────────────────────────────────────────────


def test_the_worst_p_value_is_first():
    """The screen opens on what needs looking at."""
    good_rows, good = many("mc", item_stats.MIN_ANSWERS, correct=18, user_prefix="g")
    bad_rows, bad = many("calc", item_stats.MIN_ANSWERS, correct=2, user_prefix="b")
    out = item_stats.report(good_rows + bad_rows, good + bad, [])
    assert [r["type"] for r in out["types"]] == ["calc", "mc"]


def test_a_type_with_too_few_answers_sorts_last():
    """Whatever its raw accuracy — a type three students have seen is not
    evidence of anything, and letting it head the table would send an admin
    to look at nothing."""
    rows, answers = many("mc", item_stats.MIN_ANSWERS, correct=2)
    thin = items(("t1", "calc"))
    out = item_stats.report(rows + thin, answers + [answer("t1", outcome="wrong")], [])
    assert [r["type"] for r in out["types"]] == ["mc", "calc"]


def test_the_block_carries_only_counts_and_type_keys():
    """Invariant 14: this is an admin table built from a student's quiz.
    Every value in it is a type key or a number."""
    rows, answers = many("mc", 4, correct=1)
    out = item_stats.report(rows, answers, [])
    for row in out["types"]:
        for field, value in row.items():
            assert isinstance(value, (int, float, type(None))) or field == "type"


def test_the_block_says_what_its_minimum_is():
    """So a reader knows why half the p-values are blank."""
    assert item_stats.report([], [], [])["min_answers"] == item_stats.MIN_ANSWERS


def test_an_empty_range_is_an_empty_table_not_an_error():
    out = item_stats.report([], [], [])
    assert out["types"] == []
    assert out["answered"] == 0


# ── the generation rows that feed it ────────────────────────────────────────


def test_checking_tallies_drops_by_type():
    """Both halves — three dropped `calc` items is a crisis out of four and
    a rounding error out of three hundred."""
    from services.quiz_v2.checking import Candidate, Checked, Outcome

    def checked(type_key, *, servable, reason=None):
        return Checked(
            candidate=Candidate(slot=1, type_key=type_key, payload={}, key={}),
            servable=servable, reason=reason)

    outcome = Outcome(
        served=[checked("mc", servable=True), checked("mc", servable=True)],
        dropped=[checked("mc", servable=False, reason="invalid"),
                 checked("calc", servable=False, reason="invalid")],
    )
    assert outcome.counts_by_type == {
        "mc": {"written": 3, "dropped": 1},
        "calc": {"written": 1, "dropped": 1},
    }


def test_the_session_records_the_per_type_drops():
    """Beside the per-reason counts rather than instead of them: "why did
    items drop" and "which types drop" are different questions, and neither
    answer reconstructs the other."""
    import inspect

    from services.quiz_v2 import sessions

    source = inspect.getsource(sessions._finish)
    assert "dropped=outcome.counts," in source
    assert "dropped_by_type=outcome.counts_by_type," in source
