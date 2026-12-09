"""Drawing a diagram to label (step 15c; spec §4.16).

A diagram is the one thing in a quiz a student cannot argue with — a wrong
sentence reads as wrong, a wrong drawing just looks authoritative. So the
tests here are almost all about refusing, and the two that matter most are
the ones that refuse something plausible: a diagram whose labels the course
never taught, and one a solver with only the drawing cannot place.

The security argument is also tested here rather than assumed: the "no SVG"
rule lives in the Pydantic models, so a model that ignores the prompt fails
validation instead of being trusted.
"""
from __future__ import annotations

import pytest
from pydantic import ValidationError

from agents.quiz_v2_diagram import (
    MAX_ATTEMPTS,
    DrawnDiagram,
    as_payload,
    draw_message,
)
from services.quiz_v2.diagrams import (
    BLIND_SOLVE,
    MIN_GROUNDED_SHARE,
    TOO_SHORT,
    UNGROUNDED,
    check,
    grounded_share,
    should_retry,
    substitution_note,
)
from services.quiz_v2.types import label as label_type
from services.quiz_v2.types.base import ItemInvalid


def drawn(**kw) -> DrawnDiagram:
    base = {
        "viewbox": [200.0, 200.0],
        "shapes": [
            {"id": "body", "kind": "ellipse", "geometry": [100.0, 100.0, 80.0, 60.0],
             "fill_token": "panel", "stroke_token": "ink"},
        ],
        "slots": [
            {"id": "s1", "x": 30.0, "y": 30.0, "anchor_shape_id": "body",
             "answer": "nucleus"},
            {"id": "s2", "x": 170.0, "y": 30.0, "anchor_shape_id": "body",
             "answer": "cytoplasm"},
            {"id": "s3", "x": 100.0, "y": 170.0, "anchor_shape_id": "body",
             "answer": "membrane"},
        ],
    }
    base.update(kw)
    return DrawnDiagram(**base)


MATERIAL = (
    "The cell has a nucleus holding its DNA, cytoplasm filling the rest, and "
    "a membrane around the outside."
)


# ── the model cannot write markup, because the models refuse it ─────────────


def test_a_colour_that_is_not_a_palette_token_is_refused():
    """Not a prompt instruction — a validator. A model that ignores "use a
    token" fails here rather than setting a CSS colour."""
    spec, _, _ = as_payload(drawn())
    spec["shapes"][0]["fill_token"] = "#ff0000"
    with pytest.raises(ValidationError):
        label_type.DiagramSpec(**spec)


def test_a_colour_cannot_be_a_url():
    spec, _, _ = as_payload(drawn())
    spec["shapes"][0]["stroke_token"] = "url(#x)"
    with pytest.raises(ValidationError):
        label_type.DiagramSpec(**spec)


def test_a_shape_kind_outside_the_list_is_refused():
    """So a model cannot smuggle in an element by naming it."""
    spec, _, _ = as_payload(drawn())
    spec["shapes"][0]["kind"] = "foreignObject"
    with pytest.raises(ValidationError):
        label_type.DiagramSpec(**spec)


@pytest.mark.parametrize("path", [
    "M0 0 A50 50 0 0 1 100 100",      # arcs take flags
    "M0 0 l10 10",                     # relative commands
    "M0 0 L1e3 1e3",                   # exponent notation
    "M0 0 L10 10 <script>",            # the obvious one
])
def test_a_path_outside_the_m_l_q_c_z_grammar_is_refused(path):
    """Enough to draw an outline, not enough to carry a payload."""
    spec, _, _ = as_payload(drawn())
    spec["shapes"][0] = {"id": "p", "kind": "path", "d": path,
                         "geometry": [], "fill_token": "none",
                         "stroke_token": "ink"}
    with pytest.raises(ValidationError):
        label_type.DiagramSpec(**spec)


def test_a_legal_path_is_accepted():
    spec, _, _ = as_payload(drawn())
    spec["shapes"][0] = {"id": "p", "kind": "path", "d": "M0 0 L10 10 Q20 20 30 10 Z",
                         "geometry": [], "fill_token": "none",
                         "stroke_token": "ink"}
    assert label_type.DiagramSpec(**spec)


