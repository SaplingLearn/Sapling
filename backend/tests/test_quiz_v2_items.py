"""Answering one question (step 18; spec §5, §7, §8, §9.2).

The order inside `answer` is what these tests are mostly about. Grade, save,
write evidence, then XP, then the misconception feed, then reveal — and
every step after a failure must not happen, because a student whose answer
was not counted has not demonstrated anything and must not be charged or
credited for it.

The key reveal being LAST is the one to keep: a request that dies between
grading and saving has shown the student nothing (invariant 6).
"""
from __future__ import annotations

import pytest

from quiz_v2_fixtures import ITEMS
from services.quiz_v2 import items, store
from services.quiz_v2.errors import QuizV2Error, QuizV2ErrorCode
from services.quiz_v2.grading.result import UNGRADED


class FakeStore:
    """Enough of `store` to drive the item service, recording every write."""

    def __init__(self, *, type_key="mc", status=store.IN_PROGRESS):
        self.type_key = type_key
        self.status = status
        self.responses: list[dict] = []
        self.events: list[dict] = []
        self.xp: list[tuple[str, int]] = []
        self.returning: list[tuple[str, int]] = []
        self.key_reads = 0
        self.item = {
            "id": "qi_1",
            "session_id": "qs_1",
            "type": type_key,
            "payload": ITEMS[type_key]["payload"],
            "concept_node_id": "n1",
            "secondary_concept_ids": [],
            "question_hash": "h1",
            "is_returning": False,
            "generation_meta": {"gate": "verified"},
            "session": {"id": "qs_1", "status": status},
        }

    # the bits items.py uses
    MAIN = store.MAIN
    ABANDONED = store.ABANDONED
    COMPLETED = store.COMPLETED
    FAILED = store.FAILED

    def get_item(self, item_id, *, user_id):
        return self.item if item_id == "qi_1" else None

    #: The highest position any stored row of the session holds.
    stored_last = 0

    def last_position(self, session_id):
        return self.stored_last

    def item_key(self, item_id):
        self.key_reads += 1
        return ITEMS[self.type_key]["key"]

    def item_hints(self, item_id):
        return ["What pairs up first?", "Look again at the figure.",
                "If they are apart, can they still swap?"]

    def responses_for(self, item_ids):
        return {"qi_1": list(self.responses)}

    def new_response_id(self):
        return f"qr_{len(self.responses)}"

    def save_response(self, *, response_id, item_id, round_name, attempt,
                      outcome, credit, feedback, **kw):
        if any(r["round"] == round_name and r["attempt"] == attempt
               for r in self.responses):
            return None
        row = {"id": response_id, "item_id": item_id, "round": round_name,
               "attempt": attempt, "outcome": outcome, "credit": credit,
               "feedback": feedback, **kw}
        self.responses.append(row)
        return row

    def set_response_xp(self, response_id, delta):
        self.xp.append((response_id, delta))

    def log_item_event(self, *, session_id, event_type, item_id=None, meta=None):
        self.events.append({"type": event_type, "item_id": item_id,
                            "meta": meta or {}})

    def mark_returning(self, item_id, *, position):
        self.returning.append((item_id, position))
        self.item["is_returning"] = True


@pytest.fixture
def fake(monkeypatch):
    fake = FakeStore()
    monkeypatch.setattr(items, "store", fake)
    return fake


def commit(_mapped):
    return [{"concept_id": "n1", "name": "Meiosis", "before": 0.52, "after": 0.64}]


def refuse(_mapped):
    raise AssertionError("evidence must not be written here")


def sync_xp(_user_id, _response_id):
    return 118, 23410


def body(correct=True, **kw):
    answer = {"selected": [0]} if correct else {"selected": [1]}
    base = {"round": store.MAIN, "attempt": 1, "answer": answer,
            "wager": "certain", "hints_used": 0, "time_ms": 4000}
    base.update(kw)
    return base


