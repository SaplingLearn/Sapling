"""G8 (Workstream G, epic #537): the submit response carries the XP line.

Before this, `POST /api/quiz/submit` paid XP and bumped the streak and told
the client neither. The results screen's only way to render
"+30 XP · 4-day streak" was to read `GET /api/gamification/me` before the
session and again after the submit and subtract
(`frontend/src/lib/quiz/useGamificationDelta.ts`) — two extra requests whose
race or failure showed a blank where the student's reward should be.

Submit now returns a `gamification` block: what the award paid (`xp_awarded`,
`leveled_up`, `duplicate`) plus the same hero-card snapshot
`/api/gamification/me` serves, taken after the award. The tests below pin the
three things that make that block worth trusting:

  * it is there, with the numbers the award and the snapshot actually produced;
  * the card half is byte-for-byte what `/api/gamification/me` would return a
    moment later (the point of both callers sharing
    `services/gamification_service.py`);
  * neither half invents a number when it fails, and neither fails the submit.
    A failed award nulls all three award fields together; a failed snapshot
    read ships the award half ALONE, since it cost no query and the client's
    `/me` fallback would be aimed at the same degraded database.
"""
from unittest.mock import MagicMock, patch

import pytest

from services import events_service
from services.xp_service import XpAward
from tests.support.quiz_gamification import (
    GamificationWorld,
    LONGEST_STREAK,
    POST_AWARD_LEVEL,
    POST_AWARD_STREAK,
    POST_AWARD_XP,
    PRE_AWARD_LEVEL,
    PRE_AWARD_STREAK,
    PRE_AWARD_XP,
    QUIZ_XP,
    REAL_AWARD,
    _submit,
    client,
)

# #117: a sync PostgREST call reached on the event loop raises here.
pytestmark = pytest.mark.usefixtures("no_sync_db_on_loop")


class _FakeTable:
    """Collects the rows events_service would have written."""

    def __init__(self, name: str, rows: list):
        self.name, self.rows = name, rows

    def insert(self, rows):
        self.rows.append((self.name, rows))
        return rows if isinstance(rows, list) else [rows]


@pytest.fixture
def sink(monkeypatch):
    """Same plumbing as tests/test_event_capture_seams.py — the events worker
    thread never runs here, so the queue is drained with `flush_now()`."""
    rows: list = []
    monkeypatch.setattr(events_service, "table", lambda n: _FakeTable(n, rows))
    return rows


# ── The gamification world: the rows a submit MOVES ─────────────────────────
#
# A submit changes two of the numbers the hero card reports — `award_xp_safe`
# pays the XP, and the streak bump lives inside `apply_graph_update` — and the
# snapshot has to be read after both. A fixed `users` row cannot tell "read
# last" from "read first": every assertion below would pass with the block
# built at the top of the handler, which is precisely the regression G8's
# tests exist to catch. So the stubs are stateful and START pre-award; the
# post-award numbers are only reachable once the collaborators have fired.


