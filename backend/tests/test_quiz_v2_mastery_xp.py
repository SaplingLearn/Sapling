"""XP from mastery (plan Phase 2 step 12; spec §9.4, §21.1 "§9.4 mastery XP").

The promise is one sentence — XP is 1,000 x the mastery the knowledge graph
shows — and almost every test here is about one of the ways that could stop
being true: the graph and the XP computing it differently, a retried answer
counting twice, decay not showing up, or the flag failing to be reversible.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from unittest.mock import patch

import pytest

from learning.mastery_xp import XP_PER_MASTERED_CONCEPT, mastery_xp, xp_for_mastery
from learning.params import BKT_MASTERED, BKT_MASTERED_MIN_STRONG
from learning.shown_mastery import MASTERED_SHOWN, UNMEASURED_SHOWN, shown_mastery
from services import mastery_xp_service, xp_source


@dataclass
class FakeState:
    """A decayed LearnerState, as `read_states` hands one back."""

    p_known: float = 0.5
    n_strong_unassisted: int = 0
    opps: int = 1


def node(node_id: str, root: bool = False) -> dict:
    return {"id": node_id, "is_subject_root": root}


# ── current_total: the read against the real columns ───────────────────────


def test_the_total_reads_columns_graph_nodes_has():
    """`is_subject_root` is a flag the graph read adds in Python, not a
    column. Selecting it was a 400 on every read of the total, which a mocked
    table could not show; a subject root is stored as its tier."""
    seen = {}

    def pages(handle, columns, **kwargs):
        seen["columns"] = columns
        return iter([
            {"id": "root", "mastery_tier": "subject_root"},
            {"id": "n1", "mastery_tier": "learning"},
        ])

    def states(user_id, node_ids):
        seen["node_ids"] = list(node_ids)
        return {"n1": FakeState(p_known=0.5), "root": FakeState(p_known=0.9)}

    with patch.object(mastery_xp_service, "page_all", pages), \
         patch.object(mastery_xp_service, "table", lambda name: name), \
         patch.object(mastery_xp_service, "read_states", states):
        total = mastery_xp_service.current_total("u1")

    assert seen["columns"] == "id,mastery_tier"
    assert seen["node_ids"] == ["n1"]
    assert total == 500


# ── shown_mastery: the one number both the graph and the XP read ────────────


def test_a_mastered_concept_shows_exactly_one():
    """Spec §8.4: the graph's 100% and the XP's 1,000 are the same statement,
    so they are the same number."""
    state = FakeState(p_known=BKT_MASTERED, n_strong_unassisted=BKT_MASTERED_MIN_STRONG)
    assert shown_mastery(state) == MASTERED_SHOWN


def test_belief_alone_is_never_mastered():
    """A long run of multiple choice can push p_known high and still not buy
    mastered, because the strong-observation count is part of the rule."""
    state = FakeState(p_known=0.999, n_strong_unassisted=BKT_MASTERED_MIN_STRONG - 1)
    assert shown_mastery(state) < MASTERED_SHOWN
    assert shown_mastery(state) == pytest.approx(0.999)


def test_an_unmastered_concept_shows_its_decayed_belief():
    assert shown_mastery(FakeState(p_known=0.64)) == pytest.approx(0.64)


def test_a_concept_with_no_graded_answer_of_its_own_shows_nothing():
    """"Not started", never the prior: showing the prior would tell a student
    they are a third of the way through something they have never touched —
    and would hand them XP for adding a course."""
    assert shown_mastery(FakeState(p_known=0.35, opps=0)) == UNMEASURED_SHOWN
    assert shown_mastery(None) == UNMEASURED_SHOWN


def test_a_corrupt_belief_is_clamped_rather_than_crashing_a_page():
    assert shown_mastery(FakeState(p_known=1.7)) == 1.0
    assert shown_mastery(FakeState(p_known=-0.2)) == 0.0


@pytest.mark.skip(reason="the graph reads shown_mastery on feat/quiz-v2-learning-system, not in #985")
def test_the_graph_and_the_xp_read_the_same_function():
    """The failure this whole module exists to prevent: a graph reading 100%
    beside an XP total computed from 0.9847. A test that they agree would
    pass on two copies of the formula; pinning the call site does not."""
    import inspect

    from services import graph_service

    source = inspect.getsource(graph_service._attach_skill)
    assert "shown_mastery(" in source
    assert "is_mastered_state(" in source


# ── mastery_xp: the total ───────────────────────────────────────────────────


def test_a_mastered_concept_is_worth_a_thousand():
    states = {"n1": FakeState(p_known=BKT_MASTERED,
                              n_strong_unassisted=BKT_MASTERED_MIN_STRONG)}
    assert mastery_xp([node("n1")], states) == XP_PER_MASTERED_CONCEPT


def test_the_total_is_a_thousand_times_the_sum_of_what_the_graph_shows():
    states = {
        "n1": FakeState(p_known=0.52),
        "n2": FakeState(p_known=0.64),
        "n3": FakeState(p_known=BKT_MASTERED, n_strong_unassisted=BKT_MASTERED_MIN_STRONG),
    }
    nodes = [node("n1"), node("n2"), node("n3")]
    assert mastery_xp(nodes, states) == round(1000 * (0.52 + 0.64 + 1.0))


def test_a_subject_root_is_not_a_concept_and_earns_nothing():
    """A root is the heading "Cell Biology". Counting it would pay a student
    for the SHAPE of their graph rather than for what they know."""
    states = {"root": FakeState(p_known=1.0), "n1": FakeState(p_known=0.5)}
    assert mastery_xp([node("root", root=True), node("n1")], states) == 500


def test_an_empty_graph_is_worth_nothing():
    assert mastery_xp([], {}) == 0
    assert mastery_xp([node("n1")], {}) == 0


def test_one_answer_earns_a_meaningful_amount_without_a_five_point_jump():
    """Spec §9.4's worked example: 52% to 64% is +120 XP. The scale is chosen
    so a single question is worth noticing."""
    assert xp_for_mastery(0.64) - xp_for_mastery(0.52) == 120


def test_the_total_can_fall():
    """The point of the whole change. XP that only ever rises is a record of
    attendance, not of learning."""
    before = mastery_xp([node("n1")], {"n1": FakeState(p_known=0.8)})
    after = mastery_xp([node("n1")], {"n1": FakeState(p_known=0.6)})
    assert after < before


def test_the_total_is_never_negative():
    """It is a sum of non-negative numbers, and the column's CHECK says so."""
    assert mastery_xp([node("n1")], {"n1": FakeState(p_known=0.0)}) == 0


