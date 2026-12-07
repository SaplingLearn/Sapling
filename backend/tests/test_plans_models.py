"""`models/plans.py`: the plan wire contract and its request validation.

The response models are pinned field for field against
`frontend/src/lib/plans/types.ts` (read here, so a field added on one side
fails until the other follows); the request models against the bounds in
docs/design/tutor-plans-backend.md.
"""
from __future__ import annotations

import re
from datetime import date, datetime, timezone
from pathlib import Path

import pytest
from pydantic import BaseModel, ValidationError

from models.plans import (
    Plan,
    PlanDefaults,
    PlanDraft,
    PlanDraftBody,
    PlanList,
    PlanOptions,
    PlanPatch,
    PlanPatchBody,
    PlanPreview,
    PlanSession,
    PlanSessionStart,
    PlanSessionStartBody,
    PlanTarget,
)

TYPES_TS = Path(__file__).resolve().parents[2] / "frontend" / "src" / "lib" / "plans" / "types.ts"


def _ts_fields(name: str) -> set[str]:
    """The field names of `export interface <name> { … }` in types.ts."""
    source = TYPES_TS.read_text(encoding="utf-8")
    match = re.search(rf"export interface {name} \{{(.*?)\n\}}", source, re.S)
    assert match, f"no interface {name} in types.ts"
    body = re.sub(r"/\*.*?\*/", "", match.group(1), flags=re.S)
    return set(re.findall(r"^\s*(\w+)\??:", body, re.M))


@pytest.mark.parametrize("model,interface", [
    (PlanTarget, "PlanTarget"),
    (PlanSession, "PlanSession"),
    (Plan, "Plan"),
    (PlanList, "PlanList"),
    (PlanOptions, "PlanOptions"),
    (PlanDraft, "PlanDraft"),
    (PlanPreview, "PlanPreview"),
    (PlanPatch, "PlanPatch"),
    (PlanSessionStart, "PlanSessionStart"),
])
def test_models_mirror_types_ts_field_for_field(model: type[BaseModel], interface: str):
    assert set(model.model_fields) == _ts_fields(interface)


def test_the_options_defaults_mirror_their_inline_type():
    source = TYPES_TS.read_text(encoding="utf-8")
    inline = re.search(r"defaults: \{(.*?)\};", source).group(1)
    assert set(PlanDefaults.model_fields) == set(re.findall(r"(\w+):", inline))


def test_bodies_add_only_the_student_and_their_day():
    """A body adds the student and their `tz_offset_min` (a transport detail:
    not in types.ts), nothing else."""
    extra = {"user_id", "tz_offset_min"}
    assert set(PlanDraftBody.model_fields) - set(PlanDraft.model_fields) == extra
    assert set(PlanPatchBody.model_fields) - set(PlanPatch.model_fields) == extra
    assert set(PlanSessionStartBody.model_fields) == extra
    body = PlanDraftBody.model_validate({"user_id": "user_1", **_draft()})
    assert isinstance(body, PlanDraft) and body.user_id == "user_1" and body.tz_offset_min == 0
    assert PlanSessionStartBody().user_id == "" and PlanSessionStartBody().tz_offset_min == 0
    assert PlanPatchBody.model_validate({"tz_offset_min": 300}).tz_offset_min == 300


# ── responses ───────────────────────────────────────────────────────────────


def test_a_plan_serialises_dates_as_iso_strings():
    session = PlanSession(index=1, kind="learn", state="next", date=date(2026, 12, 2),
                          concept_ids=["n1"], check_in=True, session_id=None,
                          finished_at=datetime(2026, 12, 2, 10, tzinfo=timezone.utc))
    plan = Plan(
        id="p1", course_id="c1",
        target=PlanTarget(kind="exam", ref_id="e1", title="Midterm", date=date(2026, 12, 12),
                          concept_ids=["n1"]),
        status="active", concept_ids=["n1"], prerequisite_ids=[], note="",
        sessions=[session], readiness_start={"n1": None}, readiness_end=None,
        created_at=datetime(2026, 12, 1, tzinfo=timezone.utc), ended_at=None,
    )
    out = plan.model_dump(mode="json")
    assert out["target"]["date"] == "2026-12-12"
    assert out["sessions"][0]["date"] == "2026-12-02"
    assert out["sessions"][0]["finished_at"] == "2026-12-02T10:00:00+00:00"
    assert out["created_at"] == "2026-12-01T00:00:00+00:00"
    assert out["readiness_start"] == {"n1": None}
    assert "session_minutes" not in out and "est_minutes" not in out["sessions"][0]


