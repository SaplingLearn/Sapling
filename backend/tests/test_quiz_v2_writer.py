"""The agent that writes quiz v2 questions (plan Phase 2 step 15; spec §6.4,
§6.6).

Two things are checked here. The SLOT WIRING — a new model slot needs an
entry in four maps or it fails at the first real call, and the owner's "Haiku
5.5 everywhere, no Sonnet" decision has to actually be what is configured.
And the FUNCTION-MODE handler, which is what makes hard rule 8 true: no test
and no browser journey ever calls a live model, and the items it returns are
the same fixtures the grader tests use.
"""
from __future__ import annotations

import asyncio
import json

import pytest

from agents import quiz_v2_writer as writer
from agents._providers import (
    _ANTHROPIC_EFFORT,
    _DEFAULTS,
    _GEMINI_FALLBACKS,
    _SLOT_TIMEOUT_S,
    AgentTask,
)
from services.quiz_v2 import types

QUIZ_V2_SLOTS = (
    "quiz_v2_write", "quiz_v2_relevance", "quiz_v2_profile",
    "quiz_v2_diagram", "quiz_v2_blueprint", "quiz_v2_dialogue", "quiz_v2_title",
)


# ── The slot wiring ─────────────────────────────────────────────────────────


@pytest.mark.parametrize("slot", QUIZ_V2_SLOTS)
def test_the_slot_is_a_known_task(slot):
    assert slot in AgentTask.__args__


@pytest.mark.parametrize("slot", QUIZ_V2_SLOTS)
def test_the_slot_has_every_map_entry_it_needs(slot):
    """A slot missing one of these does not fail at import; it fails at the
    first real call, in production, for one student."""
    assert slot in _DEFAULTS, "no default model"
    assert slot in _ANTHROPIC_EFFORT, "no effort level"
    assert slot in _GEMINI_FALLBACKS, "no cross-provider fallback (#119)"
    assert slot in _SLOT_TIMEOUT_S, "no timeout"


@pytest.mark.parametrize("slot", QUIZ_V2_SLOTS)
def test_every_quiz_v2_slot_is_haiku(slot):
    """Owner decision (spec §15.4): Haiku 5.5 for every quiz v2 slot, every
    preset, including "Best for next exam". No Sonnet escalation anywhere."""
    assert _DEFAULTS[slot] == "claude-haiku-5-5"


def test_the_item_gates_still_run_on_a_different_model_from_the_writer():
    """A145: the gates must not be the writer grading itself. They are the
    LOOP's quiz_check slot, which the quiz v2 slots deliberately do not
    touch."""
    assert _DEFAULTS["quiz_check"] != _DEFAULTS["quiz_v2_write"]


def test_the_writer_gets_more_effort_than_the_extraction_slots():
    """Writing a good question is the expensive judgement in the product;
    reranking a chunk and reading an affordance off it are extraction, which
    low does as well and faster."""
    assert _ANTHROPIC_EFFORT["quiz_v2_write"] == "medium"
    assert _ANTHROPIC_EFFORT["quiz_v2_diagram"] == "medium"
    for slot in ("quiz_v2_relevance", "quiz_v2_profile", "quiz_v2_blueprint"):
        assert _ANTHROPIC_EFFORT[slot] == "low", slot


def test_a_batch_fits_inside_the_generations_own_wall_clock():
    """Spec §6.7: a generation has 90 seconds. Four batches run inside it, so
    one batch timing out must not spend the whole budget."""
    from services.quiz.config import QUIZ_GENERATION_TIMEOUT_SEC

    assert _SLOT_TIMEOUT_S["quiz_v2_write"] < QUIZ_GENERATION_TIMEOUT_SEC


# ── The schema ──────────────────────────────────────────────────────────────


def test_the_schema_is_flat():
    """ADR 0003 convention 4, and the lesson agents/quiz.py records: a
    discriminated union of 26 nested shapes is exactly the "too many states
    for serving" shape that made the old quiz 400 live. The per-type models
    validate afterwards, and they carry rules a schema cannot say."""
    fields = writer.WrittenItem.model_fields
    assert fields["payload_json"].annotation is str
    assert fields["key_json"].annotation is str


def test_an_item_says_which_slot_it_fills():
    """So a reordered reply still lines up with the spec it was written
    for — four briefs in, four items out, matched by number not position."""
    assert "slot" in writer.WrittenItem.model_fields


def test_an_item_names_the_passages_it_actually_used():
    """Spec §6.2 step 4: the source chip says what was USED, never what was
    hoped for. Claiming a passage you did not use makes the citation a lie."""
    assert "used_chunk_ids" in writer.WrittenItem.model_fields
    assert "ACTUALLY used" in writer._SYSTEM_PROMPT


