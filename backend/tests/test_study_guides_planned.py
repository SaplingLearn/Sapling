"""A guide is written as the outline the New study guide modal planned
(`GuideContent.plan`): `create` plans it on the server and stores it, a
resume writes exactly those sections, in that order, with those tiers and
shares, and an Update or a Regenerate plans again with the new lectures in.
The outline agent only titles the planned sections. A guide with no plan is
outlined by the agent, as before (`test_study_guides_generation.py`).

Runs against the generation suite's in-memory world, with the writer
scripted (or, once, the function-mode seam the E2E lanes use).
"""
from __future__ import annotations

from models.study_guide import GuideContent, PlanSection, Section
from services.encryption import encrypt_json
from services.study_guides import plan, prompts
from services.study_guides.signals import QuizMistake
from tests.test_study_guides_generation import (  # noqa: F401  (fixtures)
    MADE_AT,
    OFFERING,
    Script,
    _follow,
    _outline,
    _planned,
    _check,
    _prose,
    _written_guide,
    function_mode,
    run,
    world,
)

#: The modal's plan for doc-1's three concepts at the world's skills, with
#: history on: weakest first is not the order, the materials' order is.
PLAN = [
    PlanSection(title="Recursion", tier="struggling", weight=56),
    PlanSection(title="Control Flow", tier="learning", weight=33),
    PlanSection(title="Variables and Types", tier="mastered", weight=11),
]


def _planned_guide(world, sections: list[PlanSection] | None = PLAN, **over) -> None:  # noqa: F811
    """A new guide as `create` leaves it now: nothing written, its plan stored."""
    content = GuideContent(title="Midterm 1", scope_label="Midterm 1", plan=sections)
    stored = {**content.model_dump(mode="json"),
              "plan": None if sections is None else [s.model_dump() for s in sections]}
    world.guide(content=encrypt_json(stored), **over)


def _rows(content: GuideContent) -> list[tuple]:
    return [(s.title, s.concept, s.tier, s.weight) for s in content.sections]


# ── The plan the modal shows is the one the guide is written as ──────────────


def test_the_plan_create_stores_is_the_one_the_modal_shows(world):  # noqa: F811
    """`plan.aplanned` is the one function behind both: the modal's `aplan`
    and `create`. Here: doc-1's concepts at the world's skills."""
    world.plan_concepts = True
    sections = run(plan.aplanned("me", "course-cs", OFFERING, ["doc-1"], depth="standard", use_history=True))
    assert sections == PLAN
    assert plan.minutes(sections, "standard") == 15


def test_a_resume_writes_exactly_the_planned_sections_in_order(world, monkeypatch):  # noqa: F811
    _planned_guide(world)
    # The agent answers out of order, with a concept of its own and one too many.
    script = Script(monkeypatch, outline=_outline(
        _planned("Types and values", "Variables and Types"),
        _planned("Recursion, step by step", "Recursion"),
        _planned("Loops", None),
        _planned("An extra section", "Recursion"),
    ))

    events, _ = run(_follow(world))

    assert events[-1].type == "done"
    content = world.content()
    # The plan's concepts, order, tiers and shares; the agent's titles by the
    # concept each names, and its section naming none for the one left over.
    assert _rows(content) == [
        ("Recursion, step by step", "Recursion", "struggling", 56),
        ("Loops", "Control Flow", "learning", 33),
        ("Types and values", "Variables and Types", "mastered", 11),
    ]
    assert [s.id for s in content.sections] == ["s1", "s2", "s3"]
    assert content.plan == PLAN
    assert script.written == ["Recursion, step by step", "Loops", "Types and values"]
    (call,) = script.outline_calls
    assert call["planned"] == PLAN and (call["low"], call["high"]) == (3, 3)


def test_a_planned_section_the_agent_left_out_is_still_written(world, monkeypatch):  # noqa: F811
    _planned_guide(world)
    Script(monkeypatch, outline=_outline(_planned("Recursion")))

    run(_follow(world))

    content = world.content()
    assert [(s.title, s.one_line, s.status) for s in content.sections] == [
        ("Recursion", "Recursion in one line.", "written"),
        ("Control Flow", "", "written"),
        ("Variables and Types", "", "written"),
    ]


