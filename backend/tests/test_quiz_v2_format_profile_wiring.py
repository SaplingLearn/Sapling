"""The format profile actually reaching the two things that read it (Q6).

`format_profile.py` has been tested as arithmetic since it was written. What
these tests are about is that it is CONNECTED: the learner brief says a line
about formats, and the quiz planner receives the nudges. A pure module
nothing calls is a module that passes its own tests forever while changing
nothing for a student.

Two rules hold throughout, and they are the reason this feed is allowed to
exist at all:

- **structured data only** (invariant 8) — counts and accuracies, never a
  word the student wrote, because this text reaches a model's prompt;
- **never load-bearing** — every surface here degrades to its default when
  the read fails. A quiz with the preset's own order is a quiz.
"""
from __future__ import annotations

import pytest

from learning import format_profile, learner_brief
from learning.format_profile import FormatStat


def stats(**kw) -> dict[str, FormatStat]:
    return {k: FormatStat(key=k, attempts=a, correct=c) for k, (a, c) in kw.items()}


# ── the learner brief reads it ──────────────────────────────────────────────


def test_the_brief_says_a_line_about_formats(monkeypatch):
    monkeypatch.setattr(
        "learning.format_profile_store.read_profile",
        lambda user_id, **kw: stats(mc=(20, 19), calc=(20, 2)),
    )
    line = learner_brief._formats_section("u1", "c1")
    assert line.startswith("Formats:")
    assert "strong at" in line and "weak at" in line


def test_the_brief_says_nothing_when_there_is_no_record(monkeypatch):
    """Silent by default: the brief has a hard character budget, and a
    sentence about formats earns its space only when it would change how the
    Tutor teaches."""
    monkeypatch.setattr("learning.format_profile_store.read_profile",
                        lambda user_id, **kw: {})
    assert learner_brief._formats_section("u1", "c1") == ""


def test_the_brief_says_nothing_when_no_format_stands_out(monkeypatch):
    monkeypatch.setattr(
        "learning.format_profile_store.read_profile",
        lambda user_id, **kw: stats(mc=(20, 12), calc=(20, 11)),
    )
    assert learner_brief._formats_section("u1", "c1") == ""


def test_a_failed_read_drops_the_line_rather_than_the_brief(monkeypatch):
    """`_section` swallows it. A student's brief is worth more than its
    formats line."""
    def explode(user_id, **kw):
        raise RuntimeError("db down")

    monkeypatch.setattr("learning.format_profile_store.read_profile", explode)
    assert learner_brief._section(
        "formats", lambda: learner_brief._formats_section("u1", "c1")) == ""


def test_the_formats_line_carries_no_student_text(monkeypatch):
    """Invariant 8: this line goes into a model's prompt. Everything in it is
    a format key and a number."""
    monkeypatch.setattr(
        "learning.format_profile_store.read_profile",
        lambda user_id, **kw: stats(mc=(20, 19), calc=(20, 2)),
    )
    line = learner_brief._formats_section("u1", "c1")
    families = set(format_profile.FORMAT_FAMILIES)
    words = {w.strip(".,").lower() for w in line.split()}
    assert words <= ({"formats:", "strong", "at", "weak"} | families)


def test_the_formats_section_is_last(monkeypatch):
    """The brief's section order is a priority order — `_fit` drops what does
    not fit. A concept's state changes WHAT to teach; a format preference
    only changes how to ask."""
    import inspect

    source = inspect.getsource(learner_brief.build_brief)
    assert source.index('_section("formats"') > source.index('_section("states"')
    assert source.index('_section("formats"') > source.index('_section("closes"')


# ── the planner reads it ────────────────────────────────────────────────────


def test_a_weak_format_is_nudged_up_not_down():
    """The opposite of a recommendation engine, and the right way round for
    a study tool: practising what you are already good at moves no mastery."""
    prefs = format_profile.planner_preferences(stats(short=(20, 2)))
    assert prefs["short"] > 0


def test_a_strong_format_is_nudged_down():
    prefs = format_profile.planner_preferences(stats(mc=(20, 19)))
    assert prefs["mc"] < 0


def test_a_format_with_too_few_attempts_is_not_nudged():
    """Three answers is noise, and nudging on noise would make a student's
    quiz lurch on their first bad morning."""
    assert format_profile.planner_preferences(stats(mc=(2, 0))) == {}


def test_the_planner_takes_the_nudges():
    from services.quiz_v2 import planner

    assert "preferences" in planner.plan_session.__code__.co_varnames


def test_the_session_service_passes_them_through():
    import inspect

    from services.quiz_v2 import sessions

    assert "preferences" in inspect.signature(sessions.generate).parameters
    assert "preferences=preferences" in inspect.getsource(sessions.generate)