class TestTheBlockIsThere:
    def test_submit_returns_the_xp_and_the_hero_card_inline(self):
        r = _submit()

        assert r.status_code == 200, r.text
        block = r.json()["gamification"]
        assert block["xp_awarded"] == QUIZ_XP
        # E8: both already on the XpAward, and neither reconstructable
        # client-side — three separate paths all report xp_awarded: 0.
        assert block["leveled_up"] is True
        assert block["duplicate"] is False
        # Everything the results screen reads off /me today.
        assert block["total_xp"] == POST_AWARD_XP
        assert block["streak"] == POST_AWARD_STREAK
        # …and the rest of the card, so a later pass never needs a second call.
        assert block["level"] == POST_AWARD_LEVEL
        assert block["longest_streak"] == LONGEST_STREAK
        assert block["today_xp"] == QUIZ_XP
        assert block["earned_count"] == 1
        assert block["total_count"] == 3

    def test_the_existing_response_fields_are_untouched(self):
        """G8 is additive. A client that has not migrated must not notice."""
        body = _submit().json()
        assert body["score"] == 1
        assert body["total"] == 1
        assert body["mastery_before"] == 0.5
        assert body["mastery_after"] is not None
        assert len(body["results"]) == 1

    def test_xp_awarded_is_what_the_ledger_actually_paid(self):
        """Not a constant, and not the rule's advertised amount either — the
        value `award_xp` reports having written. Driven through the real
        xp_service so a rewiring that returns, say, the rule row instead of
        the award is caught here rather than in production."""
        rule_amount = 25
        ledger: list[dict] = []
        world = GamificationWorld()

        def xp_tables(name):
            mock = MagicMock()
            if name == "xp_rules":
                mock.select.return_value = [
                    {"key": "quiz_completed", "amount": rule_amount, "enabled": True}
                ]
            elif name == "xp_events":
                # The ledger write is what moves the hero card, so it moves the
                # world too — otherwise the snapshot reads a state the award
                # never reached and the ordering proof evaporates.
                def _insert(payload):
                    ledger.append(payload)
                    world.pay(payload["amount"])
                mock.insert.side_effect = _insert
                mock.select_with_count.return_value = (
                    [{"amount": PRE_AWARD_XP}, {"amount": rule_amount}], 2
                )
            elif name == "users":
                mock.select.return_value = [
                    {"total_xp": PRE_AWARD_XP, "level": PRE_AWARD_LEVEL}
                ]
                mock.update.return_value = []
            else:
                mock.select.return_value = []
                mock.select_with_count.return_value = ([], 0)
            return mock

        with patch("services.xp_service.table", side_effect=xp_tables):
            r = _submit(award=REAL_AWARD, world=world)

        assert r.status_code == 200, r.text
        assert [e["amount"] for e in ledger] == [rule_amount]
        block = r.json()["gamification"]
        assert block["xp_awarded"] == rule_amount
        # The snapshot saw the ledger write, not the state before it.
        assert block["total_xp"] == PRE_AWARD_XP + rule_amount


class TestTheSnapshotIsTakenLast:
    def test_the_card_reflects_the_award_and_the_streak_bump_this_submit_made(self):
        """The ordering guarantee — the property the whole block is for.

        `apply_graph_update` bumps the streak and `award_xp_safe` pays the XP;
        the snapshot must be read after BOTH, or the student is shown the
        numbers they walked in with. Move either call below
        `_gamification_block` in `routes/quiz.py` and this goes red.
        """
        world = GamificationWorld()
        assert (world.total_xp, world.streak) == (PRE_AWARD_XP, PRE_AWARD_STREAK), (
            "the stub must start PRE-award or this test proves nothing"
        )

        block = _submit(world=world).json()["gamification"]

        assert block["total_xp"] == POST_AWARD_XP, (
            "the snapshot was taken before award_xp_safe paid"
        )
        assert block["streak"] == POST_AWARD_STREAK, (
            "the snapshot was taken before apply_graph_update bumped the streak"
        )


class TestItAgreesWithTheEndpoint:
    def test_the_block_is_what_gamification_me_returns_right_after(self):
        """The reason both callers go through
        `services/gamification_service.py`: a second hand-rolled payload drifts
        the moment either side gains a field. Compared key-by-key against the
        live endpoint rather than against a fixture, so a field added to one
        and not the other fails here."""
        world = GamificationWorld()
        block = _submit(world=world).json()["gamification"]

        # After the submit, off the same rows the submit left behind — the
        # second read a client does today, and it must find the same card.
        with patch("services.gamification_service.table", side_effect=world.tables):
            me = client.get("/api/gamification/me?user_id=user_andres").json()

        award_only = {"xp_awarded", "leveled_up", "duplicate"}
        assert set(block) == set(me) | award_only
        assert {k: v for k, v in block.items() if k not in award_only} == me