def test_a_planned_concept_the_tree_does_not_have_is_written_with_no_tree_concept(
    world, monkeypatch,  # noqa: F811
):
    _planned_guide(world, [PlanSection(title="Linked Lists", tier="unexplored", weight=60),
                           PlanSection(title="recursion", tier="struggling", weight=40)])
    Script(monkeypatch, outline=_outline(_planned("Linked lists"), _planned("Recursion")))

    run(_follow(world))

    # The tree's own spelling where it has the concept; none where it has not.
    assert _rows(world.content()) == [
        ("Linked lists", None, "unexplored", 60), ("Recursion", "Recursion", "struggling", 40)]


def test_the_status_counts_the_planned_sections(world, function_mode):  # noqa: F811
    """Through the E2E handler: its scripted outline titles the plan's
    sections, and the progress counts the plan's, not the depth's five."""
    _planned_guide(world, [PlanSection(title="Recursion", tier="struggling", weight=62),
                           PlanSection(title="Control Flow", tier="learning", weight=38)])

    events, _ = run(_follow(world))

    statuses = [(e.message, e.data) for e in events if e.type == "status"]
    assert statuses[:3] == [
        ("Reading your 1 material", {"step": 1, "total": 5}),
        ("Planning the outline", {"step": 2, "total": 5}),
        ("Outline ready. Writing section 1 of 2", {"step": 3, "total": 5}),
    ]
    assert _rows(world.content()) == [
        ("Recursion", "Recursion", "struggling", 62), ("Control flow", "Control Flow", "learning", 38)]


def test_a_guide_with_no_plan_or_an_empty_one_is_outlined_by_the_agent(world, monkeypatch):  # noqa: F811
    for sections in (None, []):
        _planned_guide(world, sections, guide_id=f"g-{sections}")
        script = Script(monkeypatch, outline=_outline(_planned("One"), _planned("Two")))
        run(_follow(world, guide_id=f"g-{sections}"))
        (call,) = script.outline_calls
        assert call["planned"] is None and (call["low"], call["high"]) == (3, 5)
        content = world.content(f"g-{sections}")
        assert [s.title for s in content.sections] == ["One", "Two"] and content.plan is None


# ── Update and Regenerate plan again ─────────────────────────────────────────


def _with_new_lecture(world) -> None:  # noqa: F811
    world.documents["doc-2"] = ("lecture-9.pdf", "Pointers hold addresses.", ["Pointers"])
    world.lectures = [{"id": "doc-2", "offering_id": OFFERING, "created_at": "2026-11-05T00:00:00+00:00"}]
    world.plan_concepts = True


def test_a_regenerate_plans_again_with_the_new_lectures_and_todays_skills(world, monkeypatch):  # noqa: F811
    old = _written_guide()
    world.guide(status="ready", generated_at=MADE_AT, content=encrypt_json(old.model_dump(mode="json")))
    _with_new_lecture(world)
    world.scores["Recursion"] = 0.9  # mastered since the guide was made
    script = Script(monkeypatch, outline=_outline(*(_planned(f"T{n}") for n in range(4))))

    run(_follow(world, "regenerate"))

    (call,) = script.outline_calls
    expected = plan.plan_sections(
        ["Recursion", "Control Flow", "Variables and Types", "Pointers"], world.scores,
        depth="standard", use_history=True)
    assert call["planned"] == expected
    assert [s.title for s in expected] == ["Recursion", "Control Flow", "Variables and Types", "Pointers"]
    content = world.content()
    assert content.plan == expected
    assert [(s.concept, s.tier, s.weight) for s in content.sections] == [
        (None if e.title == "Pointers" else e.title, e.tier, e.weight) for e in expected]


def test_a_guide_on_a_topic_stays_on_it_when_it_is_written_again(world, monkeypatch):  # noqa: F811
    """#1032: a plan would bring back every concept of its materials."""
    old = _written_guide()
    stored = {**old.model_dump(mode="json"), "scope_label": "Recursion", "topic": "Recursion"}
    world.guide(status="ready", generated_at=MADE_AT, scope_kind="course", exam_id=None, content=encrypt_json(stored))
    _with_new_lecture(world)
    script = Script(monkeypatch, outline=_outline(_planned("Base cases"), _planned("The call stack"), _planned("Unwinding")))

    run(_follow(world, "regenerate"))

    (call,) = script.outline_calls
    assert call["planned"] is None and (call["low"], call["high"]) == (3, 5)
    content = world.content()
    assert (content.topic, content.scope_label, content.plan) == ("Recursion", "Recursion", None)