# ── what the agent hands back ───────────────────────────────────────────────


def test_the_chips_and_the_key_line_up():
    spec, key, chips = as_payload(drawn())
    assert chips == ["nucleus", "cytoplasm", "membrane"]
    assert key["slots"] == {"s1": 0, "s2": 1, "s3": 2}


def test_the_payload_it_produces_validates_as_a_label_item():
    """The round trip that matters: what the agent draws is what the type
    accepts, or the whole path is theatre."""
    spec, key, chips = as_payload(drawn())
    payload = label_type.Payload(
        prompt="Label the cell.",
        concept={"id": "n1", "name": "Cell structure"},
        source={"kind": "general"},
        diagram={"kind": "generated", "spec": spec},
        slots=[{"id": s["id"], "x": s["x"], "y": s["y"]} for s in spec["slots"]],
        chips=chips,
        drawn_by="ai",
    )
    label_type.validate_item(payload, label_type.Key(**key))


def test_a_generated_diagram_must_say_it_was_ai_drawn():
    """A student should always know which diagrams came from their course."""
    spec, key, chips = as_payload(drawn())
    payload = label_type.Payload(
        prompt="Label the cell.",
        concept={"id": "n1", "name": "Cell structure"},
        source={"kind": "general"},
        diagram={"kind": "generated", "spec": spec},
        slots=[{"id": s["id"], "x": s["x"], "y": s["y"]} for s in spec["slots"]],
        chips=chips,
        drawn_by="library",
    )
    with pytest.raises(ItemInvalid):
        label_type.validate_item(payload, label_type.Key(**key))


# ── step 3: the labels are things the course taught ─────────────────────────


def test_labels_the_material_discusses_are_grounded():
    assert grounded_share(["nucleus", "cytoplasm", "membrane"], MATERIAL) == 1.0


def test_a_multi_word_label_is_grounded_by_its_part_name():
    """"left ventricle" is grounded by a lecture that says "ventricle" —
    that is the part the student was taught."""
    assert grounded_share(["left ventricle"], "The ventricle pumps blood.") == 1.0


def test_a_diagram_of_parts_the_course_never_taught_is_refused():
    """Correct but never taught is not a fair thing to ask."""
    verdict = check(["golgi", "lysosome", "centriole"], material=MATERIAL,
                    key={"s1": 0}, blind_solved={"s1": 0})
    assert not verdict.ok
    assert verdict.reason == UNGROUNDED


def test_mostly_grounded_is_enough():
    """A heart diagram labelled from a lecture naming three of four chambers
    is still a fair question; demanding every label would mean a generated
    diagram almost never serves."""
    labels = ["nucleus", "cytoplasm", "membrane", "ribosome"]
    assert grounded_share(labels, MATERIAL) >= MIN_GROUNDED_SHARE
    assert check(labels, material=MATERIAL, key={}, blind_solved={}).ok


def test_the_concept_name_counts_as_material():
    """A library-less course would otherwise never see a generated diagram
    at all."""
    verdict = check(["nephron"], material="", concept="The nephron",
                    key={}, blind_solved={})
    assert verdict.ok


def test_a_label_too_short_to_name_a_part_is_refused():
    """An axis tick or a stray letter makes the question a reading test."""
    verdict = check(["a", "b", "c"], material=MATERIAL, key={}, blind_solved={})
    assert verdict.reason == TOO_SHORT


# ── step 4: a solver with only the drawing can place every chip ─────────────


def test_one_label_on_two_slots_is_redrawn_not_served():
    """A sarcomere has two Z-discs, and the real drawer gave both slots the
    one name. A chip answers one slot, so the item was refused as a shape
    after every check had passed, with no redraw (two real runs)."""
    labels = ["Z-disc", "M-line", " z-Disc", "Thick filament"]
    verdict = check(labels, material="Z-disc M-line thick filament",
                    blind_solved={"a": 0}, key={"a": 0})
    assert not verdict.ok
    assert verdict.retryable
    assert "Z-disc" in verdict.retry_hint