def test_a_nudge_can_never_add_a_type_the_student_turned_off():
    """§16.4: the type picker is a hard constraint on the SET. Preferences
    only reorder within it."""
    from services.quiz_v2 import planner

    order = planner._type_order(
        "mixed", ["mc", "short"], {"calc": 99.0, "label": 99.0})
    assert set(order) <= {"mc", "short"}


def test_a_nudge_is_clamped_however_large_the_preference():
    """The store is read from a journal; a bug upstream must not be able to
    rewrite the preset's order wholesale."""
    from services.quiz_v2 import planner

    wild = planner._type_order("mixed", ["mc", "short", "calc"],
                               {"calc": 1000.0})
    tame = planner._type_order("mixed", ["mc", "short", "calc"],
                               {"calc": planner.PREFERENCE_NUDGE})
    assert wild == tame


# ── the read itself ─────────────────────────────────────────────────────────


def test_the_read_asks_only_for_quiz_rows(monkeypatch):
    """Rows with no surface are the loop's own. This is a report about QUIZ
    formats, and counting the loop's answers in it would make the two
    surfaces' records the same record."""
    seen = {}

    class FakeTable:
        def select(self, *cols, **kw):
            seen.update(kw.get("filters") or {})
            return []

    monkeypatch.setattr("learning.format_profile_store.table",
                        lambda _name: FakeTable())
    from learning.format_profile_store import read_profile

    read_profile("u1")
    assert seen["surface_type"] == "not.is.null"
    assert seen["event_type"] == "eq.evidence"


def test_the_read_is_scoped_to_the_student(monkeypatch):
    seen = {}

    class FakeTable:
        def select(self, *cols, **kw):
            seen.update(kw.get("filters") or {})
            return []

    monkeypatch.setattr("learning.format_profile_store.table",
                        lambda _name: FakeTable())
    from learning.format_profile_store import read_profile

    read_profile("u1")
    assert seen["graph_nodes.user_id"] == "eq.u1"


def test_the_read_is_bounded(monkeypatch):
    """A student with thousands of answers has a record long before this."""
    seen = {}

    class FakeTable:
        def select(self, *cols, **kw):
            seen.update(kw)
            return []

    monkeypatch.setattr("learning.format_profile_store.table",
                        lambda _name: FakeTable())
    from learning.format_profile_store import MAX_ROWS, read_profile

    read_profile("u1")
    assert seen["limit"] == MAX_ROWS


def test_a_failed_read_is_an_empty_record_not_an_error(monkeypatch):
    def explode(_name):
        raise RuntimeError("db down")

    monkeypatch.setattr("learning.format_profile_store.table", explode)
    from learning.format_profile_store import read_profile

    assert read_profile("u1") == {}


@pytest.mark.parametrize("field", ["surface_type", "correct", "student_confidence"])
def test_the_read_asks_for_what_the_arithmetic_needs(monkeypatch, field):
    asked = []

    class FakeTable:
        def select(self, *cols, **kw):
            asked.extend(cols)
            return []

    monkeypatch.setattr("learning.format_profile_store.table",
                        lambda _name: FakeTable())
    from learning.format_profile_store import read_profile

    read_profile("u1")
    assert field in ",".join(asked)


def _journal(monkeypatch, rows, *, voided=frozenset(), seen=None):
    """A journal that answers with `rows`, and a void record of `voided`."""
    class FakeTable:
        def select(self, *cols, **kw):
            if seen is not None:
                seen.update(kw)
            return list(rows)

    def voids(**scope):
        if isinstance(voided, Exception):
            raise voided
        return set(voided)

    monkeypatch.setattr("learning.format_profile_store.table",
                        lambda _name: FakeTable())
    monkeypatch.setattr("learning.format_profile_store.voided_event_ids", voids)


def _answer(i: int, *, correct: bool = True, surface: str = "mc") -> dict:
    return {"id": f"e{i}", "created_at": f"2026-12-01T00:00:{i:02d}+00:00",
            "question_hash": f"q{i}", "correct": correct, "max_rung": 0,
            "surface_type": surface, "student_confidence": None,
            "assisted": False, "same_session_recheck": False}


def test_a_void_row_is_left_out(monkeypatch):
    """Spec §13 A123: an answer graded against an item staff retired is no
    evidence, so it is no part of a format record either."""
    from learning.format_profile_store import read_profile

    rows = [_answer(i) for i in range(4)] + [_answer(9, correct=False)]
    _journal(monkeypatch, rows, voided={"e9"})
    record = read_profile("u1")
    assert (record["mc"].attempts, record["mc"].correct) == (4, 4)