def answer(fake, **kw):
    options = {"user_id": "u1", "body": body(), "commit_evidence": commit,
               "sync_xp": sync_xp}
    options.update(kw)
    return items.answer("qi_1", **options)


# ── the happy path ──────────────────────────────────────────────────────────


def test_a_correct_answer_is_graded_stored_and_revealed(fake):
    out = answer(fake)
    assert out["outcome"] == "correct"
    assert out["key"] == ITEMS["mc"]["key"]
    assert len(fake.responses) == 1


def test_the_mastery_change_comes_back_with_the_answer(fake):
    out = answer(fake)
    assert out["mastery"]["moved"] is True
    assert out["mastery"]["concepts"][0]["after"] == 0.64


def test_xp_follows_the_evidence(fake):
    out = answer(fake)
    assert out["xp"] == {"delta": 118, "total": 23410, "enabled": True}
    assert fake.xp == [("qr_0", 118)]


def test_the_feedback_never_carries_the_client_request_id_back(fake):
    """It is an idempotency token, not something the student's screen needs,
    and echoing internals is how they end up depended on."""
    out = answer(fake, body=body(client_request_id="abc"))
    assert "client_request_id" not in out["feedback"]


# ── the order: nothing after a failure ──────────────────────────────────────


def test_an_excluded_answer_moves_nothing_and_says_why(fake):
    """"This didn't count, and here's why" is the difference between a rule
    and a bug."""
    fake.item["generation_meta"] = {"gate": "practice"}
    out = answer(fake, commit_evidence=refuse)
    assert out["mastery"]["moved"] is False
    assert out["mastery"]["unmoved_reason"]


def test_an_answer_that_moved_nothing_earns_no_xp(fake):
    """A student whose answer was not counted has not demonstrated
    anything."""
    fake.item["generation_meta"] = {"gate": "practice"}
    out = answer(fake, commit_evidence=refuse)
    assert out["xp"]["delta"] == 0
    assert fake.xp == []


def test_an_answer_that_moved_nothing_keeps_the_xp_the_header_shows(fake):
    """With XP on, "nothing moved" is +0 on the same total. It used to be
    `enabled: False`, the flag-off answer, and the header's star vanished
    after any practice question."""
    fake.item["generation_meta"] = {"gate": "practice"}
    out = answer(fake, commit_evidence=refuse,
                 xp_now=lambda _user: {"total": 23410, "delta": 0, "enabled": True})
    assert out["xp"] == {"delta": 0, "total": 23410, "enabled": True}
    assert fake.xp == []


def test_an_answer_that_moved_nothing_shows_no_xp_while_xp_is_off(fake):
    fake.item["generation_meta"] = {"gate": "practice"}
    out = answer(fake, commit_evidence=refuse,
                 xp_now=lambda _user: {"total": 0, "delta": 0, "enabled": False})
    assert out["xp"] == {"delta": 0, "total": 0, "enabled": False}


def test_a_counted_answer_shows_no_xp_while_xp_is_off(fake):
    """The sync answers None when the flag is off. A (0, 0) passed through
    as numbers read "0 XP" in the header of a student with no mastery XP."""
    out = answer(fake, sync_xp=lambda _user, _response: None)
    assert out["mastery"]["moved"] is True
    assert out["xp"] == {"delta": 0, "total": 0, "enabled": False}
    assert fake.xp == []


def test_an_answer_that_moved_nothing_closes_no_misconception(fake):
    fake.item["generation_meta"] = {"gate": "practice"}
    fed = []
    answer(fake, commit_evidence=refuse, feed_misconceptions=fed.append)
    assert fed == []


def test_a_counted_answer_feeds_the_misconception_rules(fake):
    fed = []
    answer(fake, feed_misconceptions=fed.append)
    assert fed and fed[0]["resolve"]


