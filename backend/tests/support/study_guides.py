"""Shared by the study guide tests: the guide store, the materials and the
generation world (#927).
"""

from __future__ import annotations

import asyncio
import itertools
import sys
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

import agents._providers as providers
from agents._providers import clear_function_handlers, model_for
from agents.study_guide import (
    GuideOutline,
    study_guide_block_agent,
    study_guide_outline_agent,
    study_guide_section_agent,
)
from models.study_guide import (
    CheckBlock,
    CheckOption,
    GUIDE_FORMAT,
    GuideContent,
    MaterialOption,
    Paragraph,
    ProseItem,
    Section,
    Source,
)
from services import academics, events_service, request_limits
from services.encryption import bind, decrypt_json, encrypt_json
from services.study_guides import generation, materials, plan, scopes, signals, store, writer
from services.study_guides.legacy import content_from_topics
from services.study_guides.materials import SourceText
from services.study_guides.signals import QuizMistake
from tests.db_fakes import TWINS


COURSE = "course-cs"
GUIDE = "g1"
MADE_AT = "2026-11-01T00:00:00+00:00"
CONCEPTS = ["Recursion", "Control Flow", "Variables and Types"]


def _opened(row: dict, column: str):
    """A stored study_guides column opened in its own cell (M13 binding)."""
    return decrypt_json(row[column], bind=bind("study_guides", column, row))


def run(coro):
    return asyncio.run(coro)


def _yielding_twins(fake):
    """The table's async verbs, each with a real await in it as a network
    call has, so a cancelled request is cancelled inside them too."""
    for twin, sync in TWINS:
        async def call(*args, _sync=sync, **kwargs):
            await asyncio.sleep(0)
            return getattr(fake, _sync)(*args, **kwargs)
        setattr(fake, twin, call)
    return fake


class World:
    """The student's documents, tree and quiz history, and what the run did
    to the outside: events logged and details built."""

    def __init__(self):
        self.db = FakeGuides()
        self.documents = {
            "doc-1": ("recursion.pdf", "A recursive function calls itself.", CONCEPTS),
        }
        self.lectures: list[dict] = []
        self.scores = {"Recursion": 0.2, "Control Flow": 0.5, "Variables and Types": 0.98}
        self.mistakes: list[QuizMistake] = []
        self.logged: list[dict] = []

    async def aload_sources(self, user_id, offering_id, material_ids):
        assert offering_id == OFFERING
        found = [doc_id for doc_id in self.documents if doc_id in material_ids]
        return [
            SourceText(
                label=f"S{number}",
                source=Source(id=f"document:{doc_id}", name=self.documents[doc_id][0], kind="PDF"),
                concepts=list(self.documents[doc_id][2]),
                text=self.documents[doc_id][1],
            )
            for number, doc_id in enumerate(found, start=1)
        ]

    async def alist_lecture_docs(self, user_id):
        return list(self.lectures)

    async def alist_materials(self, user_id, offering_id):
        return [
            MaterialOption(id=doc_id, file_name=name, category="lecture_notes", created_at=MADE_AT)
            for doc_id, (name, _, _) in self.documents.items()
        ]

    async def askills(self, user_id, course_id):
        assert course_id == COURSE
        return dict(self.scores)

    async def amistakes(self, user_id, course_id, concepts):
        return list(self.mistakes)

    def guide(self, **over) -> dict:
        """A new guide, as `create` leaves it: nothing written yet."""
        fields = dict(
            status="generating", generated_at=None, material_ids=["doc-1"],
            content=encrypt_json(
                GuideContent(title="Midterm 1", scope_label="Midterm 1").model_dump(mode="json")),
        )
        return self.db.add(over.pop("guide_id", GUIDE), **{**fields, **over})

    def stored(self, guide_id: str = GUIDE) -> dict:
        return self.db.stored(guide_id)

    def content(self, guide_id: str = GUIDE) -> GuideContent:
        row = self.stored(guide_id)
        stored = _opened(row, "content")
        if row["format"] == 1:
            return content_from_topics(stored)
        return GuideContent.model_validate(stored)