def test_an_update_keeps_a_section_only_for_the_concept_it_teaches(world, monkeypatch):  # noqa: F811
    old = _written_guide()  # s1 Recursion, s2 Control Flow, both written
    stored = {**old.model_dump(mode="json"), "plan": [
        {"title": "Recursion", "tier": "learning", "weight": 50},
        {"title": "Control Flow", "tier": "learning", "weight": 50}]}
    world.guide(status="ready", generated_at=MADE_AT, content=encrypt_json(stored), read_sections=["s1", "s2"])
    world.documents["doc-1"] = ("recursion.pdf", "A recursive function calls itself.", ["Recursion", "Control Flow"])
    _with_new_lecture(world)
    script = Script(monkeypatch, outline=_outline(
        _planned("Recursion", keep_id="s1"),       # same concept: kept
        _planned("Control flow"),                  # rewritten with the new material
        _planned("Pointers", keep_id="s2"),        # another concept's section: not kept
    ))

    run(_follow(world, "update"))

    (call,) = script.outline_calls
    # The current outline names the concept each section was planned for.
    assert [(s.id, s.concept) for s in call["current"]] == [("s1", "Recursion"), ("s2", "Control Flow")]
    content = world.content()
    kept, flow, pointers = content.sections
    assert kept.id == "s1" and kept.items == old.sections[0].items
    assert (flow.id, pointers.id) == ("s3", "s4")
    assert [s.title for s in content.plan] == ["Recursion", "Control Flow", "Pointers"]
    assert [(s.tier, s.weight) for s in content.sections] == [(p.tier, p.weight) for p in content.plan]
    assert script.written == ["Control flow", "Pointers"]
    assert world.stored()["read_sections"] == ["s1"]


def test_an_update_past_the_depth_keeps_every_written_section(world, monkeypatch):  # noqa: F811
    """A cram guide (three sections) gains a lecture with a fourth concept:
    the plan makes room for it AND the three written sections, so none of
    them (or its read mark and answers) is dropped for the new one."""
    sections = [
        Section(id=f"s{n}", title=entry.title, concept=entry.title, tier=entry.tier,
                weight=entry.weight, one_line=f"{entry.title} in one line.", status="written",
                items=[_prose(f"s{n}", f"About {entry.title}."), _check(f"s{n}", entry.title)])
        for n, entry in enumerate(PLAN, 1)
    ]
    old = GuideContent(title="Cram", deck="Three.", takeaways=["One.", "Two.", "Three."],
                       sections=sections, scope_label="Midterm 1")
    stored = {**old.model_dump(mode="json"), "plan": [s.model_dump() for s in PLAN]}
    world.guide(status="ready", generated_at=MADE_AT, depth="cram", content=encrypt_json(stored),
                read_sections=["s1", "s2", "s3"])
    _with_new_lecture(world)
    script = Script(monkeypatch, outline=_outline(
        _planned("Recursion", keep_id="s1"), _planned("Control Flow", keep_id="s2"),
        _planned("Variables and Types", keep_id="s3"), _planned("Pointers")))

    run(_follow(world, "update"))

    (call,) = script.outline_calls
    assert [s.title for s in call["planned"]] == [
        "Recursion", "Control Flow", "Variables and Types", "Pointers"]
    content = world.content()
    assert [s.id for s in content.sections] == ["s1", "s2", "s3", "s4"]
    assert [s.items for s in content.sections[:3]] == [s.items for s in old.sections]
    assert script.written == ["Pointers"]
    assert world.stored()["read_sections"] == ["s1", "s2", "s3"]


def test_the_outline_titles_a_planned_section_by_its_concept_first(world, monkeypatch):  # noqa: F811
    """The agent dropped Control Flow and moved Variables up: each title
    still lands on its own concept, and the dropped one keeps the concept's
    name rather than borrowing its neighbour's."""
    _planned_guide(world)
    Script(monkeypatch, outline=_outline(
        _planned("Recursion, step by step", "Recursion"),
        _planned("Types and values", "Variables and Types")))

    run(_follow(world))

    assert [(s.title, s.concept, s.one_line) for s in world.content().sections] == [
        ("Recursion, step by step", "Recursion", "Recursion, step by step in one line."),
        ("Control Flow", "Control Flow", ""),
        ("Types and values", "Variables and Types", "Types and values in one line."),
    ]