def test_a_failing_misconception_feed_does_not_fail_the_answer(fake):
    """A misconception row is a diagnosis; failing a student's answer because
    one could not be filed would be the tail wagging the dog."""
    def explode(_plan):
        raise RuntimeError("the store is down")

    out = answer(fake, feed_misconceptions=explode)
    assert out["outcome"] == "correct"


# ── idempotency (§7) ────────────────────────────────────────────────────────


def test_the_same_submission_twice_returns_the_stored_result(fake):
    """A flaky network must not cost a student their answer."""
    first = answer(fake, body=body(client_request_id="abc"))
    second = answer(fake, body=body(client_request_id="abc"))
    assert second["outcome"] == first["outcome"]
    assert len(fake.responses) == 1


def test_a_different_submission_to_an_answered_item_is_refused(fake):
    answer(fake, body=body(client_request_id="abc"))
    with pytest.raises(QuizV2Error) as caught:
        answer(fake, body=body(client_request_id="xyz"))
    assert caught.value.code is QuizV2ErrorCode.ALREADY_ANSWERED


def test_a_second_grading_is_never_run_for_one_attempt(fake):
    answer(fake, body=body(client_request_id="abc"))
    answer(fake, body=body(client_request_id="abc"))
    assert len(fake.responses) == 1
    assert len(fake.xp) == 1


# ── Try again (§9.2) ────────────────────────────────────────────────────────


def test_try_again_is_offered_after_a_wrong_main_round_answer(fake):
    out = answer(fake, body=body(correct=False))
    assert out["can_try_again"] is True


def test_try_again_is_not_offered_after_a_correct_one(fake):
    assert answer(fake)["can_try_again"] is False


def _partly_right(monkeypatch):
    """Make the grader say "half right", whatever was sent."""
    from services.quiz_v2.grading.result import Grade, PartMark

    monkeypatch.setattr(items.grading, "grade", lambda *_a, **_k: Grade(
        credit=0.5, outcome="partial", feedback="One of the two is right.",
        parts=[PartMark(label="Part 1", correct=True, credit=1.0, expected="crossing over"),
               PartMark(label="Part 2", correct=False, credit=0.0, expected="prophase I")],
        misconception="mixes up mitosis and meiosis",
    ))


def test_try_again_is_offered_after_a_partly_right_answer(fake, monkeypatch):
    """Handoff §6.2: "Almost there · Attempt 1 of 2"."""
    _partly_right(monkeypatch)
    out = answer(fake)
    assert out["outcome"] == "partial"
    assert out["can_try_again"] is True


def test_a_second_attempt_after_a_partly_right_answer_is_allowed(fake, monkeypatch):
    _partly_right(monkeypatch)
    answer(fake)
    monkeypatch.undo()
    monkeypatch.setattr(items, "store", fake)
    assert answer(fake, body=body(attempt=2))["outcome"] == "correct"


# ── nothing that gives the answer away before the last attempt (invariant 6) ─


def test_a_wrong_first_attempt_is_answered_with_the_verdict_only(fake):
    """The student has one attempt left. The key in the response body is the
    key on the screen for anyone who opens the network tab."""
    out = answer(fake, body=body(correct=False))
    assert out["outcome"] == "wrong"
    assert out["key"] == {}
    assert out["feedback"]["explanation"] == ""
    assert out["feedback"]["parts"] == []
    assert out["feedback"]["verdict"] == "wrong"


def test_a_partly_right_first_attempt_does_not_say_which_parts(fake, monkeypatch):
    """Which halves were right IS the answer to a two-part question. This is
    what makes trying again after a partial answer safe to allow."""
    _partly_right(monkeypatch)
    out = answer(fake)
    assert out["feedback"]["parts"] == []
    assert out["feedback"]["misconception"] is None
    assert out["feedback"]["explanation"] == ""
    assert out["key"] == {}


