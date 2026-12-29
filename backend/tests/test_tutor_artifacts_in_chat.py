"""The Tutor makes artifacts when asked in a chat (docs/design/tutor-artifacts-in-chat.md).

Three layers:

- the registry (services/tutor_artifacts/components.py): a fixed set of
  components, each a typed config and an existing maker;
- the choice and the make (services/tutor_artifacts/chat.py): the word gate,
  the `artifact_request` chooser on a FunctionModel, and `respond` over an
  in-memory PostgREST stand-in (asked or not, ambiguous, unknown kind,
  rate-limited, refused, a maker that fails);
- the turn (services/loop/teach.py + runner.py), through the real loop
  routes: the JSON answer and the SSE stream carry the artifact, and a broken
  artifact step never fails the turn.
"""
from __future__ import annotations

import dataclasses
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest
from pydantic import ValidationError
from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel

from agents.artifact_request import MESSAGE_HEADER, ArtifactAsk, artifact_request_agent, student_message
from models.study_guide import GuideOptions, MaterialOption, ScopeOption
from models.tutor_artifact import BODIES, CHAT_KINDS, KINDS, REF_KINDS, FlashcardsRef, GuideRef, PracticeRef
from services import encryption, grounding, integrity_guard
from services.llm_budget import LLMBudgetExceeded
from services.prompt_safety import UNTRUSTED_BEGIN_PREFIX
from services.study_guides import GuideInvalid, GuideRateLimited
from services.tutor_artifacts import chat, components, guides, references, store
from services.tutor_artifacts import kinds as artifact_kinds
from services.tutor_artifacts.chat import Ask, ChatArtifact
from services.tutor_artifacts.errors import TutorArtifactError
from tests import test_learn_loop_routes as _routes
from tests.split_patches import patch_loop
from tests.test_tutor_artifacts import FakeDB, StubGuard

gate_on, no_rate_limit, seams = _routes.gate_on, _routes.no_rate_limit, _routes.seams
client = _routes.client
ME, COURSE, SESSION = "user_chat_art", "course-cs", "ses-1"
NODES = {"n-rec": "Recursion", "n-stack": "Stacks", "n-ll": "Linked Lists"}


# ── the registry ────────────────────────────────────────────────────────────


def test_the_registry_is_the_closed_list_the_chooser_picks_from():
    assert list(components.REGISTRY) == ["sheet", "example", "trace", "diagram", "flashcards", "practice", "guide"]
    assert set(components.REGISTRY) == set(CHAT_KINDS)
    for kind in KINDS:  # the lesson components store the writer's bodies
        assert components.REGISTRY[kind].config is BODIES[kind] and components.REGISTRY[kind].make is not None
    assert components.REGISTRY["flashcards"].config is FlashcardsRef
    assert components.REGISTRY["practice"].config is PracticeRef and components.REGISTRY["practice"].needs_concept
    guide = components.REGISTRY["guide"]
    assert guide.config is GuideRef and not guide.needs_topic  # Study's own maker, for the course or an exam
    assert all(c.label and c.asks and callable(c.make) for c in components.REGISTRY.values())
    assert set(artifact_kinds.STORED) == set(KINDS) | set(REF_KINDS) and "guide" in artifact_kinds.STORED


def test_a_hidden_feature_takes_its_component_away(monkeypatch):
    on = {"hide_study"}
    monkeypatch.setattr("services.feature_flags.flag_on", lambda key, uid: key in on)
    kinds = [c.kind for c in components.available(ME)]
    assert "flashcards" not in kinds and "guide" not in kinds and "practice" in kinds
    on = {"hide_quiz"}
    assert "practice" not in [c.kind for c in components.available(ME)]

    def broken(key, uid):
        raise RuntimeError("flags down")

    monkeypatch.setattr("services.feature_flags.flag_on", broken)
    assert [c.kind for c in components.available(ME)] == list(components.REGISTRY)  # unreadable hides nothing


def test_the_reference_configs_are_bounded():
    with pytest.raises(ValidationError):
        PracticeRef(concept_ids=[])
    assert len(PracticeRef(concept_ids=[f"n{i}" for i in range(9)]).concept_ids) == 4  # clipped, not refused
    with pytest.raises(ValidationError):
        FlashcardsRef(topic="", count=3)


def test_a_row_of_a_kind_outside_the_table_is_refused(monkeypatch):
    fake = FakeDB()
    monkeypatch.setattr(store, "table", fake.table)
    with pytest.raises(TutorArtifactError) as err:
        store.create(ME, course_id=COURSE, session_id=None, kind="map", title="t", topic="t", content={})
    assert err.value.status == 422 and fake.rows["tutor_artifacts"] == []


# ── the chooser ─────────────────────────────────────────────────────────────