def test_mastery_xp_writes_nothing():
    """Invariant 1: it DERIVES a number from the learner model and never
    feeds one back."""
    import ast
    import pathlib

    for name in ("mastery_xp.py", "shown_mastery.py"):
        source = (pathlib.Path(__file__).resolve().parents[1]
                  / "learning" / name).read_text(encoding="utf-8")
        modules = {
            n.module for n in ast.walk(ast.parse(source))
            if isinstance(n, ast.ImportFrom) and n.module
        }
        assert not any(m.startswith(("db.", "services.")) for m in modules), name


# ── The seam: flag off is today's behaviour ─────────────────────────────────


def test_with_the_flag_off_the_totals_are_the_activity_ledgers(monkeypatch):
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "off")
    totals = xp_source.totals_from_row(
        {"total_xp": 720, "mastery_xp": 44000, "level": 12}, user_id="u1"
    )
    assert totals.total == 720
    assert totals.from_mastery is False


def test_with_the_flag_off_the_level_is_the_stored_one(monkeypatch):
    """`users.level` is the activity ledger's own cache, maintained by
    award_xp. Recomputing it would be a behaviour change for every student
    while the flag is off."""
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "off")
    assert xp_source.totals_from_row({"total_xp": 720, "level": 12}, user_id="u1").level == 12


def test_with_the_flag_on_the_totals_are_the_mastery_ledgers(monkeypatch):
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "on")
    totals = xp_source.totals_from_row(
        {"total_xp": 720, "mastery_xp": 44000, "level": 12}, user_id="u1"
    )
    assert totals.total == 44000
    assert totals.from_mastery is True