@pytest.fixture
def world(monkeypatch):
    world = World()
    handle = _yielding_twins(world.db)
    monkeypatch.setattr(store, "table", lambda name: {"study_guides": handle}[name])
    monkeypatch.setattr(materials, "aload_sources", world.aload_sources)
    monkeypatch.setattr(materials, "alist_lecture_docs", world.alist_lecture_docs)
    monkeypatch.setattr(materials, "alist_materials", world.alist_materials)
    monkeypatch.setattr(signals, "askills", world.askills)
    monkeypatch.setattr(signals, "amistakes", world.amistakes)
    # The plan an Update or a Regenerate makes again reads the materials'
    # concepts: none here unless a test names them (`world.plan_concepts`),
    # so these runs outline as a guide with no plan does.
    world.plan_concepts = False

    async def aload_concepts(user_id, offering_id, material_ids):
        assert offering_id == OFFERING
        if not world.plan_concepts:
            return []
        return [name for doc_id in world.documents if doc_id in material_ids
                for name in world.documents[doc_id][2]]

    monkeypatch.setattr(plan, "aload_concepts", aload_concepts)
    monkeypatch.setattr(plan, "askills", world.askills)
    # The real lookup (cached per process), reading one offering row.
    offerings = SimpleNamespace(select=lambda *args, **kwargs: [{"course_id": COURSE}])
    monkeypatch.setattr(academics, "table", lambda name: {"course_offerings": offerings}[name])

    async def guide_scope(user_id, offering_id, kind, assignment_id):
        return scopes.Scope(kind=kind, id=assignment_id, title="Midterm 1", due_date=world.due_date)

    world.due_date = None
    monkeypatch.setattr(scopes, "ascope_of", guide_scope)

    async def abuild_detail(guide):
        # The real one is the serving side's; the run only forwards its dump.
        return SimpleNamespace(model_dump=lambda mode: {
            "id": guide.id, "status": guide.status, "generated_at": guide.generated_at,
        })

    monkeypatch.setattr(generation, "abuild_detail", abuild_detail)
    monkeypatch.setattr(
        events_service, "log_event", lambda name, **kwargs: world.logged.append({"name": name, **kwargs}),
    )

    monkeypatch.setattr(request_limits, "_rate_state", {})
    return world


@pytest.fixture
def function_mode(monkeypatch):
    """The three agents on the function-mode seam, served by the E2E handler."""
    clear_function_handlers()
    monkeypatch.setattr(providers, "_ENV_HANDLERS_LOADED", False)
    sys.modules.pop("agents.function_handlers_e2e", None)
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")
    model = model_for("study_guide")
    with (
        study_guide_outline_agent.override(model=model),
        study_guide_section_agent.override(model=model),
        study_guide_block_agent.override(model=model),
    ):
        yield
    clear_function_handlers()
    sys.modules.pop("agents.function_handlers_e2e", None)


async def _follow(world: World, mode: str = "resume", guide_id: str = GUIDE):
    """Prepare and run to the end. Returns the events, and beside each one
    what the row held when it arrived."""
    prepared = await generation.aprepare_generation(ME, guide_id, mode)
    events, rows = [], []
    async for event in generation.stream_generation(prepared):
        events.append(event)
        rows.append({**world.stored(guide_id), "content": world.content(guide_id)})
    return events, rows


def _prose(section_id: str, text: str = "Written.") -> ProseItem:
    return ProseItem(id=f"{section_id}-i1", paragraphs=[Paragraph(text=text)], summary="Short.")


def _check(section_id: str, concept: str | None = "Recursion") -> CheckBlock:
    return CheckBlock(
        id=f"{section_id}-i2", question="What does factorial(3) return?",
        options=[CheckOption(id="a", text="3"), CheckOption(id="b", text="6"),
                 CheckOption(id="c", text="9")],
        correct_id="b", explain_correct="3 times 2 times 1.", explain_incorrect="Trace the calls.",
        concept=concept,
    )


def _written_guide() -> GuideContent:
    """A finished guide of two sections, each a passage and a check."""
    sections = [
        Section(id=section_id, title=title, concept=concept, tier="learning", weight=50,
                one_line=f"{title} in one line.", status="written",
                items=[_prose(section_id, f"About {title}."), _check(section_id, concept)])
        for section_id, title, concept in (("s1", "Recursion", "Recursion"),
                                           ("s2", "Control flow", "Control Flow"))
    ]
    return GuideContent(
        title="My midterm guide", deck="Two sections.", takeaways=["One.", "Two.", "Three."],
        sections=sections, scope_label="Midterm 1",
        sources=[Source(id="document:doc-1", name="recursion.pdf", kind="PDF")],
    )


def _outline(*sections: dict, title: str = "Planned") -> GuideOutline:
    return GuideOutline(title=title, deck="A deck.", takeaways=["One.", "Two.", "Three."],
                        sections=list(sections))


def _planned(title: str, concept: str | None = None, keep_id: str | None = None) -> dict:
    return {"title": title, "concept": concept, "one_line": f"{title} in one line.",
            "keep_id": keep_id}