def test_the_stored_row_keeps_the_whole_feedback(fake, monkeypatch):
    """Held back from the response, not from the record: the summary reads
    it once the question is over."""
    _partly_right(monkeypatch)
    answer(fake)
    assert len(fake.responses[0]["feedback"]["parts"]) == 2


def test_the_final_attempt_shows_everything(fake):
    answer(fake, body=body(correct=False))
    out = answer(fake, body=body(correct=False, attempt=2))
    assert out["can_try_again"] is False
    assert out["key"] == ITEMS["mc"]["key"]


def test_a_retried_request_is_not_a_way_around_it(fake):
    """The same submission sent twice gets the same held-back answer."""
    answer(fake, body=body(correct=False, client_request_id="abc"))
    out = answer(fake, body=body(correct=False, client_request_id="abc"))
    assert out["key"] == {}
    assert out["can_try_again"] is True


def test_a_replayed_first_attempt_shows_everything_once_the_second_exists(fake):
    answer(fake, body=body(correct=False, client_request_id="abc"))
    answer(fake, body=body(correct=False, attempt=2))
    out = answer(fake, body=body(correct=False, client_request_id="abc"))
    assert out["key"] == ITEMS["mc"]["key"]


def test_the_retry_round_shows_its_one_answer_in_full(fake):
    out = answer(fake, body=body(correct=False, round="retry", wager=None))
    assert out["key"] == ITEMS["mc"]["key"]


def test_a_second_attempt_after_a_wrong_answer_is_allowed(fake):
    answer(fake, body=body(correct=False))
    out = answer(fake, body=body(attempt=2))
    assert out["outcome"] == "correct"


def test_a_second_attempt_after_a_correct_answer_is_refused(fake):
    answer(fake)
    with pytest.raises(QuizV2Error) as caught:
        answer(fake, body=body(attempt=2))
    assert caught.value.code is QuizV2ErrorCode.ATTEMPT_NOT_ALLOWED


def test_a_third_attempt_is_refused(fake):
    answer(fake, body=body(correct=False))
    answer(fake, body=body(correct=False, attempt=2))
    with pytest.raises(QuizV2Error) as caught:
        answer(fake, body=body(attempt=3))
    assert caught.value.code is QuizV2ErrorCode.ATTEMPT_NOT_ALLOWED


def test_try_again_is_not_offered_in_the_retry_round(fake):
    out = answer(fake, body=body(correct=False, round="retry", wager=None))
    assert out["can_try_again"] is False


# ── the wager (§9.2) ────────────────────────────────────────────────────────


def test_the_main_round_requires_a_stated_confidence(fake):
    with pytest.raises(QuizV2Error) as caught:
        answer(fake, body=body(wager=None))
    assert caught.value.code is QuizV2ErrorCode.WAGER_REQUIRED


def test_the_retry_round_does_not(fake):
    """The wager is a calibration signal about a first encounter; asking for
    one on a question they have already seen measures their memory."""
    out = answer(fake, body=body(round="retry", wager=None))
    assert out["outcome"] == "correct"


# ── a closed session ────────────────────────────────────────────────────────


@pytest.mark.parametrize("status", [store.ABANDONED, store.COMPLETED, store.FAILED])
def test_a_closed_session_takes_no_more_answers(monkeypatch, status):
    fake = FakeStore(status=status)
    monkeypatch.setattr(items, "store", fake)
    with pytest.raises(QuizV2Error) as caught:
        answer(fake)
    assert caught.value.code is QuizV2ErrorCode.SESSION_CLOSED


def test_an_item_that_is_not_yours_is_not_found(fake):
    with pytest.raises(QuizV2Error) as caught:
        items.answer("qi_other", user_id="u1", body=body(),
                     commit_evidence=commit)
    assert caught.value.code is QuizV2ErrorCode.ITEM_NOT_FOUND


# ── hints (§9.2, invariant 27) ──────────────────────────────────────────────