def test_the_prompt_states_the_quality_rules_the_checking_step_enforces():
    """Spec §6.4: the rules are in the system prompt AND checked in §6.5.
    Saying them twice is deliberate — the prompt makes good items likelier,
    the check makes bad ones impossible."""
    prompt = writer._SYSTEM_PROMPT
    assert "all of the above" in prompt.lower()
    assert "misconception" in prompt
    assert str(writer.MAX_PROMPT_WORDS) in prompt
    assert "Which of the following" in prompt
    assert "recomputed" in prompt


def test_the_prompt_forbids_a_hint_that_states_the_answer():
    """Hints are leak-checked before they are served (A163), but a writer
    that routinely wrote leaky hints would have most of them withheld and
    the student would get nothing."""
    assert "never at the answer" in writer._SYSTEM_PROMPT or \
        "states, spells or strongly implies the answer" in writer._SYSTEM_PROMPT


def test_the_injection_guard_is_in_the_system_prompt():
    """Spec §11: library text reaches the writer as data."""
    from services.prompt_safety import INJECTION_GUARD_PROMPT

    agent = writer.build_agent()
    assert INJECTION_GUARD_PROMPT.split("\n")[0] in "\n".join(agent._system_prompts)


def test_the_module_builds_exactly_one_agent():
    """Loop spec §8 invariant 12: one system prompt and one Agent( per
    module."""
    import pathlib

    source = (pathlib.Path(__file__).resolve().parents[1]
              / "agents" / "quiz_v2_writer.py").read_text(encoding="utf-8")
    assert source.count("Agent(") == 1
    assert source.count("_SYSTEM_PROMPT = ") == 1


# ── The brief ───────────────────────────────────────────────────────────────


def test_a_brief_names_the_type_the_concept_and_the_difficulty():
    brief = writer.slot_brief(
        slot=0, type_key="sort", type_name="Sort", concept="Meiosis",
        difficulty="hard", payload_shape="{buckets, items}", key_shape="{bucket_of}",
    )
    assert "SLOT 0" in brief
    assert "sort" in brief and "Sort" in brief
    assert "Meiosis" in brief
    assert "hard" in brief


def test_a_brief_with_passages_quotes_them_by_id():
    brief = writer.slot_brief(
        slot=1, type_key="mc", type_name="Multiple choice", concept="Meiosis",
        difficulty="medium", payload_shape="{}", key_shape="{}",
        source_mode="material", passages=[("ck-1", "Crossing over happens in prophase I.")],
    )
    assert "[ck-1]" in brief
    assert "Crossing over happens in prophase I." in brief


def test_a_brief_with_no_passages_says_not_to_imply_there_were_any():
    """Spec §6.2: a general item must not pretend to cite material. The
    honesty starts here, before the item exists."""
    brief = writer.slot_brief(
        slot=0, type_key="mc", type_name="Multiple choice", concept="Meiosis",
        difficulty="medium", payload_shape="{}", key_shape="{}",
    )
    assert "do not imply you read their notes" in brief


def test_a_brief_carries_the_do_not_repeat_block():
    """E6: the writer is told what NOT to write, rather than being allowed to
    write it and then dropped for it by the repetition guard."""
    brief = writer.slot_brief(
        slot=0, type_key="mc", type_name="Multiple choice", concept="Meiosis",
        difficulty="medium", payload_shape="{}", key_shape="{}",
        avoid=["Which phase separates the homologues?"],
    )
    assert "already asked" in brief
    assert "Which phase separates the homologues?" in brief


def test_a_group_members_brief_says_it_must_stand_alone():
    """Spec §4.0: each member is answerable on its own, so a wrong earlier
    answer never blocks the next one."""
    brief = writer.slot_brief(
        slot=0, type_key="why", type_name="Answer + reason", concept="Meiosis",
        difficulty="medium", payload_shape="{}", key_shape="{}",
        group_stem="A lab treats cells with Drug X for six hours.",
    )
    assert "answerable on its own" in brief
    assert "Drug X" in brief


# ── Function mode (spec §6.6, hard rule 8) ──────────────────────────────────