#: Natural asks the gate must let through to the chooser (high recall: the
#: chooser decides). The first four made nothing in a real-model run and the
#: tutor then refused ("I can't work a problem for you here").
GATE_ASKS = [
    "could you solve a bitwise operators problem for me so I can see how it goes?",
    "work through an example of converting -37 into 8-bit two's complement for me",
    "could you put together a one-page summary of two's complement for me to review?",
    "can you show me visually how binary numbers count up from 0 to 7?",
    "make me a cheat sheet on recursion",
    "flashcards for linked lists",
    "walk me through how merge sort runs",
    "quiz me on stacks",
    "Can I get a diagram of a queue?",
    "show me an example of a left shift",
    "can you do an example with 13?",
    "visualize how a stack grows",
    "picture the bits for me",
    "sketch the call tree",
    "draw the queue after each enqueue",
    "a summary of the shifts please",
    "put together something on XOR",
    "one page on two's complement",
    "test me on binary numbers",
    "quiz me",
    "drill me on the bitwise operators",
    "walk me through converting 12 to binary",
    "ugh I keep blanking on the shifts lol. could you give me something to drill myself with?",
]
#: Plain teaching questions: an ordinary turn, no chooser run.
GATE_QUESTIONS = [
    "what is two's complement?",
    "why does flip-and-add-one work?",
    "what is recursion?",
    "why does the base case stop it?",
    "how do I convert 13 to binary?",
    "what does XOR do?",
    "I don't get why the top bit is negative",
    "is 1011 equal to 11?",
    "can you explain how a left shift works?",
    "what's the difference between AND and OR?",
    "I think the answer is 11111011",
    "ok that helps, thanks",
    "why is the range -128 to 127?",
    "how does overflow happen in 8 bits?",
    "what happens when you shift right by one?",
    "so the leftmost bit is the sign bit?",
    "does that mean negative numbers always start with 1?",
    "",
]


@pytest.mark.parametrize("message", GATE_ASKS)
def test_the_word_gate_lets_natural_asks_reach_the_chooser(message):
    assert chat.might_ask(message) is True


@pytest.mark.parametrize("message", GATE_QUESTIONS)
def test_the_word_gate_keeps_plain_questions_out_of_the_chooser(message):
    assert chat.might_ask(message) is False


def _advertised(asks: str) -> list[str]:
    import re

    return [q for q in re.findall(r'"([^"]+)"', asks) if q]


@pytest.mark.parametrize("kind", list(components.REGISTRY))
def test_every_components_advertised_ask_passes_the_gate(kind):
    quoted = _advertised(components.REGISTRY[kind].asks)
    assert quoted, f"{kind} advertises no ask"
    assert [q for q in quoted if not chat.might_ask(q)] == []


@pytest.mark.parametrize(("topic", "clean"), [
    ("what AND, OR, XOR and the shifts do to bits lol. could you give me something to drill",
     "What AND OR XOR and the"),
    ("converting negative numbers", "Converting Negative Numbers"),
    ("the shifts", "The Shifts"),
    ("  ", ""),
])
def test_a_topic_that_names_no_concept_is_a_short_clean_phrase(topic, clean):
    assert chat.clean_topic(topic) == clean


def test_a_topic_that_names_a_concept_is_its_name():
    nodes = {"n1": "Two's Complement", "n2": "Bitwise Operators"}
    assert chat.resolve_topic("two's complement", nodes) == "Two's Complement"
    assert chat.resolve_topic("bitwise operators and shifts", nodes) == "Bitwise Operators"
    assert chat.resolve_topic("floating point formats in c", nodes) == "Floating Point Formats in C"
    assert chat.resolve_topic("", nodes) == "" and chat.resolve_topic(None, nodes) == ""


@pytest.mark.parametrize(("raw", "kind"), [
    ("sheet", "sheet"), ("cheat_sheet", "sheet"), ("Cheat Sheet", "sheet"), ("quiz", "practice"),
    ("worked-example", "example"), ("step-through", "trace"), ("flashcard", "flashcards"),
    ("poster", None), (None, None), (3, None),
])
def test_a_kind_word_maps_onto_the_closed_list_or_nothing(raw, kind):
    assert ArtifactAsk(asks=True, kind=raw).kind == kind


def test_choices_keep_only_known_kinds_and_the_topic_is_clipped():
    ask = ArtifactAsk(asks=True, choices=["sheet", "poster", "quiz", "sheet", "deck", "diagram", "example"],
                      topic="x " * 200)
    assert ask.choices == ["sheet", "practice", "flashcards", "diagram"]
    assert len(ask.topic) <= 120


@pytest.fixture
def chooser(monkeypatch):
    """The chooser on a FunctionModel: `answers` are its outputs in order (an
    Exception is raised); `prompts` what it read. The context reads are stubbed."""
    answers: list = []
    prompts: list[str] = []

    def model(messages, info):
        prompts.append(next(p.content for m in messages for p in getattr(m, "parts", [])
                            if getattr(p, "part_kind", "") == "user-prompt"))
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return ModelResponse(parts=[ToolCallPart(tool_name=info.output_tools[0].name, args=answer)])

    monkeypatch.setattr(chat, "record_agent_usage", lambda result, **_: result)
    monkeypatch.setattr(chat, "_last_reply", lambda sid: "A stack keeps the calls in order.")
    monkeypatch.setattr(chat, "_course_nodes", lambda uid, cid: dict(NODES))
    monkeypatch.setattr("services.feature_flags.flag_on", lambda key, uid: key == "hide_study")
    with artifact_request_agent.override(model=FunctionModel(model)):
        yield type("Chooser", (), {"answers": answers, "prompts": prompts})