def test_the_level_curve_is_walked_on_a_tenth_of_the_mastery_total(monkeypatch):
    """Spec §9.4: mastery XP is ~10x the activity scale, so the same student
    is the same level either way rather than leaping 40 levels overnight."""
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "on")
    on = xp_source.totals_from_row({"mastery_xp": 7200}, user_id="u1")
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "off")
    off = xp_source.totals_from_row({"total_xp": 720, "level": on.level}, user_id="u1")
    assert on.level == off.level


def test_the_daily_goal_is_scaled_with_the_total(monkeypatch):
    """A goal of 50 against a 44,000 total would be met before breakfast."""
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "on")
    assert xp_source.daily_goal_xp(50) == 500
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "off")
    assert xp_source.daily_goal_xp(50) == 50


def test_the_stored_goal_is_never_rewritten(monkeypatch):
    """Turning the flag off restores the student's own number rather than
    leaving a goal ten times too large."""
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "on")
    xp_source.daily_goal_xp(50)
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "off")
    assert xp_source.daily_goal_xp(50) == 50


def test_the_flag_is_resolved_globally_not_per_student(monkeypatch):
    """Spec §9.4: turned on for everyone at once, never by percentage,
    because a leaderboard mixing two XP scales means nothing."""
    with patch("services.xp_source.flag_on", return_value=True) as flag:
        xp_source.mastery_xp_on("student-42")
    flag.assert_called_once_with("mastery_xp", None)


def test_the_flag_off_event_reader_delegates_to_the_activity_ledgers(monkeypatch):
    """Byte-identical in the CODE PATH, not just the numbers: the old reader
    with its own paging, and the places that patch it."""
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "off")
    since = datetime.now(timezone.utc)
    with patch("services.gamification_service.events_since", return_value=[{"amount": 7}]) as old:
        assert xp_source.events_since("u1", since) == [{"amount": 7}]
    old.assert_called_once_with("u1", since)


def test_todays_xp_can_be_negative_on_the_mastery_ledger(monkeypatch):
    """A day spent forgetting is a real day. The goal ring shows 0 for it;
    the number itself is honest."""
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "on")
    with patch("services.xp_source.page_all", return_value=[{"amount": -40}, {"amount": 10}]):
        assert xp_source.xp_in_day("u1", datetime.now(timezone.utc)) == -30


# ── The writer ──────────────────────────────────────────────────────────────


def test_an_answers_key_is_the_response_id_so_a_retry_writes_once():
    """Spec §9.4: a client that retries a lost answer POST moves the
    student's XP once."""
    now = datetime(2026, 12, 3, 9, 30, tzinfo=timezone.utc)
    assert mastery_xp_service.idempotency_key(
        "quiz_answer", "u1", "resp-7", now
    ) == "quiz_answer:resp-7"


def test_a_sync_key_is_the_utc_hour_so_me_syncs_once_an_hour():
    early = datetime(2026, 12, 3, 9, 1, tzinfo=timezone.utc)
    late = datetime(2026, 12, 3, 9, 59, tzinfo=timezone.utc)
    next_hour = datetime(2026, 12, 3, 10, 0, tzinfo=timezone.utc)
    key = mastery_xp_service.idempotency_key
    assert key("sync", "u1", None, early) == key("sync", "u1", None, late)
    assert key("sync", "u1", None, early) != key("sync", "u1", None, next_hour)


def test_a_baseline_key_is_the_student_so_the_backfill_is_re_runnable():
    now = datetime.now(timezone.utc)
    assert mastery_xp_service.idempotency_key(
        "baseline", "u1", None, now
    ) == "baseline:u1"


def test_an_answer_sync_without_a_response_id_is_refused():
    """Without it there is no idempotency, and a retried POST would double
    the student's XP."""
    with pytest.raises(ValueError):
        mastery_xp_service.idempotency_key(
            "quiz_answer", "u1", None, datetime.now(timezone.utc)
        )


def test_an_unknown_cause_is_refused():
    with pytest.raises(ValueError, match="unknown mastery XP cause"):
        mastery_xp_service.sync("u1", "whatever")


def test_a_sync_is_a_no_op_while_the_flag_is_off(monkeypatch):
    """So an answer path costs nothing at all before the rollout."""
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "off")
    with patch("services.mastery_xp_service.current_total") as computed:
        change = mastery_xp_service.sync("u1", "sync")
    computed.assert_not_called()
    assert (change.delta, change.written) == (0, False)