@pytest.fixture
def function_mode(monkeypatch):
    """Function mode with the E2E handlers definitely registered.

    The env var alone is not enough. `_providers` imports the named module to
    register its handlers, and a module import is CACHED — so if any earlier
    test in the process called `clear_function_handlers()` (the quiz flow
    harness and the crisis-support tests both do), the registry is empty and
    re-importing a module Python already has registers nothing. Under random
    ordering that is a failure that depends on which tests ran first.

    Reloading when the handler is missing is what makes this independent of
    order: the module's `register_function_handler` calls run again.
    """
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")
    import importlib

    import agents._providers as providers

    monkeypatch.setattr(providers, "_FROZEN_MODE", None, raising=False)
    handlers = importlib.import_module("agents.function_handlers_e2e")
    if "quiz_v2_write" not in providers._FUNCTION_HANDLERS:
        importlib.reload(handlers)
    return providers


def _run(type_keys: list[str]):
    from agents.deps import SaplingDeps

    briefs = [
        writer.slot_brief(slot=i, type_key=key, type_name=key, concept="Meiosis",
                          difficulty="medium", payload_shape="{}", key_shape="{}")
        for i, key in enumerate(type_keys)
    ]
    agent = writer.build_agent()
    return asyncio.run(agent.run(
        writer.batch_message(briefs),
        deps=SaplingDeps(user_id="u1", course_id=None, supabase=None, request_id="r1"),
    )).output


def test_the_handler_returns_one_item_per_slot(function_mode):
    output = _run(["mc", "sort", "calc", "explain"])
    assert [i.slot for i in output.items] == [0, 1, 2, 3]


def test_the_handler_returns_the_type_the_slot_asked_for(function_mode):
    """A handler that always returned `mc` would make every journey through
    the other 25 types a journey through `mc`."""
    asked = ["sort", "sequence", "calc", "label"]
    assert [i.type_key for i in _run(asked).items] == asked


@pytest.mark.parametrize(
    "type_key",
    ["mc", "tf", "fill", "short", "sort", "sequence", "calc", "steps",
     "label", "highlight", "why", "passage", "case", "explain"],
)
def test_every_scripted_item_validates_against_its_own_type(function_mode, type_key):
    """The fixtures the handler serves are the SAME ones the grader tests
    use, so a Playwright assertion and a grader test cannot drift apart."""
    item = _run([type_key]).items[0]
    types.validate_item(
        item.type_key, json.loads(item.payload_json), json.loads(item.key_json)
    )


def test_every_scripted_item_carries_three_hints_and_an_explanation(function_mode):
    item = _run(["mc"]).items[0]
    assert len(item.hints) == writer.HINTS_PER_ITEM
    assert item.explanation


def test_the_scripted_items_are_recognisable_in_a_journey(function_mode):
    """Every E2E fixture carries the marker, so a Playwright failure says
    "this came from the function seam" rather than looking like real data."""
    from agents.function_handlers_e2e import E2E_QUIZ_V2_MARKER

    payload = json.loads(_run(["mc"]).items[0].payload_json)
    assert E2E_QUIZ_V2_MARKER in payload["prompt"]


def test_an_unknown_type_falls_back_rather_than_failing_the_batch(function_mode):
    """A journey that asked for a type with no fixture gets a question, not
    a 502: one bad slot must not cost the whole session."""
    output = _run(["not_a_type"])
    assert output.items[0].type_key == "mc"


@pytest.mark.parametrize(
    "slot", ["quiz_v2_relevance", "quiz_v2_profile", "quiz_v2_diagram", "quiz_v2_blueprint",
             "quiz_v2_dialogue", "quiz_v2_title"]
)
def test_every_quiz_v2_slot_has_a_handler(slot, function_mode):
    """Hard rule 8: an unregistered task raises UnregisteredHandlerError in
    the E2E lanes, which is how a missing handler is caught before a student
    meets a live model in a test."""
    import agents.function_handlers_e2e as handlers
    from agents._providers import _FUNCTION_HANDLERS

    assert handlers  # imported for its registrations
    assert slot in _FUNCTION_HANDLERS


def _scripted_diagrams() -> dict:
    from agents import function_handlers_e2e as handlers

    return {
        "meiosis": (handlers.E2E_QUIZ_V2_DIAGRAM, handlers.E2E_QUIZ_V2_DIAGRAM_LABELS),
        "membrane": (handlers.E2E_QUIZ_V2_MEMBRANE, handlers.E2E_QUIZ_V2_MEMBRANE_LABELS),
    }


@pytest.mark.parametrize("name", ["meiosis", "membrane"])
def test_the_scripted_diagram_is_typed_data_not_markup(name):
    """Spec §4.16: the renderer draws React SVG elements from numbers and
    token names. A fixture carrying markup would make the journey prove the
    opposite of what it is for."""
    diagram, _labels = _scripted_diagrams()[name]
    serialised = json.dumps(diagram)
    assert "<" not in serialised
    assert "script" not in serialised.lower()
    for shape in diagram["shapes"]:
        assert shape["kind"] in ("rect", "ellipse", "polygon", "path", "line", "arrow")