def test_a_message_that_is_not_gated_runs_no_model(chooser):
    assert chat.decide(ME, COURSE, SESSION, "what is recursion?") is None
    assert chooser.prompts == []


def test_an_ask_names_a_component_and_its_topic(chooser):
    chooser.answers.append({"asks": True, "kind": "sheet", "topic": "recursion", "choices": []})
    ask = chat.decide(ME, COURSE, SESSION, "make me a cheat sheet on recursion", concept_id="n-stack")
    assert ask == Ask(kind="sheet", topic="Recursion", choices=())  # the course concept's name
    prompt = chooser.prompts[0]
    # the components this student may have (Sapling's text), the conversation inside the envelope
    assert "- sheet: Cheat sheet" in prompt and "- flashcards" not in prompt  # hide_study is on
    assert student_message(prompt) == "make me a cheat sheet on recursion"
    head, envelope = prompt.split(UNTRUSTED_BEGIN_PREFIX, 1)
    assert MESSAGE_HEADER not in head and "THE CONVERSATION'S CONCEPT: Stacks" in envelope
    assert "THE COURSE'S CONCEPTS: Linked Lists; Recursion; Stacks" in envelope  # to name the topic by
    assert "A stack keeps the calls in order." in envelope


def test_a_message_the_chooser_says_asks_for_nothing_is_an_ordinary_turn(chooser):
    chooser.answers.append({"asks": False, "kind": None, "topic": "", "choices": []})
    assert chat.decide(ME, COURSE, SESSION, "give me a second, I need to think") is None


def test_an_ask_without_a_kind_and_an_unknown_kind_both_ask_which(chooser):
    chooser.answers.append({"asks": True, "kind": None, "topic": "stacks", "choices": ["sheet", "example"]})
    assert chat.decide(ME, COURSE, SESSION, "make me something for stacks") == Ask(
        kind=None, topic="Stacks", choices=("sheet", "example"))
    chooser.answers.append({"asks": True, "kind": "poster", "topic": "stacks", "choices": []})
    assert chat.decide(ME, COURSE, SESSION, "make me a poster on stacks").kind is None


def test_a_chooser_that_fails_makes_nothing(chooser):
    chooser.answers.append(RuntimeError("provider down"))
    assert chat.decide(ME, COURSE, SESSION, "make me a cheat sheet on recursion") is None


# ── the make ────────────────────────────────────────────────────────────────


@pytest.fixture
def world(monkeypatch):
    """An in-memory course: its concepts, the artifacts table, an integrity
    guard that passes, no flags on and every budget open (`limited` closes them)."""
    fake = FakeDB()
    fake.rows["graph_nodes"] = [{"id": k, "concept_name": v, "user_id": ME, "course_id": COURSE}
                                for k, v in NODES.items()]
    monkeypatch.setattr(store, "table", fake.table)
    monkeypatch.setattr("services.tutor_artifacts.mistakes.table", fake.table)
    monkeypatch.setattr("services.tutor_artifacts.shelf.table", fake.table)
    monkeypatch.setattr("services.tutor_artifacts.shelf.existing_guide_ids",
                        lambda uid, ids: {r["id"] for r in fake.rows["study_guides"] if r["user_id"] == uid} & set(ids))
    fake.guard = StubGuard()
    monkeypatch.setattr(chat.integrity_guard, "open_guard", lambda *a, **k: fake.guard)
    fake.limited: set[str] = set()
    fake.charged: list[str] = []

    def check(key, *, limit, window_sec):
        fake.charged.append(key.split(":")[0])
        return 30 if key.split(":")[0] in fake.limited else None

    monkeypatch.setattr(chat, "check_rate_limit", check)
    monkeypatch.setattr("services.feature_flags.flag_on", lambda key, uid: False)
    return fake


def _with_maker(monkeypatch, kind: str, make):
    entry = dataclasses.replace(components.REGISTRY[kind], make=make)
    monkeypatch.setitem(components.REGISTRY, kind, entry)


def _row(kind="sheet", **over):
    return {"id": "art-1", "course_id": COURSE, "session_id": SESSION, "kind": kind,
            "title": "Recursion cheat sheet", "topic": "recursion", "content": {"takeaways": ["x"]},
            "created_at": "2026-12-05T00:00:00+00:00", **over}


def test_a_made_artifact_is_the_turns_and_the_note_names_only_its_kind(world, monkeypatch):
    seen = []
    _with_maker(monkeypatch, "sheet", lambda req: seen.append(req) or {**_row(), "check_help": None})
    out = chat.respond(ME, COURSE, SESSION, "make me a cheat sheet on recursion", Ask("sheet", "recursion"))
    assert out.payload == {
        "status": "made", "kind": "sheet", "label": "Cheat sheet", "id": "art-1",
        "title": "Recursion cheat sheet", "topic": "recursion",
        "concept": {"node_id": "n-rec", "name": "Recursion"}, "row": _row(),
    }
    assert seen[0].topic == "Recursion" and seen[0].session_id == SESSION and seen[0].concept == ("n-rec", "Recursion")
    assert seen[0].request == "make me a cheat sheet on recursion"  # the writer reads what exactly was asked
    assert "cheat sheet" in out.note and "SAPLING NOTE" in out.note
    assert "never say you can't or won't" in out.note and "every other part of their message" in out.note
    assert "recursion" not in out.note.lower().replace("cheat sheet", "")  # no student or model words
    assert world.charged == ["tutor-artifact"]
    assert world.guard.refused is False