def test_a_sync_writes_the_difference_and_refreshes_the_cache(monkeypatch):
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "on")
    with patch("services.mastery_xp_service._already_written", return_value=None), \
         patch("services.mastery_xp_service.current_total", return_value=23410), \
         patch("services.mastery_xp_service.latest_total", return_value=23292), \
         patch("services.mastery_xp_service.table") as handle:
        change = mastery_xp_service.sync_for_answer("u1", "resp-7")

    assert (change.delta, change.total, change.written) == (118, 23410, True)
    inserted = handle.return_value.insert.call_args[0][0]
    assert inserted["amount"] == 118
    assert inserted["total_after"] == 23410
    assert inserted["cause"] == "quiz_answer"
    assert inserted["source_id"] == "resp-7"
    assert inserted["idempotency_key"] == "quiz_answer:resp-7"
    handle.return_value.update.assert_called_once()


def test_no_change_writes_no_row(monkeypatch):
    """The common case: a correct answer on an already mastered concept. A
    zero-amount row would be noise in the activity feed."""
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "on")
    with patch("services.mastery_xp_service._already_written", return_value=None), \
         patch("services.mastery_xp_service.current_total", return_value=23410), \
         patch("services.mastery_xp_service.latest_total", return_value=23410), \
         patch("services.mastery_xp_service.table") as handle:
        change = mastery_xp_service.sync("u1", "sync")
    assert (change.delta, change.written) == (0, False)
    handle.return_value.insert.assert_not_called()


def test_a_replayed_key_returns_the_stored_row_and_writes_nothing(monkeypatch):
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "on")
    stored = {"amount": 118, "total_after": 23410}
    with patch("services.mastery_xp_service._already_written", return_value=stored), \
         patch("services.mastery_xp_service.current_total") as computed, \
         patch("services.mastery_xp_service.table") as handle:
        change = mastery_xp_service.sync_for_answer("u1", "resp-7")
    assert (change.delta, change.total, change.written) == (118, 23410, False)
    computed.assert_not_called()
    handle.return_value.insert.assert_not_called()


def test_a_falling_total_writes_a_negative_row(monkeypatch):
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "on")
    with patch("services.mastery_xp_service._already_written", return_value=None), \
         patch("services.mastery_xp_service.current_total", return_value=23000), \
         patch("services.mastery_xp_service.latest_total", return_value=23410), \
         patch("services.mastery_xp_service.table") as handle:
        change = mastery_xp_service.sync("u1", "sync")
    assert change.delta == -410
    assert handle.return_value.insert.call_args[0][0]["total_after"] == 23000


def test_a_failed_write_never_fails_the_answer(monkeypatch):
    """XP is a display. A student must not lose a graded answer because their
    XP row could not be written — and nothing is lost by missing one, because
    the total is recomputed from the learner model every time."""
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "on")
    with patch("services.mastery_xp_service._already_written", return_value=None), \
         patch("services.mastery_xp_service.current_total", side_effect=RuntimeError("db")):
        change = mastery_xp_service.sync("u1", "sync")
    assert (change.delta, change.written) == (0, False)


def test_a_race_on_one_key_adopts_the_row_the_other_writer_wrote(monkeypatch):
    monkeypatch.setenv("SAPLING_FLAG_MASTERY_XP", "on")
    raced = {"amount": 118, "total_after": 23410}
    with patch("services.mastery_xp_service._already_written",
               side_effect=[None, raced]), \
         patch("services.mastery_xp_service.current_total", return_value=23410), \
         patch("services.mastery_xp_service.latest_total", return_value=23292), \
         patch("services.mastery_xp_service.table") as handle:
        handle.return_value.insert.side_effect = RuntimeError("unique violation")
        change = mastery_xp_service.sync_for_answer("u1", "resp-7")
    assert (change.delta, change.total, change.written) == (118, 23410, False)


def test_the_writer_never_touches_the_learner_model():
    """Invariant 1: apply_graph_update is the single writer of belief, and
    this service writes its own ledger and a cache column."""
    import pathlib
    import re

    source = (pathlib.Path(__file__).resolve().parents[1]
              / "services" / "mastery_xp_service.py").read_text(encoding="utf-8")
    written = set(re.findall(r'table\("([a-z_]+)"\)(?=[^\n]*\.(?:insert|update|delete))',
                             source))
    assert written <= {"mastery_xp_events", "users"}
    for forbidden in ("node_mastery_events", "learner_state", "graph_nodes"):
        assert f'table("{forbidden}").insert' not in source
        assert f'table("{forbidden}").update' not in source