def test_an_update_keeps_a_section_the_agent_moved(world, monkeypatch):  # noqa: F811
    """Matched by concept, a keep_id at a shifted position still keeps its
    written section instead of rewriting it."""
    old = _written_guide()  # s1 Recursion, s2 Control Flow, both written
    stored = {**old.model_dump(mode="json"), "plan": [
        {"title": "Recursion", "tier": "learning", "weight": 50},
        {"title": "Control Flow", "tier": "learning", "weight": 50}]}
    world.guide(status="ready", generated_at=MADE_AT, content=encrypt_json(stored), read_sections=["s1", "s2"])
    world.documents["doc-1"] = ("recursion.pdf", "A recursive function calls itself.", ["Recursion", "Control Flow"])
    _with_new_lecture(world)
    script = Script(monkeypatch, outline=_outline(
        _planned("Control flow", "Control Flow", keep_id="s2"),   # out of order
        _planned("Recursion", "Recursion", keep_id="s1"),
        _planned("Pointers", "Pointers"),
    ))

    run(_follow(world, "update"))

    assert [s.id for s in world.content().sections] == ["s1", "s2", "s3"]
    assert script.written == ["Pointers"]
    assert world.stored()["read_sections"] == ["s1", "s2"]


def test_an_update_whose_plan_cannot_be_read_is_outlined_by_the_agent(world, monkeypatch):  # noqa: F811
    old = _written_guide()
    world.guide(status="ready", generated_at=MADE_AT, content=encrypt_json(old.model_dump(mode="json")))
    _with_new_lecture(world)

    async def down(*args, **kwargs):
        raise RuntimeError("documents unreadable")

    monkeypatch.setattr(plan, "aload_concepts", down)
    script = Script(monkeypatch, outline=_outline(_planned("Recursion", keep_id="s1"), _planned("Pointers")))

    events, _ = run(_follow(world, "update"))

    assert events[-1].type == "done"
    assert script.outline_calls[0]["planned"] is None
    assert world.content().plan is None


# ── Every choice in the modal reaches the writers ───────────────────────────


def test_every_modal_choice_reaches_the_brief_both_writers_read(world, monkeypatch):  # noqa: F811
    world.due_date = "2026-12-14"
    world.mistakes = [QuizMistake(id="m1", concept="Recursion", text="Forgets the base case")]
    _planned_guide(world, PLAN, goal="review", depth="deep", scope_kind="exam", exam_id="exam-1",
                   use_history=True, material_ids=["doc-1"])
    script = Script(monkeypatch, outline=_outline(*(_planned(p.title) for p in PLAN)))
    briefs = []
    real_section = script.awrite_section

    async def section(brief, content, s, *, deps, beat):
        briefs.append(brief)
        return await real_section(brief, content, s, deps=deps, beat=beat)

    monkeypatch.setattr("services.study_guides.writer.awrite_section", section)

    run(_follow(world))

    outline_brief = script.outline_calls[0]["brief"]
    for brief in (outline_brief, *briefs):
        # what it is for, and its due date
        assert (brief.scope_kind, brief.scope_label, brief.due_date) == ("exam", "Midterm 1", "2026-12-14")
        # the goal and the depth
        assert (brief.goal, brief.depth) == ("review", "deep")
        # the chosen materials
        assert [s.source.id for s in brief.sources] == ["document:doc-1"]
        # the history switch: mastery and quiz mistakes
        assert brief.tiers["Recursion"] == "struggling" and [m.id for m in brief.mistakes] == ["m1"]
    message = prompts.outline_message(outline_brief, low=3, high=3, planned=PLAN)
    assert "SCOPE: Midterm 1 (an exam), due 2026-12-14" in message
    assert "GOAL: review" in message and "DEPTH: deep" in message
    assert "1. concept: Recursion | how well the student knows it: struggling | share: 56%" in message
    assert "SECTIONS:" not in message.replace("PLANNED SECTIONS:", "")


def test_without_history_the_writers_read_no_mastery_and_no_mistakes(world, monkeypatch):  # noqa: F811
    world.mistakes = [QuizMistake(id="m1", concept="Recursion", text="Forgets the base case")]
    even = plan.plan_sections([p.title for p in PLAN], {}, depth="standard", use_history=False)
    _planned_guide(world, even, use_history=False)
    script = Script(monkeypatch, outline=_outline(*(_planned(p.title) for p in PLAN)))

    run(_follow(world))

    brief = script.outline_calls[0]["brief"]
    assert brief.tiers == {} and brief.mistakes == []
    assert [(s.tier, s.weight) for s in world.content().sections] == [
        ("unexplored", 34), ("unexplored", 33), ("unexplored", 33)]
    message = prompts.outline_message(brief, low=3, high=3, planned=even)
    assert "how well the student knows it" not in message