def test_a_hint_comes_back_with_its_rung_and_is_recorded(fake):
    out = items.hint("qi_1", user_id="u1", rung=1)
    assert out["rung"] == 1
    assert out["text"]
    assert fake.events[0]["type"] == items.EVENT_HINT


@pytest.mark.parametrize("field", ["model_answer", "fix_model", "reveal_text"])
def test_a_written_types_answer_is_part_of_what_a_hint_must_not_state(field):
    """The check read four field names no quiz key carries, so a hint on an
    `explain` or `flaw` question was compared with the explanation alone."""
    text = items._answer_text({}, {field: "Non-sister chromatids exchange segments."})
    assert "Non-sister chromatids exchange segments." in text


@pytest.mark.parametrize("key,expected", [
    ({"value": 4200}, "4200"),
    ({"value": 0.42}, "0.42"),
    ({"canonical_answer": "12.5"}, "12.5"),
    ({"value": True}, None),          # `tf`: a boolean is not a number
    ({"model_answer": "words"}, None),
])
def test_a_calculations_number_is_checked_as_a_number(key, expected):
    assert items._numeric_answer(key) == expected


def test_a_hint_that_states_a_calculations_answer_is_withheld(monkeypatch):
    from tests.quiz_v2_fixtures import ITEMS

    fake = FakeStore(type_key="calc")
    monkeypatch.setattr(items, "store", fake)
    value = ITEMS["calc"]["key"]["value"]
    fake.item_hints = lambda item_id: [
        f"The answer comes out to {value:g}.", "Check the units.", "Divide first."]

    assert items.hint("qi_1", user_id="u1", rung=1)["withheld"] is True
    assert items.hint("qi_1", user_id="u1", rung=2)["withheld"] is False


def test_skip_unlocks_only_at_the_third_hint(fake):
    assert items.hint("qi_1", user_id="u1", rung=2)["skip_unlocked"] is False
    assert items.hint("qi_1", user_id="u1", rung=3)["skip_unlocked"] is True


def test_the_quiz_never_serves_a_rung_that_shows_a_solution(fake):
    """H4+ is the loop's worked example. A quiz hint that showed one would
    hand over the answer the student is being measured on."""
    with pytest.raises(QuizV2Error) as caught:
        items.hint("qi_1", user_id="u1", rung=4)
    # A refusal of the action, never the end of the question: the client
    # leaves the session on ITEM_NOT_FOUND.
    assert caught.value.code is QuizV2ErrorCode.HINT_NOT_AVAILABLE
    assert caught.value.status_code == 409


def test_a_hint_event_records_counts_and_enums_only(fake):
    items.hint("qi_1", user_id="u1", rung=1)
    meta = fake.events[0]["meta"]
    assert set(meta) == {"rung", "source", "withheld"}
    assert isinstance(meta["rung"], int)


# ── skip (§9.2) ─────────────────────────────────────────────────────────────


def test_skip_is_locked_until_all_three_hints_are_spent(fake):
    """A skip available from the start is a skip button; a skip after three
    hints is a way out."""
    with pytest.raises(QuizV2Error) as caught:
        items.skip("qi_1", user_id="u1", hints_taken=2, last_position=5)
    assert caught.value.code is QuizV2ErrorCode.SKIP_LOCKED


def test_skip_anytime_removes_the_lock(fake):
    """Settings → Quiz → "Skip anytime" (handoff §6.5)."""
    out = items.skip("qi_1", user_id="u1", hints_taken=0, last_position=5, anytime=True)
    assert out["returning"] is True


def test_skip_anytime_still_lets_a_question_come_back_only_once(fake):
    items.skip("qi_1", user_id="u1", hints_taken=0, last_position=5, anytime=True)
    with pytest.raises(QuizV2Error) as caught:
        items.skip("qi_1", user_id="u1", hints_taken=0, last_position=6, anytime=True)
    assert caught.value.code is QuizV2ErrorCode.SKIP_LOCKED