def test_an_open_check_charge_rides_along(world, monkeypatch):
    _with_maker(monkeypatch, "example", lambda req: {**_row("example"), "check_help": {"rung": 4, "checks": 1}})
    out = chat.respond(ME, COURSE, SESSION, "a worked example on recursion", Ask("example", "recursion"))
    assert out.payload["check_help"] == {"rung": 4, "checks": 1}


def test_a_rate_limited_ask_makes_nothing_and_says_so(world, monkeypatch):
    maker = MagicMock()
    _with_maker(monkeypatch, "sheet", maker)
    world.limited.add("tutor-artifact")
    out = chat.respond(ME, COURSE, SESSION, "cheat sheet on recursion", Ask("sheet", "recursion"))
    assert out.payload["status"] == "failed" and out.payload["reason"] == "limited"
    maker.assert_not_called()
    assert "could not make it" in out.note


def test_a_flashcard_ask_is_charged_to_the_flashcard_budget_too(world, monkeypatch):
    maker = MagicMock()
    _with_maker(monkeypatch, "flashcards", maker)
    world.limited.add("flashcard-generate")
    out = chat.respond(ME, COURSE, SESSION, "flashcards for stacks", Ask("flashcards", "stacks"))
    assert out.payload["reason"] == "limited" and world.charged == ["tutor-artifact", "flashcard-generate"]
    maker.assert_not_called()


@pytest.mark.parametrize(("error", "reason"), [
    (RuntimeError("provider down"), "error"),
    (TutorArtifactError(502, "Couldn't make that just now. Try again."), "error"),
    (TutorArtifactError(409, "This course has a full shelf of artifacts."), "full"),
    (TutorArtifactError(409, integrity_guard.WITHHELD_DETAIL), "withheld"),
    (TutorArtifactError(404, "not enrolled"), "not_enrolled"),
    (LLMBudgetExceeded(limit=1, used=1, reset_at=datetime.now(timezone.utc) + timedelta(hours=1)), "budget"),
])
def test_a_maker_that_fails_keeps_the_turn(world, monkeypatch, error, reason):
    def boom(req):
        raise error

    _with_maker(monkeypatch, "sheet", boom)
    out = chat.respond(ME, COURSE, SESSION, "cheat sheet on recursion", Ask("sheet", "recursion"))
    assert out.payload["status"] == "failed" and out.payload["reason"] == reason
    assert out.payload["detail"] and out.note.startswith("[SAPLING NOTE")


def test_a_message_quoting_an_open_check_is_refused_before_any_make(world, monkeypatch):
    maker = MagicMock()
    _with_maker(monkeypatch, "sheet", maker)
    world.guard = StubGuard(refused=True)
    monkeypatch.setattr(chat.integrity_guard, "open_guard", lambda *a, **k: world.guard)
    out = chat.respond(ME, COURSE, SESSION, "cheat sheet on <the check>", Ask("sheet", "x"))
    assert out.payload["reason"] == "refused" and world.charged == []
    maker.assert_not_called()


def test_a_hidden_component_is_not_made(world, monkeypatch):
    monkeypatch.setattr("services.feature_flags.flag_on", lambda key, uid: key == "hide_study")
    assert chat.respond(ME, COURSE, SESSION, "flashcards", Ask("flashcards", "x")).payload["reason"] == "unavailable"
    out = chat.respond(ME, COURSE, SESSION, "make me a study guide", Ask("guide", ""))
    assert out.payload["reason"] == "unavailable"  # a guide is Study's: hidden with it
    assert world.charged == []


def test_an_ask_without_a_kind_asks_which_among_what_they_may_have(world, monkeypatch):
    out = chat.respond(ME, COURSE, SESSION, "make me something", Ask(None, "Stacks", ("sheet", "guide", "practice")))
    assert out.payload == {"status": "ask", "choices": [{"kind": "sheet", "label": "Cheat sheet"},
                                                        {"kind": "guide", "label": "Study guide"},
                                                        {"kind": "practice", "label": "Practice set"}],
                           "topic": "Stacks"}  # what a chip's message names
    assert "cheat sheet, study guide or practice set" in out.note and world.charged == []
    monkeypatch.setattr("services.feature_flags.flag_on", lambda key, uid: key == "hide_study")
    out = chat.respond(ME, COURSE, SESSION, "make me something", Ask(None, ""))
    assert [c["kind"] for c in out.payload["choices"]] == ["sheet", "example"]  # flashcards hidden


def test_a_practice_set_is_a_reference_to_the_concept_and_lists_with_the_session(world):
    out = chat.respond(ME, COURSE, SESSION, "quiz me on stacks", Ask("practice", "stacks"))
    assert out.payload["status"] == "made" and out.payload["concept"] == {"node_id": "n-stack", "name": "Stacks"}
    [stored] = world.rows["tutor_artifacts"]
    assert stored["kind"] == "practice" and stored["session_id"] == SESSION
    bind = encryption.bind("tutor_artifacts", "content", {"id": stored["id"]})
    assert encryption.decrypt_json_column(stored["content"], bind=bind) == {"concept_ids": ["n-stack"],
                                                                            "concept_name": "Stacks",
                                                                            "attempt_id": None}
    assert "in the chat right under your reply" in out.note  # taken in the chat (its places name `chat`)
    [listed] = store.list_artifacts(ME, COURSE)
    assert listed["kind"] == "practice" and listed["title"] == "Practice: Stacks"
    assert out.payload["row"]["id"] == listed["id"]