@pytest.mark.parametrize("field,value", [
    ("index", 0), ("kind", "lecture"), ("state", "due"),
])
def test_a_session_outside_the_contract_is_refused(field, value):
    good = {"index": 1, "kind": "learn", "state": "next", "date": None, "concept_ids": [],
            "check_in": False, "session_id": None, "finished_at": None}
    with pytest.raises(ValidationError):
        PlanSession.model_validate({**good, field: value})


# ── PlanDraft ───────────────────────────────────────────────────────────────


def _draft(**over) -> dict:
    return {
        "course_id": "c1", "target": {"kind": "exam", "ref_id": "e1"},
        "concept_ids": ["n1", "n2"], "session_count": 4,
        "dates": [], "check_in": True, "practice_exam": True, "note": "", **over,
    }


def test_a_valid_draft():
    draft = PlanDraft.model_validate(_draft(dates=["2026-12-02", "2026-12-04"], note="  slow  "))
    assert draft.dates == [date(2026, 12, 2), date(2026, 12, 4)]
    assert draft.note == "slow"
    assert draft.target.ref_id == "e1"


def test_a_sent_full_target_is_read_as_kind_and_ref():
    # The frontend may hand back an option's whole PlanTarget.
    target = {"kind": "exam", "ref_id": "e1", "title": "Midterm", "date": "2026-12-12",
              "concept_ids": ["n1"]}
    assert PlanDraft.model_validate(_draft(target=target)).target.model_dump() == {
        "kind": "exam", "ref_id": "e1"}


@pytest.mark.parametrize("kind", ["exam", "assignment"])
def test_an_exam_or_assignment_needs_its_ref(kind):
    for ref in (None, "", "  "):
        with pytest.raises(ValidationError, match="ref_id"):
            PlanDraft.model_validate(_draft(target={"kind": kind, "ref_id": ref}))


@pytest.mark.parametrize("kind", ["course", "custom"])
def test_a_course_or_custom_target_drops_a_ref(kind):
    draft = PlanDraft.model_validate(_draft(target={"kind": kind, "ref_id": "x"}))
    assert draft.target.ref_id is None


def test_custom_picks_one_to_twelve_concepts():
    custom = {"kind": "custom"}
    with pytest.raises(ValidationError, match="1 to 12"):
        PlanDraft.model_validate(_draft(target=custom, concept_ids=[]))
    PlanDraft.model_validate(_draft(target=custom, concept_ids=[f"n{i}" for i in range(12)]))
    with pytest.raises(ValidationError, match="1 to 12"):
        PlanDraft.model_validate(_draft(target=custom, concept_ids=[f"n{i}" for i in range(13)]))


def test_other_targets_pick_zero_to_forty_concepts():
    PlanDraft.model_validate(_draft(target={"kind": "course"}, concept_ids=[]))
    PlanDraft.model_validate(_draft(concept_ids=[f"n{i}" for i in range(40)]))
    with pytest.raises(ValidationError):
        PlanDraft.model_validate(_draft(concept_ids=[f"n{i}" for i in range(41)]))


@pytest.mark.parametrize("ids", [["n1", "n1"], ["n1", ""], ["  "]])
def test_concepts_are_distinct_and_non_blank(ids):
    with pytest.raises(ValidationError):
        PlanDraft.model_validate(_draft(concept_ids=ids))


def test_excluded_prerequisites_default_to_none_and_are_distinct_and_never_picked():
    assert PlanDraft.model_validate(_draft()).excluded_ids == []
    assert PlanDraft.model_validate(_draft(excluded_ids=["n3"])).excluded_ids == ["n3"]
    with pytest.raises(ValidationError, match="distinct"):
        PlanDraft.model_validate(_draft(excluded_ids=["n3", "n3"]))
    with pytest.raises(ValidationError, match="never both"):
        PlanDraft.model_validate(_draft(excluded_ids=["n1"]))
    with pytest.raises(ValidationError):
        PlanDraft.model_validate(_draft(excluded_ids=[f"x{i}" for i in range(41)]))


