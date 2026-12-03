"""The two quiz v2 flags, the router they gate, and the type catalog
GET /api/quiz/v2/config serves (plan Phase 2 step 1; spec §4, §7, §9.4, §14).

The point of the flags is that nothing changes until they are turned on, so
the first tests here are about absence: with ``quiz_v2`` off the whole surface
answers 404, exactly as it did before the code existed.
"""
from __future__ import annotations

import json
import pathlib
import re

import pytest
from fastapi.testclient import TestClient

from main import app
from services import feature_flags as ff
from services.quiz_v2 import catalog
from services.quiz_v2.errors import RETRYABLE, QuizV2Error, QuizV2ErrorCode

client = TestClient(app, raise_server_exceptions=False)

BACKEND = pathlib.Path(__file__).resolve().parents[1]


# ── The flags ───────────────────────────────────────────────────────────────


@pytest.mark.parametrize("key", ["quiz_v2", "mastery_xp"])
def test_the_flag_is_registered_client_visible_and_fails_closed(key):
    flag = ff.REGISTRY[key]
    assert flag.variants == ("off", "on")
    # variants[0] is the answer an unreadable store resolves to, so "off" —
    # the old quiz and the old XP numbers — is what an outage gives a student.
    assert flag.variants[0] == "off"
    # The client branches on both: /quiz picks a root, and the XP chip picks
    # a scale.
    assert flag.client_visible is True


@pytest.mark.parametrize("key", ["quiz_v2", "mastery_xp"])
def test_the_migration_seeds_the_flag_off(key):
    """Spec §14: the PR merges dark. A migration that seeded "on" would turn
    the new quiz on for everyone the moment it was applied."""
    migrations = sorted((BACKEND / "db" / "migrations").glob("*_quiz_v2_flag.sql"))
    assert len(migrations) == 1, "one migration registers both flags"
    sql = migrations[0].read_text(encoding="utf-8")
    assert re.search(rf"VALUES \('{key}', 'off'\)", sql), sql
    # Re-applying it must not reset an operator's rollout.
    assert sql.count("ON CONFLICT (key) DO NOTHING") == 2


@pytest.mark.parametrize("key", ["quiz_v2", "mastery_xp"])
def test_the_kill_switch_is_shared_with_every_service(key):
    """A switch that read differently on the worker than on the API would
    leave half the system serving v2 and half not."""
    railway = (BACKEND.parent / ".railway" / "railway.ts").read_text(encoding="utf-8")
    assert f'"{key}",' in railway


def test_the_flags_are_served_to_the_client(monkeypatch):
    monkeypatch.setenv("SAPLING_FLAG_QUIZ_V2", "on")
    body = client.get("/api/flags").json()
    assert body["flags"]["quiz_v2"] == "on"
    assert "mastery_xp" in body["flags"]


# ── The router is the flag's, and nothing more ──────────────────────────────


def test_the_router_does_not_exist_while_the_flag_is_off(monkeypatch):
    monkeypatch.setenv("SAPLING_FLAG_QUIZ_V2", "off")
    r = client.get("/api/quiz/v2/config")
    assert r.status_code == 404
    assert r.json()["detail"] == "Not found"


def test_the_old_quiz_is_untouched_either_way(monkeypatch):
    """The whole point of the flag: turning v2 on must not change the old
    quiz's surface, because students are on it until the rollout ends."""
    for variant in ("off", "on"):
        monkeypatch.setenv("SAPLING_FLAG_QUIZ_V2", variant)
        assert client.get("/api/quiz/config").status_code == 200


def test_config_is_served_when_the_flag_is_on(monkeypatch):
    monkeypatch.setenv("SAPLING_FLAG_QUIZ_V2", "on")
    r = client.get("/api/quiz/v2/config")
    assert r.status_code == 200
    body = r.json()
    assert len(body["types"]) == 26
    assert body["defaults"] == {"preset": "ai_next_exam", "length": "standard"}