_OPTIONS = GuideOptions(
    scopes=[
        ScopeOption(kind="course", id=None, title="Whole course", due_date=None, suggested_material_ids=["d1", "d2"]),
        ScopeOption(kind="exam", id="ex-2", title="Midterm 2", due_date="2026-12-20", suggested_material_ids=["d2"]),
    ],
    materials=[MaterialOption(id=d, file_name=f"{d}.pdf", category="lecture_notes", created_at="2026-12-01") for d in ("d1", "d2")],
)


def _said(*passages, failed=False, **notes) -> grounding.Grounding:
    """d1 is on arrays and d2 on recursion, by their notes; `passages` are (doc, text, similarity)."""
    docs = notes or {"d1": "Arrays", "d2": "Recursion"}
    return grounding.Grounding(
        sources=tuple(grounding.SourceDoc(id=d, file_name=f"{d}.pdf", label="", body=n, notes=((n, ""),))
                      for d, n in docs.items()),
        passages=tuple(grounding.Passage(id=f"c{i}", text=text, doc_id=doc, similarity=sim)
                       for i, (doc, text, sim) in enumerate(passages)),
        diagnostics=grounding.Diagnostics(passages_failed=failed, passages_skipped=not passages and not failed),
    )


_SAID = _said()


@pytest.fixture
def study(monkeypatch):
    """Study's own maker, stood in: what it was asked to create, or what it raises."""
    seen: dict = {"made": [], "raise": None, "topics": [], "specs": [], "said": _SAID}

    async def options(user_id, course_id, semester):
        assert (user_id, course_id, semester) == (ME, COURSE, None)
        return _OPTIONS

    async def create(user_id, request, *, topic=""):
        if seen["raise"]:
            raise seen["raise"]
        seen["made"].append(request)
        seen["topics"].append(topic)
        return "guide-1"

    async def gathered(user_id, course_id, spec):
        """What each document says on the topic, as the grounding base reads it."""
        seen["specs"].append(spec)
        return seen["said"]

    class Courses:
        async def aselect(self, columns, filters=None, limit=None):
            assert filters == {"id": f"eq.{COURSE}"}
            return [{"course_name": "Introduction to Algorithms", "course_code": "CAS CS 330"}]

    monkeypatch.setattr(guides, "aget_options", options)
    monkeypatch.setattr(guides, "acreate_guide", create)
    monkeypatch.setattr(guides.grounding, "agather", gathered)
    monkeypatch.setattr(guides, "table", lambda name: Courses())
    return seen


def test_a_study_guide_is_made_by_studys_own_maker_and_stored_as_a_reference(world, study):
    out = chat.respond(ME, COURSE, SESSION, "make me a study guide", Ask("guide", ""))
    assert out.payload["status"] == "made" and out.payload["kind"] == "guide" and out.payload["concept"] is None
    [request] = study["made"]  # the modal's whole-course choice, with the materials it pre-selects
    assert (request.course_id, request.scope_kind, request.scope_id, request.material_ids) == (COURSE, "course", None, ["d1", "d2"])
    [stored] = world.rows["tutor_artifacts"]
    assert stored["kind"] == "guide" and stored["session_id"] == SESSION
    bind = encryption.bind("tutor_artifacts", "content", {"id": stored["id"]})
    assert encryption.decrypt_json_column(stored["content"], bind=bind) == {"guide_id": "guide-1"}
    assert world.charged == ["tutor-artifact"]  # Study's create limit is its maker's own
    assert "study guide" in out.note and "whole course" not in out.note
    assert study["topics"] == [""] and study["specs"] == []
    # asked in a chat on a concept, it is still the course's guide: the student named no topic
    out = chat.respond(ME, COURSE, SESSION, "make me a study guide", Ask("guide", ""), concept_id="n-stack")
    assert out.payload["title"] == "Study guide" and study["topics"] == ["", ""]


def test_a_study_guide_for_an_exam_is_for_that_exam(world, study):
    out = chat.respond(ME, COURSE, SESSION, "a study guide for midterm 2", Ask("guide", "Midterm 2"))
    [request] = study["made"]
    assert (request.scope_kind, request.scope_id, request.material_ids) == ("exam", "ex-2", ["d2"])
    assert out.payload["title"] == "Study guide: Midterm 2"
    assert study["topics"] == [""] and study["specs"] == []


def test_a_title_is_an_exam_only_when_the_topic_means_one():
    homework = ScopeOption(kind="assignment", id="hw-3", title="Homework 3: Recursion", due_date=None,
                           suggested_material_ids=[])
    options = GuideOptions(scopes=[*_OPTIONS.scopes, homework], materials=[])
    picked = {t: getattr(guides.pick_scope(options, t), "id", None)
              for t in ("Midterm 2", "homework 3", "Homework 3: Recursion", "recursion", "")}
    assert picked == {"Midterm 2": "ex-2", "homework 3": "hw-3", "Homework 3: Recursion": "hw-3",
                      "recursion": None, "": None}