@pytest.mark.parametrize("count,ok", [(0, False), (1, True), (8, True), (9, False)])
def test_session_count_is_one_to_eight(count, ok):
    if ok:
        PlanDraft.model_validate(_draft(session_count=count))
    else:
        with pytest.raises(ValidationError):
            PlanDraft.model_validate(_draft(session_count=count))


def test_a_draft_names_no_session_length():
    """New plan asks no "How long each" (owner, 2026-12-06): a draft and a
    patch carry no session_minutes, and one an old client sends is ignored."""
    assert "session_minutes" not in PlanDraft.model_fields
    assert "session_minutes" not in PlanPatch.model_fields
    assert "session_minutes" not in PlanDraft.model_validate(_draft(session_minutes=45)).model_dump()


@pytest.mark.parametrize("dates", [
    ["2026-12-04", "2026-12-02"],                     # not ascending
    ["2026-12-02", "2026-12-02"],                     # not distinct
    ["2026-13-01"],                                   # not a day
    ["2026-12-02T00:00:00"],                          # a timestamp
    [1764633600],                                     # a number (pydantic would read a unix time)
    ["Dec 2"],
    [f"2026-12-{d:02d}" for d in range(1, 10)],       # nine: more than eight
])
def test_bad_dates_are_refused(dates):
    with pytest.raises(ValidationError):
        PlanDraft.model_validate(_draft(dates=dates))


def test_a_past_day_is_not_refused_here():
    assert PlanDraft.model_validate(_draft(dates=["2020-01-01"])).dates == [date(2020, 1, 1)]


def test_the_note_is_stripped_then_capped_at_500():
    assert PlanDraft.model_validate(_draft(note="  " + "a" * 500 + "  ")).note == "a" * 500
    with pytest.raises(ValidationError):
        PlanDraft.model_validate(_draft(note="a" * 501))


# ── PlanPatch ───────────────────────────────────────────────────────────────


def test_an_empty_patch_changes_nothing():
    assert PlanPatch().model_dump(exclude_none=True) == {}


def test_a_patch_stops_or_edits():
    assert PlanPatch(status="stopped").status == "stopped"
    with pytest.raises(ValidationError):
        PlanPatch.model_validate({"status": "finished"})
    with pytest.raises(ValidationError):
        PlanPatch.model_validate({"status": "active"})
    patch = PlanPatch.model_validate({"concept_ids": ["n1"], "session_count": 3,
                                      "dates": ["2026-12-02"],
                                      "note": "  x "})
    assert (patch.note, patch.dates) == ("x", [date(2026, 12, 2)])


@pytest.mark.parametrize("bad", [
    {"concept_ids": []}, {"concept_ids": ["n1", "n1"]}, {"session_count": 9},
    {"dates": ["2026-12-04", "2026-12-02"]}, {"note": "a" * 501},
])
def test_a_patch_holds_the_draft_bounds(bad):
    with pytest.raises(ValidationError):
        PlanPatch.model_validate(bad)


def test_the_options_carry_the_drafts_bounds():
    """New plan reads the draft's bounds off the options (hardcode audit): a
    toggle's counts are ones a draft may ask for, and the concept and note
    caps are the draft's own."""
    from models.plans import CONCEPTS_MAX, CUSTOM_CONCEPTS_MAX, NOTE_MAX
    from services.plans.options import SESSION_COUNTS

    options = PlanOptions.model_validate({
        "targets": [], "default_index": 0, "session_counts": [4],
        "defaults": {"session_count": 4, "check_in": True, "practice_exam": False},
    })
    assert (options.concepts_max, options.custom_concepts_max, options.note_max) == (CONCEPTS_MAX, CUSTOM_CONCEPTS_MAX, NOTE_MAX)
    assert max(SESSION_COUNTS) <= PlanDraft.model_fields["session_count"].metadata[-1].le


def test_the_frontend_mirrors_no_draft_bound():
    """New plan's model reads the concept and note caps off the options; it
    declares no copy of them (hardcode audit)."""
    model_ts = TYPES_TS.parents[2] / "components" / "learn" / "plans" / "newPlan" / "model.ts"
    source = model_ts.read_text(encoding="utf-8")
    assert not re.search(r"export const (NOTE_MAX|EXCLUDED_MAX|CONCEPTS_MAX)\b", source)
