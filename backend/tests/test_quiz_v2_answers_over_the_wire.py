"""Every type can be ANSWERED by a browser (spec §5, §7).

The grader tests pass Python dicts straight to `parse_answer`, and a
Python dict can have integer keys. JSON cannot: a JSON object's key is
always a string, and that is the only way an answer ever reaches the
server.

These models are `strict=True`, which refuses to read `"0"` as `0`. So
every answer field declared `dict[int, ...]` was unsatisfiable by any
client that has ever existed — `case`, `connect`, `data`, `passage` and
`sort` raised `ItemInvalid` on every Check, which escaped the route as a
500 and put "Internal server error." on the screen. Five of the
twenty-six types could not be answered at all, and the whole suite was
green, because no test had sent an answer through JSON.

So each one here is serialised and parsed back first. That one line is
the difference between what the tests were doing and what a browser
does.
"""
from __future__ import annotations

import json

import pytest

from quiz_v2_fixtures import ITEMS
from services.quiz_v2 import grading, types
from services.quiz_v2.catalog import TYPE_KEYS


def over_the_wire(value):
    """The answer as it actually arrives: through JSON, so every object key
    is a string and every tuple is a list."""
    return json.loads(json.dumps(value))


@pytest.mark.parametrize("type_key", sorted(TYPE_KEYS))
def test_a_right_answer_survives_the_wire(type_key):
    parsed = types.parse_answer(type_key, over_the_wire(ITEMS[type_key]["right"]))
    assert parsed is not None


@pytest.mark.parametrize("type_key", sorted(TYPE_KEYS))
def test_a_wrong_answer_survives_the_wire(type_key):
    """A wrong answer must reach the GRADER, not the error handler. An
    answer that cannot parse is a 500, and a student who gets a question
    wrong would meet a crash instead of feedback."""
    parsed = types.parse_answer(type_key, over_the_wire(ITEMS[type_key]["wrong"]))
    assert parsed is not None


@pytest.mark.parametrize("type_key", sorted(TYPE_KEYS))
def test_the_wire_answer_grades_the_same_as_the_dict_one(type_key):
    """And it grades to the same verdict, so JSON is a transport and not a
    second meaning: an int key read as something else would mark the right
    part wrong."""
    fixture = ITEMS[type_key]
    for name in ("right", "wrong"):
        direct = grading.grade(type_key, fixture["payload"], fixture["key"], fixture[name])
        wired = grading.grade(
            type_key, fixture["payload"], fixture["key"], over_the_wire(fixture[name]),
        )
        assert wired.outcome == direct.outcome, f"{type_key}/{name}"
        assert wired.credit == direct.credit, f"{type_key}/{name}"


def test_a_key_that_is_not_a_number_is_still_refused():
    """The keys are converted because JSON has no other kind. A key that is
    not an index at all is a real client bug and must still be reported,
    rather than quietly dropped."""
    with pytest.raises(types.ItemInvalid):
        types.parse_answer("sort", {"bucket_of": {"first": 1}})


def test_the_values_are_still_strict():
    """Strictness was right for the VALUES and this does not relax it: a
    client sending `"2"` where an option index belongs is a bug, and
    coercing it hides the bug until it grades something wrongly."""
    with pytest.raises(types.ItemInvalid):
        types.parse_answer("sort", {"bucket_of": {"0": "1"}})


# ── an unreadable answer is a 400, not a crash (§7) ─────────────────────────


def test_an_answer_the_server_cannot_read_is_a_400_with_a_sentence():
    """`grading.grade` has always carried the comment "may raise
    ItemInvalid: a 400" and nothing ever acted on it, so the exception
    escaped the route unhandled.

    The student's toast read "Internal server error." — about their own
    answer, with nothing to act on, and §7 already has the right answer
    with the right words.
    """
    from services.quiz_v2 import errors, items, store

    item = {
        "id": "qi_1",
        "type": "sort",
        "payload": ITEMS["sort"]["payload"],
        "session": {"id": "qs_1", "status": store.IN_PROGRESS},
    }
    with pytest.raises(errors.QuizV2Error) as caught:
        items.answer(
            "qi_1", user_id="u1",
            body={"answer": {"bucket_of": {"first": 1}}, "wager": "sure"},
            commit_evidence=lambda *a, **k: None,
            item=item,
        )
    assert caught.value.status_code == 400
    assert caught.value.code == errors.QuizV2ErrorCode.ANSWER_SHAPE_INVALID
    # The words a student reads, not the words a log reads.
    assert "shape we could read" in caught.value.detail