def test_a_study_guide_on_a_topic_is_scoped_to_it(world, study):
    """#1032: it used to be the whole course's guide, the topic thrown away."""
    world.rows["study_guides"] = [{"id": "guide-1", "user_id": ME}]
    out = chat.respond(ME, COURSE, SESSION, "a study guide on recursion", Ask("guide", "Recursion"))
    [request] = study["made"]
    assert (request.scope_kind, request.scope_id, request.material_ids) == ("course", None, ["d2"])
    assert study["topics"] == ["Recursion"]
    assert (out.payload["title"], out.payload["topic"]) == ("Study guide: Recursion", "Recursion")
    [listed] = store.list_artifacts(ME, COURSE)
    assert listed["topic"] == "Recursion"


def test_a_documents_own_passages_can_put_it_on_the_topic(world, study):
    study["said"] = _said(("d1", "Amortized cost of a doubling array.", 0.58), ("d2", "Stack frames.", 0.57))
    chat.respond(ME, COURSE, SESSION, "study guide on amortized cost", Ask("guide", "Amortized Cost"))
    assert study["made"][0].material_ids == ["d1"]
    [spec] = study["specs"]
    assert spec.passages.document_ids == ("d1", "d2") and spec.passages.include_shared is False


def test_a_topic_none_of_the_files_covers_makes_no_guide_and_says_why(world, study):
    study["said"] = _said(("d1", "Arrays hold items in order.", 0.61), ("d2", "Recursion calls itself.", 0.6))
    out = chat.respond(ME, COURSE, SESSION, "study guide on the French Revolution", Ask("guide", "French Revolution"))
    assert out.payload["status"] == "failed" and out.payload["reason"] == "off_topic"
    assert "none of them covers that topic" in out.note and "French" not in out.note
    assert study["made"] == [] and world.rows["tutor_artifacts"] == []


def test_a_read_that_failed_is_not_an_answer_that_nothing_covers_it(world, study):
    study["said"] = _said(failed=True)
    out = chat.respond(ME, COURSE, SESSION, "study guide on graphs", Ask("guide", "Graphs"))
    assert out.payload["reason"] == "error" and study["made"] == []


def test_a_topic_guide_with_no_file_to_read_says_that_instead(world, study, monkeypatch):
    study["said"] = grounding.Grounding()
    out = chat.respond(ME, COURSE, SESSION, "study guide on recursion", Ask("guide", "Recursion"))
    assert out.payload["reason"] == "no_materials"

    async def empty(*_):
        return GuideOptions(scopes=[_OPTIONS.scopes[0]], materials=[])

    monkeypatch.setattr(guides, "aget_options", empty)
    out = chat.respond(ME, COURSE, SESSION, "study guide on recursion", Ask("guide", "Recursion"))
    assert out.payload["reason"] == "no_materials" and study["made"] == []


@pytest.mark.parametrize("topic", ["Final Exam", "Everything", "Algorithms", "CS 330", "cs330"])
def test_the_class_or_an_exam_it_does_not_list_is_the_whole_course_and_says_so(world, study, topic):
    out = chat.respond(ME, COURSE, SESSION, f"a study guide for {topic}", Ask("guide", topic))
    [request] = study["made"]
    assert (request.scope_kind, request.material_ids, study["topics"]) == ("course", ["d1", "d2"], [""])
    assert out.payload["title"] == "Study guide" and "It covers the whole course" in out.note


def test_the_reply_is_told_when_a_lesson_is_not_from_the_course(world, monkeypatch):
    """The student hears which of the two they got, and a topic the course
    does not cover is not shown as made on the concept it was matched to."""
    asked = []

    def make(also):
        def _make(req):
            asked.append(req.asked)
            return {**_row("sheet", topic=req.asked if also else req.topic), "also": also}
        return _make

    ask = Ask("sheet", "Recursion", asked="Quantum Recursion")
    _with_maker(monkeypatch, "sheet", make("general"))
    out = chat.respond(ME, COURSE, SESSION, "cheat sheet on quantum recursion", ask)
    assert "from general knowledge of the subject, not from their course's files" in out.note
    assert out.payload["concept"] is None and "also" not in out.payload["row"] and asked == ["Quantum Recursion"]
    _with_maker(monkeypatch, "sheet", make(None))
    out = chat.respond(ME, COURSE, SESSION, "cheat sheet on recursion", ask)
    assert "general knowledge" not in out.note and out.payload["concept"]["name"] == "Recursion"


@pytest.mark.parametrize(("raised", "reason"), [
    (GuideInvalid("Choose at least one of this class's materials."), "no_materials"),
    (GuideRateLimited("You have asked for a lot of writing this hour."), "limited"),
])
def test_a_study_guide_study_refuses_is_a_failed_artifact(world, study, raised, reason):
    study["raise"] = raised
    out = chat.respond(ME, COURSE, SESSION, "make me a study guide", Ask("guide", ""))
    assert out.payload["status"] == "failed" and out.payload["reason"] == reason
    assert world.rows["tutor_artifacts"] == []