class TestNeitherFailureInventsANumber:
    def test_a_failed_xp_award_reports_null_not_a_plausible_number(self):
        """`award_xp_safe` returns None when the ledger write raised. Reporting
        the rule's amount anyway would show the student XP they were never
        paid; the client's rule (R-9) is to omit the line, and `null` is what
        tells it to."""
        r = _submit(award=None)

        assert r.status_code == 200, r.text
        block = r.json()["gamification"]
        assert block["xp_awarded"] is None
        # The rest of the card is still true and still worth sending — and
        # `total_xp` is the PRE-award number, because the write never landed.
        assert block["total_xp"] == PRE_AWARD_XP
        assert block["streak"] == POST_AWARD_STREAK

    def test_a_duplicate_award_reports_the_zero_it_paid(self):
        """The idempotent replay path pays nothing. Zero is the honest
        answer — distinct from `null`, which means "we don't know"."""
        award = XpAward(awarded=0, total_xp=PRE_AWARD_XP, level=PRE_AWARD_LEVEL,
                        leveled_up=False, duplicate=True)
        block = _submit(award=award).json()["gamification"]
        assert block["xp_awarded"] == 0
        # The field that tells a replay apart from a misconfigured rule.
        assert block["duplicate"] is True

    def test_a_failed_snapshot_read_still_reports_the_xp_it_paid(self):
        """Display data must never fail the action that earned it — the same
        rule `award_xp_safe` follows for the write.

        But the block does not go all the way to `null`: `xp_awarded` is the
        one number already in memory, and it needed no DB read to produce. The
        client's `/me` fallback would be hitting the same degraded database,
        and R-9a tells a migrated client to have dropped those reads — so
        discarding a value we hold, on the exact request where the fallback is
        least likely to work, is the wrong trade.

        The failure is injected at the DATABASE (review E6), not by stubbing
        `me_snapshot`. Patching the seam under test would keep passing through
        a refactor that narrowed the `try` to `read_me_inputs` alone, and the
        `xp_events` scan in `me_payload` — the slowest read, and the likeliest
        to be the one that fails — would then escape and 500 a submit that had
        already paid XP and moved mastery.
        """
        world = GamificationWorld()
        world.fail_on = "xp_events"

        r = _submit(world=world)

        assert r.status_code == 200, r.text
        body = r.json()
        assert body["gamification"] == {
            "xp_awarded": QUIZ_XP, "leveled_up": True, "duplicate": False,
        }, (
            "a failed snapshot must still carry what the submit paid, and "
            "must not carry a half-built card"
        )
        assert body["score"] == 1, "the submit itself must still be scored"

    def test_a_failed_snapshot_read_with_no_award_reports_null(self):
        """Both halves failed, so there is nothing honest to report but
        `null` — the client omits the line rather than inventing one."""
        world = GamificationWorld()
        world.fail_on = "xp_events"

        r = _submit(award=None, world=world)

        assert r.status_code == 200, r.text
        assert r.json()["gamification"] == {
            "xp_awarded": None, "leveled_up": None, "duplicate": None,
        }, "all three award fields are unknown together, or none are"

    def test_a_failed_snapshot_read_is_counted_not_just_logged(self, sink):
        """review E4. `_update_context` twelve lines up pairs its
        `logger.exception` with a `quiz.context_write_failed` event for a
        concrete reason: #529's swallowed failure lived 51 days undetected in
        this same function because a log line is not a number anyone watches.
        A swallowed failure with no event is the same bug with a new name.
        """
        world = GamificationWorld()
        world.fail_on = "xp_events"

        _submit(world=world)

        events_service.flush_now()
        rows = [r for name, batch in sink for r in batch if name == "events"]
        failed = [e for e in rows if e["event_type"] == "quiz.gamification_snapshot_failed"]
        assert len(failed) == 1, (
            f"no analytics event for the swallowed snapshot failure; got "
            f"{sorted({e['event_type'] for e in rows})}"
        )
        assert failed[0]["category"] == "error"
        assert failed[0]["user_id"] == "user_andres"
        assert failed[0]["payload"]["quiz_id"] == "quiz1"
        assert failed[0]["event_type"] in events_service.EVENT_TAXONOMY