def test_the_ledger_is_append_only_in_code_as_well_as_in_sql():
    """service_role holds SELECT and INSERT on the table; this is the other
    half — nothing here tries to update or delete a row."""
    import pathlib

    source = (pathlib.Path(__file__).resolve().parents[1]
              / "services" / "mastery_xp_service.py").read_text(encoding="utf-8")
    assert 'table("mastery_xp_events").update' not in source
    assert 'table("mastery_xp_events").delete' not in source


# ── The backfill ────────────────────────────────────────────────────────────


def test_the_backfill_is_idempotent_by_construction():
    """Its key is baseline:<user>, so a second run finds the row and writes
    nothing — which is what makes it safe to re-run after an interruption."""
    from scripts import backfill_mastery_xp

    assert backfill_mastery_xp.run.__doc__
    now = datetime.now(timezone.utc)
    assert mastery_xp_service.idempotency_key("baseline", "u1", None, now) == \
        mastery_xp_service.idempotency_key("baseline", "u1", None, now)


def test_the_backfill_skips_a_soft_deleted_account():
    """It keeps its rows until the purge, and a baseline would put a number
    on a card nobody will ever see."""
    import inspect

    from scripts import backfill_mastery_xp

    source = inspect.getsource(backfill_mastery_xp.live_user_ids)
    assert '"deleted_at": "is.null"' in source


# ── what the hero card is told (§9.4's scale) ──────────────────────────────


def _me(total: int, *, from_mastery: bool):
    from services import gamification_service, xp_source
    from services.gamification_service import MeInputs

    inputs = MeInputs(
        user_id="u1",
        total_xp=total,
        level=xp_source.level_for(total, user_id=None) if not from_mastery else 1,
        streak=0,
        longest_streak=0,
        daily_goal_xp=50,
        from_mastery=from_mastery,
        earned_count=0,
        total_count=0,
    )
    return gamification_service, inputs


def test_the_level_progress_is_in_the_same_currency_as_the_total(monkeypatch):
    """The level curve walks mastery XP divided by ten, but what comes out
    is printed beside the total under the same word. Curve units there
    would read "24,500 XP total — 450 / 800 XP to Level 7": two different
    currencies, both called XP, three inches apart."""
    service, inputs = _me(24_500, from_mastery=True)
    monkeypatch.setattr(service.xp_source, "xp_in_day", lambda *a, **k: 0)
    monkeypatch.setattr(service.xp_source, "daily_goal_xp", lambda g, **k: g * 10)
    payload = service.me_payload(inputs)
    assert payload["total_xp"] == 24_500
    assert payload["xp_for_level"] % 10 == 0
    assert payload["xp_into_level"] <= payload["total_xp"]


def test_the_bar_is_unchanged_by_the_scaling(monkeypatch):
    """`level_pct` is a ratio, so scaling both halves cannot move it — the
    ring on the card means exactly what it did before."""
    service, inputs = _me(24_500, from_mastery=True)
    monkeypatch.setattr(service.xp_source, "xp_in_day", lambda *a, **k: 0)
    monkeypatch.setattr(service.xp_source, "daily_goal_xp", lambda g, **k: g * 10)
    payload = service.me_payload(inputs)
    assert 0 <= payload["level_pct"] <= 100


def test_the_old_ledger_is_byte_for_byte_what_it_was(monkeypatch):
    """Flag off is today's behaviour exactly (§9.4). The divisor is one
    there, so the scaling is a multiply by one."""
    from services.growth import xp_into_level

    service, inputs = _me(430, from_mastery=False)
    monkeypatch.setattr(service.xp_source, "xp_in_day", lambda *a, **k: 0)
    monkeypatch.setattr(service.xp_source, "daily_goal_xp", lambda g, **k: g)
    payload = service.me_payload(inputs)
    into, for_level = xp_into_level(430)
    assert (payload["xp_into_level"], payload["xp_for_level"]) == (into, for_level)