def _linkable(world, *, user=ME, concept="n-stack"):
    chat.respond(ME, COURSE, SESSION, "quiz me on stacks", Ask("practice", "stacks"))
    world.rows["quiz_attempts"] = [{"id": "att-1", "user_id": user, "concept_node_id": concept}]
    return world.rows["tutor_artifacts"][0]["id"]


def test_a_practice_set_keeps_the_quiz_its_chat_started(world, monkeypatch):
    monkeypatch.setattr(references, "table", world.table)
    aid = _linkable(world)
    row = references.link_practice_attempt(ME, aid, "att-1")
    assert row["content"]["attempt_id"] == "att-1"
    [listed] = store.list_artifacts(ME, COURSE)
    assert listed["content"] == {"concept_ids": ["n-stack"], "concept_name": "Stacks", "attempt_id": "att-1"}
    assert references.link_practice_attempt(ME, aid, "att-1")["content"]["attempt_id"] == "att-1"  # again: no-op
    with pytest.raises(TutorArtifactError) as again:
        references.link_practice_attempt(ME, aid, "att-2")
    assert again.value.status == 409  # one set, one quiz


@pytest.mark.parametrize("attempt", [
    {"user_id": "someone-else", "concept_node_id": "n-stack"},
    {"user_id": ME, "concept_node_id": "n-ll"},  # another concept's quiz
])
def test_only_the_students_own_quiz_on_the_sets_concept_links(world, monkeypatch, attempt):
    monkeypatch.setattr(references, "table", world.table)
    aid = _linkable(world, user=attempt["user_id"], concept=attempt["concept_node_id"])
    with pytest.raises(TutorArtifactError) as refused:
        references.link_practice_attempt(ME, aid, "att-1")
    assert refused.value.status == 404
    with pytest.raises(TutorArtifactError):
        references.link_practice_attempt("someone-else", aid, "att-1")  # not their set


def test_practice_on_this_takes_the_conversations_concept_and_an_unknown_one_asks(world):
    out = chat.respond(ME, COURSE, SESSION, "quiz me on this", Ask("practice", ""), concept_id="n-ll")
    assert out.payload["concept"] == {"node_id": "n-ll", "name": "Linked Lists"}
    out = chat.respond(ME, COURSE, SESSION, "quiz me on dragons", Ask("practice", "dragons"))
    assert out.payload["reason"] == "no_concept" and len(world.rows["tutor_artifacts"]) == 1


def test_a_deck_runs_the_flashcard_path_and_stores_a_reference(world, monkeypatch):
    import services.flashcards as flashcards

    calls = []

    def generate(user_id, **kw):
        calls.append(kw)
        return {"flashcards": [{"id": "c1"}, {"id": "c2"}]}

    monkeypatch.setattr(flashcards, "generate_topic_cards", generate)
    out = chat.respond(ME, COURSE, SESSION, "flashcards for linked lists", Ask("flashcards", "linked lists"))
    assert calls == [{"topic": "Linked Lists", "count": references.FLASHCARDS_PER_DECK,
                      "session_id": SESSION, "course_id": COURSE, "on_topic_only": True}]
    assert out.payload["status"] == "made" and out.payload["title"] == "Linked Lists flashcards"
    [stored] = world.rows["tutor_artifacts"]
    bind = encryption.bind("tutor_artifacts", "content", {"id": stored["id"]})
    assert encryption.decrypt_json_column(stored["content"], bind=bind) == {"topic": "Linked Lists", "count": 2,
                                                                            "card_ids": ["c1", "c2"]}

    from services.flashcards.integrity import IntegrityRefused

    def refused(user_id, **kw):
        raise IntegrityRefused(integrity_guard.REFUSED_DETAIL)

    monkeypatch.setattr(flashcards, "generate_topic_cards", refused)
    assert chat.respond(ME, COURSE, SESSION, "flashcards on x", Ask("flashcards", "x")).payload["reason"] == "refused"


def test_concept_matching():
    nodes = {"a": "Stack", "b": "Stacks and Queues", "c": "Merge Sort", "d": "Binary Search Trees"}
    assert chat.match_concept("stacks", nodes) == ("a", "Stack")
    assert chat.match_concept("how merge sort runs", nodes) == ("c", "Merge Sort")
    assert chat.match_concept("binary search tree", nodes) == ("d", "Binary Search Trees")
    assert chat.match_concept("dragons", nodes) is None and chat.match_concept("", nodes) is None


# ── the turn ────────────────────────────────────────────────────────────────

ASK = Ask("sheet", "recursion")
MADE = ChatArtifact(
    payload={"status": "made", "kind": "sheet", "label": "Cheat sheet", "id": "art-1", "title": "T",
             "topic": "recursion", "concept": None, "row": _row()},
    note="[SAPLING NOTE: made it.]",
)


def _chat(path="/api/learn/loop/chat", message="make me a cheat sheet on recursion"):
    return client.post(path, json={"session_id": "s1", "user_id": "u1", "message": message})