@pytest.mark.parametrize("name", ["meiosis", "membrane"])
def test_a_scripted_diagram_is_a_figure_whose_slots_and_labels_agree(name):
    """What the Playwright lane and its screenshots show: real shapes, a
    label per slot, and no slot that carries its own answer to the student."""
    diagram, labels = _scripted_diagrams()[name]
    assert len(diagram["shapes"]) >= 10
    assert len(labels) == len(diagram["slots"])
    assert all("answer" not in slot for slot in diagram["slots"])
    types.validate_item("label", {
        "prompt": "Label it.",
        "concept": {"name": "Meiosis"},
        "source": {"kind": "general"},
        "diagram": {"kind": "generated", "spec": diagram},
        "slots": [{"id": s["id"], "x": s["x"], "y": s["y"]} for s in diagram["slots"]],
        "chips": labels,
        "drawn_by": "ai",
    }, {"slots": {s["id"]: i for i, s in enumerate(diagram["slots"])}})


def _draw(prompt: str) -> dict:
    from agents import function_handlers_e2e as handlers
    from pydantic_ai.messages import ModelRequest, UserPromptPart

    reply = handlers._quiz_v2_diagram_handler(
        [ModelRequest(parts=[UserPromptPart(content=prompt)])], None)
    return json.loads(reply.parts[0].content)


def test_the_scripted_drawer_draws_what_it_was_asked_for():
    """The labels are checked against the curated part list, so one fixed
    diagram would be refused on every concept but its own. The membrane has
    a real figure, any other list a box per part, and a concept with no
    list the meiosis figure."""
    from agents import function_handlers_e2e as handlers
    from agents.quiz_v2_diagram import DrawnDiagram, draw_message
    from services.quiz_v2 import diagram_templates

    membrane = diagram_templates.match("Cell Membrane")
    drawn = _draw(draw_message("Cell Membrane", parts=list(membrane.parts)))
    assert [s["answer"] for s in drawn["slots"]] == handlers.E2E_QUIZ_V2_MEMBRANE_LABELS
    assert [s["answer"].lower() for s in drawn["slots"]] == list(membrane.parts)
    assert len(drawn["shapes"]) == len(handlers.E2E_QUIZ_V2_MEMBRANE["shapes"])

    heart = diagram_templates.match("The heart")
    drawn = _draw(draw_message("The heart", parts=list(heart.parts)))
    assert [s["answer"].lower() for s in drawn["slots"]] == list(heart.parts)
    assert len(drawn["shapes"]) == len(heart.parts)

    assert _draw(draw_message("Sarcomere")) == handlers.E2E_QUIZ_V2_DRAWN
    for prompt in (draw_message("Cell Membrane", parts=list(membrane.parts)),
                   draw_message("The heart", parts=list(heart.parts)),
                   draw_message("Sarcomere")):
        DrawnDiagram.model_validate(_draw(prompt))


def test_the_unit_fixture_carries_the_scripted_meiosis_figure():
    """One definition of "a valid label item": the fixture the graders are
    tested on is drawn from the same constant the lane serves."""
    from agents import function_handlers_e2e as handlers
    from quiz_v2_fixtures import ITEMS

    payload = ITEMS["label"]["payload"]
    assert payload["diagram"] == {"kind": "generated",
                                  "spec": handlers.E2E_QUIZ_V2_DIAGRAM}
    assert payload["chips"][:3] == handlers.E2E_QUIZ_V2_DIAGRAM_LABELS
    assert payload["drawn_by"] == "ai"


def test_the_scripted_diagram_passes_the_geometry_checks():
    """It is served through the same validator a real one is, so a journey
    that renders it has rendered something the product would actually
    serve."""
    from agents.function_handlers_e2e import E2E_QUIZ_V2_DIAGRAM

    payload = {
        "prompt": "Label the stage.",
        "concept": {"name": "Meiosis"},
        "source": {"kind": "general"},
        "diagram": {"kind": "generated", "spec": E2E_QUIZ_V2_DIAGRAM},
        "slots": [{"id": s["id"], "x": s["x"], "y": s["y"]}
                  for s in E2E_QUIZ_V2_DIAGRAM["slots"]],
        "chips": ["Homologous pair", "Spindle fibre", "Centromere", "Nuclear envelope"],
        "drawn_by": "ai",
    }
    types.validate_item("label", payload, {"slots": {"s1": 0, "s2": 1, "s3": 2}})