def test_the_void_read_is_for_this_student(monkeypatch):
    from learning.format_profile_store import read_profile

    asked = {}

    def voids(**scope):
        asked.update(scope)
        return set()

    _journal(monkeypatch, [_answer(1)])
    monkeypatch.setattr("learning.format_profile_store.voided_event_ids", voids)
    read_profile("u1")
    assert asked == {"user_id": "u1"}


def test_a_failed_void_read_is_an_empty_record(monkeypatch):
    """Not a record that may be counting void rows, and not an error."""
    from learning.format_profile_store import read_profile

    _journal(monkeypatch, [_answer(i) for i in range(5)],
             voided=RuntimeError("db down"))
    assert read_profile("u1") == {}


def test_a_course_scopes_the_read(monkeypatch):
    from learning.format_profile_store import read_profile

    seen = {}
    _journal(monkeypatch, [], seen=seen)
    read_profile("u1", course_id="c1")
    assert seen["filters"]["graph_nodes.course_id"] == "eq.c1"
    assert seen["filters"]["graph_nodes.user_id"] == "eq.u1"


def test_no_course_reads_every_course(monkeypatch):
    from learning.format_profile_store import read_profile

    seen = {}
    _journal(monkeypatch, [], seen=seen)
    read_profile("u1")
    assert "graph_nodes.course_id" not in seen["filters"]


def test_the_brief_asks_for_its_own_course(monkeypatch):
    seen = {}
    _journal(monkeypatch, [], seen=seen)
    learner_brief._formats_section("u1", "c1")
    assert seen["filters"]["graph_nodes.course_id"] == "eq.c1"


def test_the_cap_keeps_the_newest_rows(monkeypatch):
    """Oldest first with a limit would freeze a long history at its start."""
    from learning.format_profile_store import read_profile

    seen = {}
    _journal(monkeypatch, [], seen=seen)
    read_profile("u1")
    assert seen["order"].split(",")[0] == "created_at.desc"


def test_a_newest_first_read_still_counts_the_first_attempt(monkeypatch):
    """`profile` orders the rows itself: the retry that comes back first is
    still the second attempt."""
    from learning.format_profile_store import read_profile

    first = [_answer(i, correct=False) for i in range(4)]
    retries = [{**_answer(i), "id": f"r{i}",
                "created_at": f"2026-12-02T00:00:{i:02d}+00:00"} for i in range(4)]
    _journal(monkeypatch, retries[::-1] + first[::-1])
    record = read_profile("u1")
    assert (record["mc"].attempts, record["mc"].correct) == (4, 0)


# ── the store and the arithmetic must agree on column names ─────────────────


#: Every key `format_profile` reads off a journal row. The pure module uses
#: `row.get(...)`, so a column the store forgot to select is not an error
#: there — it is a silently absent field, and the whole report quietly
#: becomes "nobody has a format record". The store's read fails the same
#: way: PostgREST 400s on an unknown column and the except returns {}.
#: Both failures are invisible, which is why this is pinned.
_READ_BY_THE_ARITHMETIC = frozenset({
    "id", "created_at", "question_hash", "correct", "max_rung",
    "assisted", "same_session_recheck", "surface_type", "student_confidence",
})


def _selected_columns() -> set[str]:
    import inspect
    import re

    source = inspect.getsource(
        __import__("learning.format_profile_store", fromlist=["x"]).read_profile)
    columns: set[str] = set()
    for chunk in re.findall(r'"([a-z_,!()]+)"', source):
        for part in chunk.split(","):
            name = part.strip()
            # drop the PostgREST embed, e.g. graph_nodes!inner(user_id)
            if name and "!" not in name and "(" not in name:
                columns.add(name)
    return columns


def test_the_store_selects_every_column_the_arithmetic_reads():
    missing = _READ_BY_THE_ARITHMETIC - _selected_columns()
    assert not missing, f"not selected, so always absent: {sorted(missing)}"


def test_every_pinned_column_exists_on_the_journal():
    """`node_mastery_events` really has these. A select naming a column that
    does not exist 400s, the read returns {} and the report is blank for
    everyone, forever, with nothing in the logs but one warning."""
    import pathlib

    migrations = pathlib.Path(__file__).resolve().parent.parent / "db" / "migrations"
    text = "\n".join(p.read_text(encoding="utf-8", errors="ignore")
                     for p in migrations.glob("*.sql"))
    for column in sorted(_READ_BY_THE_ARITHMETIC - {"id", "created_at"}):
        assert column in text, f"{column} is in no migration"