def test_a_skipped_item_moves_to_the_end(fake):
    out = items.skip("qi_1", user_id="u1", hints_taken=3, last_position=5)
    assert out["position"] == 6
    assert fake.returning == [("qi_1", 6)]


def test_a_skipped_item_lands_past_the_questions_still_being_written(fake):
    """The client knows three questions; the plan has twelve slots, each
    filled at its own position. "One past what I can see" would be a slot
    that is about to be taken."""
    fake.item["session"]["plan"] = {"slots": [{"position": n} for n in range(12)]}
    out = items.skip("qi_1", user_id="u1", hints_taken=3, last_position=2)
    assert out["position"] == 12


def test_a_skipped_item_lands_past_every_stored_row(fake):
    """Spares share the numbering, and sit after the plan."""
    fake.stored_last = 14
    out = items.skip("qi_1", user_id="u1", hints_taken=3, last_position=5)
    assert out["position"] == 15


def test_an_item_can_only_come_back_once(fake):
    items.skip("qi_1", user_id="u1", hints_taken=3, last_position=5)
    with pytest.raises(QuizV2Error):
        items.skip("qi_1", user_id="u1", hints_taken=3, last_position=6)


# ── self-assessment (§5.4) ──────────────────────────────────────────────────


def test_a_self_assessment_is_never_evidence(fake):
    """Invariant 2: only a graded answer is."""
    fake.responses.append({"id": "qr_x", "round": store.MAIN, "attempt": 1,
                           "outcome": UNGRADED, "hints_used": 0,
                           "feedback": {}})
    out = items.self_assess("qi_1", user_id="u1", got_it=True)
    assert out["mastery"]["moved"] is False
    assert out["mastery"]["unmoved_reason"] == "self_assessed"
    assert out["xp"]["delta"] == 0


def test_a_self_assessment_is_stored_under_its_own_grader(fake):
    """So nothing downstream can mistake it for a measurement."""
    fake.responses.append({"id": "qr_x", "round": store.MAIN, "attempt": 1,
                           "outcome": UNGRADED, "hints_used": 0,
                           "feedback": {}})
    items.self_assess("qi_1", user_id="u1", got_it=True)
    assert fake.responses[-1]["grader"] == items.GRADER_SELF


def test_there_is_nothing_to_self_assess_on_a_graded_answer(fake):
    answer(fake)
    with pytest.raises(QuizV2Error):
        items.self_assess("qi_1", user_id="u1", got_it=True)


# ── report (§7) ─────────────────────────────────────────────────────────────


def test_a_reported_item_stops_counting(fake):
    out = items.report("qi_1", user_id="u1", reason="wrong_key")
    assert out["excluded_from_mastery"] is True
    assert fake.events[0]["type"] == items.EVENT_REPORT


def test_a_reason_outside_the_enum_is_a_client_bug(fake):
    with pytest.raises(QuizV2Error) as caught:
        items.report("qi_1", user_id="u1", reason="because")
    assert caught.value.code is QuizV2ErrorCode.ANSWER_SHAPE_INVALID


def test_a_reports_note_is_not_stored_in_the_plaintext_event(fake):
    """Invariant 14: `meta` holds counts and enums. A student's words about
    a bad question belong in the encrypted feedback surface."""
    items.report("qi_1", user_id="u1", reason="unclear",
                 note="this question makes no sense to me")
    meta = fake.events[0]["meta"]
    assert meta == {"reason": "unclear", "had_note": True}
    assert "sense" not in str(meta)


# ── the answer path does not re-read what it was given ──────────────────────


def test_an_item_handed_in_is_not_read_again(fake, monkeypatch):
    """The answer path needs the item twice — once in `wire` to learn the
    course, once here. Reading it twice is two PostgREST round trips and two
    AES opens on the hottest request in the product."""
    reads = []
    original = fake.get_item
    monkeypatch.setattr(fake, "get_item",
                        lambda *a, **k: (reads.append(1), original(*a, **k))[1])
    answer(fake, item=fake.item)
    assert reads == []