def test_config_carries_no_student_data(monkeypatch):
    """It takes no user id and is the same for everyone, so it can be cached
    and must never grow a per-student field."""
    monkeypatch.setenv("SAPLING_FLAG_QUIZ_V2", "on")
    first = client.get("/api/quiz/v2/config").json()
    second = client.get("/api/quiz/v2/config?user_id=someone").json()
    assert first == second
    assert "user" not in json.dumps(first).lower()


# ── The type catalog (spec §4) ──────────────────────────────────────────────


def test_there_are_exactly_twenty_six_types_with_unique_keys():
    assert len(catalog.TYPES) == 26
    assert len({t.key for t in catalog.TYPES}) == 26


def test_every_type_belongs_to_one_of_the_five_picker_groups():
    assert {t.group for t in catalog.TYPES} == set(catalog.GROUPS)


def test_the_groups_hold_the_types_the_design_reference_puts_in_them():
    """The reference's ``GROUPS`` (Quiz Setup.dc.html). The picker renders
    these in this order, and "N out of 26 types chosen" counts them."""
    assert {g: [t.key for t in catalog.TYPES if t.group == g] for g in catalog.GROUPS} == {
        "Recall": ["mc", "tf", "fill", "short"],
        "Exam-style": ["data", "passage", "design", "scenario", "why", "case"],
        "Concepts": ["explain", "connect", "compare", "flaw", "dialogue"],
        "Visual": ["label", "sequence", "sketch", "sort", "highlight", "position"],
        "Calculate and apply": ["calc", "steps", "manip", "predict", "build"],
    }