class Script:
    """Stands in for `writer`: one outline, and per section title either
    items to return or an exception to raise. Records what it was asked."""

    def __init__(self, monkeypatch, outline=None, sections=None):
        self.outline = outline
        self.sections = sections or {}
        self.outline_calls: list[dict] = []
        self.written: list[str] = []
        #: The source ids each section's writer was offered.
        self.offered: list[list[str]] = []
        #: The passages each section's writer was offered.
        self.passages: list[list] = []
        monkeypatch.setattr(writer, "awrite_outline", self.awrite_outline)
        monkeypatch.setattr(writer, "awrite_section", self.awrite_section)

    async def awrite_outline(self, brief, **kwargs):
        self.outline_calls.append({"brief": brief, **kwargs})
        if isinstance(self.outline, BaseException):
            raise self.outline
        return self.outline

    async def awrite_section(self, brief, content, section, *, deps, beat, passages=()):
        self.written.append(section.title)
        self.offered.append([source.source.id for source in brief.sources])
        self.passages.append(list(passages))
        result = self.sections.get(section.title, "prose")
        if isinstance(result, BaseException):
            raise result
        if result == "prose":
            return [_prose(section.id)]
        return result(section) if callable(result) else result


ME, OTHER = "user_guides_me", "user_guides_other"
OFFERING = "off-cs-f26"


def _content(title: str = "Midterm 1") -> GuideContent:
    check = CheckBlock(
        id="s1-i2",
        question="How many times does the loop run?",
        options=[CheckOption(id="a", text="3"), CheckOption(id="b", text="4"),
                 CheckOption(id="c", text="5")],
        correct_id="b",
        explain_correct="It runs once per value from 0 to 3.",
        explain_incorrect="Count the values the condition lets through.",
        concept="Loops",
    )
    prose = ProseItem(
        id="s1-i1",
        paragraphs=[Paragraph(text="A **while loop** checks its condition first.")],
        summary="A while loop repeats while its condition holds.",
    )
    section = Section(id="s1", title="Loops", concept="Loops", tier="learning", weight=100,
                      one_line="Count the passes.", status="written", items=[prose, check])
    return GuideContent(title=title, deck="Loops, traced by hand.", sections=[section],
                        scope_label=title)


def _matches(row: dict, filters: dict | None) -> bool:
    for col, cond in (filters or {}).items():
        value = row.get(col)
        if cond == "is.null":
            ok = value is None
        elif cond == "not.is.null":
            ok = value is not None
        elif cond.startswith("eq."):
            ok = value is not None and str(value) == cond[3:]
        elif cond.startswith("lt."):
            ok = value is not None and str(value) < cond[3:]
        else:
            raise AssertionError(f"filter {col}={cond} not modelled")
        if not ok:
            return False
    return True


class FakeGuides:
    """The `study_guides` table. `before_update`, when set, runs just before
    every update is applied, to play a concurrent writer."""

    def __init__(self):
        self.rows: list[dict] = []
        self.before_update = None
        self._clock = itertools.count(1)

    def _tick(self) -> str:
        stamp = datetime(2026, 11, 1, tzinfo=timezone.utc) + timedelta(seconds=next(self._clock))
        return stamp.isoformat()

    def add(self, guide_id: str, user_id: str = ME, **over) -> dict:
        now = self._tick()
        row = {
            "id": guide_id, "user_id": user_id, "offering_id": OFFERING, "exam_id": "exam-1",
            "scope_kind": "exam", "goal": "exam_prep", "depth": "standard",
            "use_history": True, "status": "ready", "format": GUIDE_FORMAT,
            "content": encrypt_json(_content().model_dump(mode="json")),
            "previous_content": None, "material_ids": [], "read_sections": [],
            "answers": None, "feedback": None, "saved_at": None, "generating_at": None,
            "generated_at": now, "created_at": now, "updated_at": now,
            **over,
        }
        self.rows.append(row)
        return row

    def stored(self, guide_id: str) -> dict:
        return next(r for r in self.rows if r["id"] == guide_id)

    def select(self, columns="*", filters=None, order=None, limit=None, **_):
        rows = [dict(r) for r in self.rows if _matches(r, filters)]
        for part in reversed((order or "").split(",")):
            if part:
                col, _, direction = part.partition(".")
                rows.sort(key=lambda r: str(r.get(col) or ""), reverse=direction == "desc")
        rows = rows[:limit] if limit else rows
        return [{c: r.get(c) for c in columns.split(",")} for r in rows]

    def insert(self, data):
        now = self._tick()
        row = {"previous_content": None, "read_sections": [], "answers": None, "feedback": None,
               "saved_at": None, "generating_at": None, "created_at": now, "updated_at": now,
               **data}
        self.rows.append(row)
        return [dict(row)]

    def update(self, data, filters, prefer_return_minimal=False):
        if self.before_update is not None:
            self.before_update()
        hit = [r for r in self.rows if _matches(r, filters)]
        for row in hit:
            row.update(data)
            row["updated_at"] = self._tick()
        return [] if prefer_return_minimal else [dict(r) for r in hit]