def test_a_json_turn_carries_the_artifact_and_the_tutor_reads_the_note(gate_on, seams):
    seams.store["doc"] = {"phase": "teach", "open_question": True}
    agent, ran = _routes._json_agent("Your cheat sheet is ready.")
    decide, respond = MagicMock(return_value=ASK), MagicMock(return_value=MADE)
    with patch_loop("loop_tutor_agent", agent), patch_loop("decide_artifact", decide), \
            patch_loop("respond_artifact", respond):
        r = _chat()
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["artifact"] == MADE.payload and "Your cheat sheet is ready." in body["reply"]
    assert decide.call_args.args[:4] == ("u1", "c1", "s1", "make me a cheat sheet on recursion")
    note_at, student_at = ran["msg"].find(MADE.note), ran["msg"].find("make me a cheat sheet on recursion")
    assert 0 <= note_at < student_at  # Sapling's note, then the student's words in their envelope
    assert body.get("verdict") is None  # an ask is no reply to the tutor's open question


def test_a_turn_that_asks_for_nothing_carries_no_artifact(gate_on, seams):
    seams.store["doc"] = {"phase": "teach"}
    agent, ran = _routes._json_agent("Recursion calls itself.")
    respond = MagicMock()
    with patch_loop("loop_tutor_agent", agent), patch_loop("decide_artifact", MagicMock(return_value=None)), \
            patch_loop("respond_artifact", respond):
        r = _chat(message="what is recursion?")
    assert r.status_code == 200 and "artifact" not in r.json()
    respond.assert_not_called()
    assert "SAPLING NOTE" not in ran["msg"]


def test_a_broken_artifact_step_never_fails_the_turn(gate_on, seams):
    seams.store["doc"] = {"phase": "teach"}
    agent, _ = _routes._json_agent("Recursion calls itself.")
    with patch_loop("loop_tutor_agent", agent), \
            patch_loop("decide_artifact", MagicMock(side_effect=RuntimeError("db down"))):
        r = _chat()
    assert r.status_code == 200 and "artifact" not in r.json()


def test_a_streamed_turn_sends_the_artifact_before_the_reply_and_in_done(gate_on, seams):
    seams.store["doc"] = {"phase": "teach"}
    with patch_loop("stream_structured_turn", _routes._fake_stream("Here it is. Want a quiz?")), \
            patch_loop("decide_artifact", MagicMock(return_value=ASK)), \
            patch_loop("respond_artifact", MagicMock(return_value=MADE)):
        r = _chat("/api/learn/loop/chat/stream")
    assert r.status_code == 200, r.text
    # the activity trail's rows of the make (`tool`) are tests/test_tutor_activity.py's
    events = [e for e in _routes._sse_events(r.text) if e["type"] != "tool"]
    types = [e["type"] for e in events]
    assert types[:3] == ["progress", "artifact", "phase"] and types[-1] == "done"
    assert events[0]["step"] == "artifact" and events[0]["data"] == {"kind": "sheet", "label": "Cheat sheet"}
    assert events[1]["data"] == MADE.payload
    assert events[-1]["data"]["artifact"] == MADE.payload


def test_a_streamed_ask_that_is_not_made_sends_no_progress(gate_on, seams):
    seams.store["doc"] = {"phase": "teach"}
    which = ChatArtifact(payload={"status": "ask", "choices": [{"kind": "sheet", "label": "Cheat sheet"}]},
                         note="[SAPLING NOTE: ask which.]")
    with patch_loop("stream_structured_turn", _routes._fake_stream("Which one?")), \
            patch_loop("decide_artifact", MagicMock(return_value=Ask(None, ""))), \
            patch_loop("respond_artifact", MagicMock(return_value=which)):
        events = _routes._sse_events(_chat("/api/learn/loop/chat/stream", "make me something").text)
    assert [e["type"] for e in events if e["type"] != "tool"][:2] == ["artifact", "phase"]
    assert events[-1]["data"]["artifact"] == which.payload
    # the trail: the chooser ran, then asked which one
    rows = [(e["data"]["status"], e["data"]["label"]) for e in events if e["type"] == "tool"]
    assert rows == [("running", "Deciding what to make"), ("done", "Asked which one to make")]


def test_a_chat_that_starts_on_an_ask_makes_it_in_its_first_turn(gate_on, seams):
    """The chat's streamed start: the session first, then the artifact (made
    before the reply), and the reply's `done` carries it."""
    from tests.test_tutor_hierarchy import _materializer, _start

    seen: dict = {}
    with patch_loop("decide_artifact", MagicMock(return_value=ASK)), \
            patch_loop("respond_artifact", MagicMock(return_value=MADE)), \
            patch_loop("stream_structured_turn", _routes._fake_stream("Your cheat sheet is ready.")):
        r, _ = _start("/start-session/stream", agent=MagicMock(), materialize=_materializer(seams, seen),
                      message="make me a cheat sheet on recursion")
    assert r.status_code == 200, r.text
    events = [e for e in _routes._sse_events(r.text) if e["type"] != "tool"]
    assert [e["type"] for e in events][:3] == ["session", "progress", "artifact"]
    assert events[0]["data"] == {"session_id": seen["session_id"]}
    assert events[2]["data"] == MADE.payload and events[-1]["data"]["artifact"] == MADE.payload


def test_the_event_vocabulary_has_the_artifact_event():
    from typing import get_args

    from services.agent_events import SaplingEventType

    assert "artifact" in get_args(SaplingEventType)