def test_recommended_times_are_the_reference_stopwatch_hints():
    """The reference's ``AIM``, in seconds. The session budget is their sum,
    so a drift here makes every stopwatch estimate wrong."""
    expected = {
        "mc": 45, "tf": 30, "fill": 45, "short": 75, "explain": 150, "connect": 75,
        "compare": 105, "flaw": 75, "dialogue": 150, "label": 75, "sequence": 60,
        "sketch": 75, "sort": 75, "highlight": 60, "position": 60, "calc": 105,
        "manip": 60, "predict": 60, "build": 60, "why": 75, "data": 90,
        "scenario": 120, "case": 180, "passage": 210, "design": 120, "steps": 150,
    }
    assert {t.key: t.recommended_ms // 1000 for t in catalog.TYPES} == expected


def test_the_session_budget_is_the_sum_of_the_served_items():
    assert catalog.session_budget_ms(["mc", "tf", "passage"]) == (45 + 30 + 210) * 1000
    assert catalog.session_budget_ms([]) == 0


def test_an_unknown_type_raises_rather_than_being_skipped():
    """A silently skipped item would under-report the budget, and the
    stopwatch would tell the student they are behind when they are not."""
    with pytest.raises(KeyError):
        catalog.session_budget_ms(["mc", "not_a_type"])


def test_the_types_with_no_partial_credit_are_the_all_or_nothing_ones():
    """Spec §4's "partial credit" column. ``mc`` is partial only in its
    multi-select variant, which is why it is marked partial here."""
    assert {t.key for t in catalog.TYPES if not t.partial_credit} == {
        "tf", "manip", "predict", "build",
    }


def test_the_long_types_are_capped_below_a_third_of_a_session():
    """Spec §6.3: a Deep quiz of twenty passages is 70 minutes of reading."""
    assert {t.key for t in catalog.TYPES if t.long_form} == {
        "passage", "case", "scenario", "explain", "dialogue", "steps", "design",
    }
    assert 0 < catalog.LONG_FORM_MAX_SHARE < 1


def test_every_variant_belongs_to_a_real_type():
    """Spec §4: variants are not separate types. A variant key is its type's
    key, a dot, and the variant name, so ``quiz_items.variant`` can always be
    read back to a type."""
    for key, variants in catalog.VARIANTS.items():
        assert key in catalog.BY_KEY
        for variant in variants:
            assert variant.startswith(f"{key}."), variant


def test_every_preset_mix_names_real_types():
    for preset in catalog.PRESETS:
        unknown = set(preset.types) - catalog.TYPE_KEYS
        assert not unknown, f"{preset.key}: {unknown}"


def test_the_custom_preset_carries_no_mix():
    """Spec §16.4: "custom" means the student chose the set, so a mix here
    would silently override their choice."""
    assert catalog.PRESET_BY_KEY["custom"].types == ()


def test_the_default_preset_and_length_exist():
    assert catalog.DEFAULT_PRESET in catalog.PRESET_BY_KEY
    assert catalog.DEFAULT_LENGTH in catalog.LENGTH_BY_KEY


def test_the_three_lengths_are_the_spec_item_counts():
    assert {le.key: le.items for le in catalog.LENGTHS} == {
        "quick": 5, "standard": 12, "deep": 20,
    }


def test_a_type_declared_in_an_unknown_group_is_refused():
    with pytest.raises(ValueError):
        catalog.QuestionType("x", "X", "Nowhere", 1000, "deterministic", False)


def test_a_type_with_no_recommended_time_is_refused():
    with pytest.raises(ValueError):
        catalog.QuestionType("x", "X", "Recall", 0, "deterministic", False)


# ── The error contract (spec §7) ────────────────────────────────────────────


def test_every_code_states_whether_it_retries():
    """The client shows Try again or Back from this one field, so a code with
    no decision here would make the loading screen guess."""
    assert set(RETRYABLE) == set(QuizV2ErrorCode)


def test_only_a_generation_failure_is_worth_retrying_unchanged():
    """Everything else needs the student (or the clock) to change something
    first, so offering Try again would just fail again."""
    assert {c for c, retry in RETRYABLE.items() if retry} == {
        QuizV2ErrorCode.GENERATION_FAILED
    }


def test_the_envelope_carries_the_code_the_message_and_retryable():
    from services.quiz.errors import error_content

    err = QuizV2Error(502, QuizV2ErrorCode.GENERATION_FAILED, "We couldn't build your quiz.")
    body = error_content(
        "/api/quiz/v2/sessions", err.status_code, err.detail, "rid-1",
        code=err.code, message=err.detail, retryable=err.retryable,
    )
    assert body["error"] == {
        "code": "QUIZ_V2_GENERATION_FAILED",
        "message": "We couldn't build your quiz.",
        "request_id": "rid-1",
        "retryable": True,
    }


def test_a_v2_code_never_leaks_outside_the_quiz_paths():
    """The same rule the old quiz's codes follow: a 502 on sign-in must never
    tell the student their quiz could not be built."""
    from services.quiz.errors import error_content

    body = error_content(
        "/api/auth/me", 502, "Bad gateway", "rid-2",
        code=QuizV2ErrorCode.GENERATION_FAILED, message="We couldn't build your quiz.",
        retryable=True,
    )
    assert "retryable" not in json.dumps(body)
    assert body["error"]["code"] == "QUIZ_V2_GENERATION_FAILED"
    assert body["detail"] == "Bad gateway"


def test_an_error_body_without_a_stated_retryable_is_unchanged():
    """Every response that existed before quiz v2 has to stay byte-identical:
    the field appears only when a raise site states it."""
    from services.quiz.errors import QuizErrorCode, error_content

    body = error_content(
        "/api/quiz/generate", 400, "Nope", "rid-3", code=QuizErrorCode.QUIZ_VALIDATION_ERROR,
    )
    assert "retryable" not in body["error"]


def test_a_foreign_code_on_an_exception_is_ignored_not_crashed():
    """The handler duck-types `code` off whatever was raised, so a library
    exception carrying an int there must not take the error handler down."""
    from services.quiz.errors import error_content

    body = error_content("/api/quiz/v2/sessions", 500, "boom", "rid-4", code=7)
    assert body["error"]["code"] == "QUIZ_INTERNAL_ERROR"