def test_an_item_not_handed_in_is_read_once(fake, monkeypatch):
    reads = []
    original = fake.get_item
    monkeypatch.setattr(fake, "get_item",
                        lambda *a, **k: (reads.append(1), original(*a, **k))[1])
    answer(fake)
    assert len(reads) == 1


def test_one_answer_reads_the_key_once(fake):
    """The key is read for grading and reused for the reveal; reading it
    again for the payload would open the same ciphertext twice."""
    answer(fake)
    assert fake.key_reads == 1


# ── the explanation reaches the student (§6.4, §19.4) ───────────────────────


def test_a_right_answer_still_gets_the_explanation():
    """Every item carries a 1-3 sentence explanation (§6.4 step 5), and the
    card never showed it.

    `graded.feedback` is the GRADER's remark about this answer, and every
    deterministic grader returns an empty one when the answer is right. So
    a student who got it right read "Nice work!" and nothing else — the
    teaching was dropped exactly where it was free to read.
    """
    from services.quiz_v2.grading.result import graded
    from services.quiz_v2.items import _explanation

    payload = {"explanation": "Drug X stalls cells in metaphase, before anaphase begins."}
    assert _explanation(graded(1.0), payload) == payload["explanation"]


def test_a_wrong_answer_gets_the_remark_AND_the_explanation():
    """The moment the sentence exists for. The remark says what happened to
    this answer; the explanation says why the answer is what it is, and a
    student who got it wrong needs both."""
    from services.quiz_v2.grading.result import graded
    from services.quiz_v2.items import _explanation

    out = _explanation(
        graded(0.0, feedback="That isn't the one."),
        {"explanation": "Drug X stalls cells in metaphase."},
    )
    assert out == "That isn't the one. Drug X stalls cells in metaphase."


def test_an_item_with_no_explanation_still_says_what_happened():
    from services.quiz_v2.grading.result import graded
    from services.quiz_v2.items import _explanation

    assert _explanation(graded(0.0, feedback="That isn't the one."), {}) == "That isn't the one."
    assert _explanation(graded(1.0), {}) == ""


def test_the_remark_is_not_repeated_when_the_explanation_already_says_it():
    """A `steps` grader names the first wrong step, and a writer whose
    explanation opens with the same sentence would have it printed twice."""
    from services.quiz_v2.grading.result import graded
    from services.quiz_v2.items import _explanation

    written = "Step 2: 9.8 m/s^2. The acceleration is gravity's, not the mass's."
    assert _explanation(graded(0.0, feedback="Step 2: 9.8 m/s^2."), {"explanation": written}) == written


# ── a quick review gets one attempt (handoff §6.2) ──────────────────────────


def test_a_quick_review_question_gets_one_attempt(fake):
    """A review asks whether the student still knows it. A second go after
    "not quite" answers something else."""
    fake.item["session"]["entry"] = "quick_review"
    out = answer(fake, body=body(correct=False))
    assert out["outcome"] == "wrong"
    assert out["can_try_again"] is False
    # One attempt, so nothing is held back: the answer is shown.
    assert out["key"] == ITEMS["mc"]["key"]


def test_a_second_attempt_at_a_review_question_is_refused(fake):
    fake.item["session"]["entry"] = "quick_review"
    answer(fake, body=body(correct=False))
    with pytest.raises(QuizV2Error) as refused:
        answer(fake, body=body(attempt=2, client_request_id="other"))
    assert refused.value.code == QuizV2ErrorCode.ATTEMPT_NOT_ALLOWED
    assert len(fake.responses) == 1


def test_an_ordinary_quiz_still_gets_its_second_attempt(fake):
    fake.item["session"]["entry"] = "hub"
    assert answer(fake, body=body(correct=False))["can_try_again"] is True