def test_a_perfect_blind_solve_passes():
    key = {"s1": 0, "s2": 1, "s3": 2}
    verdict = check(["nucleus", "cytoplasm", "membrane"], material=MATERIAL,
                    key=key, blind_solved=dict(key))
    assert verdict.ok


def test_one_misplaced_chip_fails_the_whole_diagram():
    """A diagram where one label is a guess has one wrong answer in it, and
    the student has no way to know which."""
    key = {"s1": 0, "s2": 1, "s3": 2}
    verdict = check(["nucleus", "cytoplasm", "membrane"], material=MATERIAL,
                    key=key, blind_solved={"s1": 0, "s2": 2, "s3": 1})
    assert verdict.reason == BLIND_SOLVE


def test_the_retry_hint_names_the_slots_the_solver_missed():
    """Asking again with the same prompt returns the same diagram; the
    reason is the point of allowing a retry."""
    key = {"s1": 0, "s2": 1, "s3": 2}
    verdict = check(["nucleus", "cytoplasm", "membrane"], material=MATERIAL,
                    key=key, blind_solved={"s1": 0, "s2": 2, "s3": 1})
    assert "s2" in (verdict.retry_hint or "") and "s3" in (verdict.retry_hint or "")


def test_an_unavailable_blind_solve_fails_closed():
    """The same rule A124 uses on a check item's key: an unverified diagram
    is not a verified one."""
    verdict = check(["nucleus", "cytoplasm", "membrane"], material=MATERIAL,
                    key={"s1": 0}, blind_solved=None)
    assert not verdict.ok
    assert verdict.reason == BLIND_SOLVE


def test_a_diagram_with_no_key_cannot_be_verified():
    verdict = check(["nucleus"], material=MATERIAL, key=None, blind_solved={})
    assert not verdict.ok


# ── one regeneration, then substitute (§4.16 step 3, §16.4) ─────────────────


def test_a_fixable_fault_is_redrawn_once():
    key = {"s1": 0}
    verdict = check(["nucleus", "cytoplasm", "membrane"], material=MATERIAL,
                    key=key, blind_solved={"s1": 1})
    assert should_retry(verdict, attempt=1, max_attempts=MAX_ATTEMPTS)
    assert not should_retry(verdict, attempt=2, max_attempts=MAX_ATTEMPTS)


def test_an_ungrounded_diagram_is_not_redrawn():
    """The material does not discuss these parts; asking again produces the
    same parts with the same gap."""
    verdict = check(["golgi", "lysosome", "centriole"], material=MATERIAL,
                    key={}, blind_solved={})
    assert not should_retry(verdict, attempt=1, max_attempts=MAX_ATTEMPTS)


def test_a_passing_diagram_is_never_redrawn():
    verdict = check(["nucleus", "cytoplasm", "membrane"], material=MATERIAL,
                    key={}, blind_solved={})
    assert not should_retry(verdict, attempt=1, max_attempts=MAX_ATTEMPTS)


def test_the_substitution_note_names_the_concept_and_not_the_failure():
    """"A question was replaced" with no reason reads as a bug; "the model
    failed" is our problem, not something to explain mid-quiz."""
    note = substitution_note("the nephron")
    assert "nephron" in note
    assert "model" not in note.lower() and "error" not in note.lower()


# ── the prompt ──────────────────────────────────────────────────────────────


def test_the_retry_is_told_what_was_wrong():
    message = draw_message("Cell structure", retry_reason="slots s2 and s3 overlap")
    assert "s2 and s3 overlap" in message


def test_a_course_with_no_material_is_told_to_stay_standard():
    assert "standard for the subject" in draw_message("Cell structure")


def test_the_passages_are_quoted_with_their_ids():
    message = draw_message("Cell structure", passages=[("c1", "The nucleus holds DNA.")])
    assert "[c1]" in message and "nucleus holds DNA" in message
