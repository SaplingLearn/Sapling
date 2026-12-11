"""Stored bridges (services/graph_mode/bridges.py): what a refresh asks the
agent, what it keeps of the answer, how it replaces the student's rows, and
the read behind the map's `bridges`.

The agent runs for real against a scripted ``FunctionModel`` (its output
schema and local bounds apply); ``concept_bridges`` is an in-memory table
behind the async seam's fakes (tests/db_fakes.py).
"""
from __future__ import annotations

import re
from types import SimpleNamespace

import pytest
from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel

import services.graph_mode as graph_mode
from agents.concept_bridges import MAX_PAIRS, concept_bridges_agent
from services import encryption
from services.graph_mode import bridges
from services.graph_mode import map as map_mod
from services.graph_mode.bridges import BridgeConcept, CourseConcepts
from services.tool_signals import Expect
from tests.db_fakes import fake_table

pytestmark = pytest.mark.usefixtures("no_sync_db_on_loop")

UID, OTHER = "user_bridges", "user_someone_else"
MATH, STATS, CS = "course-math", "course-stats", "course-cs"


# ── fixtures ────────────────────────────────────────────────────────────────


def _node(node_id, name, course, mastery=0.0, **extra):
    return {"id": node_id, "concept_name": name, "name": name, "course_id": course,
            "mastery_score": mastery, "mastery_tier": graph_mode.tier_for(mastery), **extra}


def _root(course, label):
    return {"id": f"subject_root__{course}", "concept_name": label, "course_id": course,
            "mastery_score": 0.0, "mastery_tier": "subject_root", "is_subject_root": True}


def _graph():
    """Two courses that share an idea, and a third with one concept."""
    return {"nodes": [
        _root(MATH, "MA 242 - Linear Algebra"),
        _root(STATS, "CS 506 - Data Science"),
        _root(CS, "CS 111 - Intro to CS"),
        _node("m-eig", "Eigenvalues", MATH, 0.9),
        _node("m-basis", "Basis", MATH, 0.5),
        _node("s-pca", "Principal Components", STATS, 0.2),
        _node("s-var", "Variance", STATS, 0.7),
        _node("c-rec", "Recursion", CS, 0.4),
        _node("loose", "No Course", None, 0.4),
    ], "edges": []}


def _match(row, filters):
    for col, cond in (filters or {}).items():
        op, _, value = cond.partition(".")
        if op == "in":
            wanted = {v.strip('"') for v in value.strip("()").split(",")}
            if str(row.get(col)) not in wanted:
                return False
            continue
        assert op == "eq", f"the fake does not understand {col}={cond}"
        if str(row.get(col)) != value:
            return False
    return True


class Store:
    """`concept_bridges` in memory, behind `table(...)`'s async twins."""

    def __init__(self):
        self.rows: list[dict] = []
        self.ops: list[tuple] = []

    def table(self, name):
        assert name == "concept_bridges"
        handle = fake_table()
        handle.select.side_effect = self._select
        handle.delete.side_effect = self._delete
        handle.upsert.side_effect = self._upsert
        return handle

    def _select(self, columns="*", filters=None, order=None, limit=None, **_):
        self.ops.append(("select", dict(filters or {}), limit))
        rows = sorted((r for r in self.rows if _match(r, filters)), key=lambda r: r["id"])
        if limit:
            rows = rows[:limit]
        if columns == "*":
            return [dict(r) for r in rows]
        return [{c: r.get(c) for c in columns.split(",")} for r in rows]

    def _delete(self, filters):
        self.ops.append(("delete", dict(filters)))
        gone = [r for r in self.rows if _match(r, filters)]
        self.rows = [r for r in self.rows if r not in gone]
        return gone

    def _upsert(self, data, on_conflict="id", **_):
        self.ops.append(("upsert", on_conflict, len(data)))
        keys = on_conflict.split(",")
        for new in data:
            same = [r for r in self.rows if all(r.get(k) == new.get(k) for k in keys)]
            self.rows = [r for r in self.rows if r not in same] + [dict(new)]
        return data

    def of(self, user_id):
        return [r for r in self.rows if r["user_id"] == user_id]


@pytest.fixture
def store(monkeypatch):
    fake = Store()
    monkeypatch.setattr(bridges, "table", fake.table)
    return fake


@pytest.fixture
def v2(monkeypatch):
    """Bound (v2) writes on, so a value's row binding is observable."""
    monkeypatch.setenv("ENCRYPTION_WRITE_V2", "on")


@pytest.fixture
def graph(monkeypatch):
    """The student's graph and the current term; records the semester asked."""
    seen = SimpleNamespace(payload=_graph(), calls=[])

    async def fake_aget_graph(user_id, semester=None, skill=False):
        seen.calls.append((user_id, semester))
        return seen.payload

    monkeypatch.setattr(bridges, "aget_graph", fake_aget_graph)
    monkeypatch.setattr(bridges, "current_term",
                        lambda: {"id": "fall-2026", "label": "Fall 2026"})
    return seen


@pytest.fixture
def usage(monkeypatch):
    recorded = []

    def record(result, **kwargs):
        recorded.append(kwargs)
        return result

    monkeypatch.setattr(bridges, "record_agent_usage", record)
    return recorded


_COURSES = re.compile(r'First course: "([^"]*)".*Second course: "([^"]*)"', re.S)


@pytest.fixture
def agent():
    """Script the model per pair of courses: `answers[(first, second)]` is the
    `pairs` it returns. Records the pairs it was asked about, in order."""
    script = SimpleNamespace(answers={}, asked=[], prompts=[], fail_on=None)

    def model_fn(messages, info):
        text = next(
            part.content for m in reversed(messages) for part in m.parts
            if part.part_kind == "user-prompt"
        )
        key = _COURSES.search(text).groups()
        script.asked.append(key)
        script.prompts.append(text)
        if script.fail_on == key:
            raise RuntimeError("provider down")
        return ModelResponse(parts=[ToolCallPart(
            tool_name=info.output_tools[0].name,
            args={"pairs": script.answers.get(key, [])},
        )])

    with concept_bridges_agent.override(model=FunctionModel(model_fn)):
        yield script


LA, DS, INTRO = "MA 242 - Linear Algebra", "CS 506 - Data Science", "CS 111 - Intro to CS"


def _pair(a, b, why="One idea, two courses.", strength=0.9):
    return {"a": a, "b": b, "why": why, "strength": strength}


def _open(row):
    return encryption.decrypt(row["why"], bind=encryption.bind("concept_bridges", "why", row))


def _seed(store, row_id, a, b, *, user=UID, why="Same idea.", strength=0.8, source="agent"):
    low, high = sorted((a, b))
    row = {"id": row_id, "user_id": user, "a_node_id": low, "b_node_id": high,
           "strength": strength, "source": source, "created_at": "2026-12-01T00:00:00+00:00"}
    row["why"] = encryption.encrypt_if_present(
        why, bind=encryption.bind("concept_bridges", "why", row))
    store.rows.append(row)
    return row


def _course(course_id, *names):
    return CourseConcepts(course_id, course_id, [
        BridgeConcept(id=f"{course_id}:{n}", name=n) for n in names
    ])


def _answer(**fields):
    return SimpleNamespace(**{"why": "Same idea.", "strength": 0.9, **fields})


# ── the agent's answer back to ids (pure) ───────────────────────────────────


def test_names_resolve_exactly_to_the_two_courses_nodes():
    first, second = _course("A", "Eigenvalues", "Basis"), _course("B", "Principal Components")

    out = bridges.resolve_pairs(
        [_answer(a="Eigenvalues", b="Principal Components", strength=0.87654)], first, second)

    assert out == [{"a_node_id": "A:Eigenvalues", "b_node_id": "B:Principal Components",
                    "why": "Same idea.", "strength": 0.8765}]


@pytest.mark.parametrize("a,b", [
    ("eigenvalues", "Principal Components"),        # case differs: not exact
    ("Eigenvalues ", "Principal Components"),       # trailing space: not exact
    ("Eigenvalue", "Principal Components"),         # reworded
    ("Eigenvalues", "Singular Values"),             # invented
    ("", "Principal Components"),
])
def test_a_pair_whose_names_do_not_both_resolve_is_dropped(a, b):
    first, second = _course("A", "Eigenvalues", "Basis"), _course("B", "Principal Components")

    assert bridges.resolve_pairs([_answer(a=a, b=b)], first, second) == []


def test_a_pair_inside_one_course_is_dropped():
    first, second = _course("A", "Eigenvalues", "Basis"), _course("B", "Principal Components")

    assert bridges.resolve_pairs([_answer(a="Eigenvalues", b="Basis")], first, second) == []
    assert bridges.resolve_pairs(
        [_answer(a="Principal Components", b="Principal Components")], first, second) == []


def test_a_pair_answered_the_other_way_round_still_resolves():
    first, second = _course("A", "Eigenvalues"), _course("B", "Principal Components")

    out = bridges.resolve_pairs(
        [_answer(a="Principal Components", b="Eigenvalues")], first, second)

    assert [(r["a_node_id"], r["b_node_id"]) for r in out] == [
        ("A:Eigenvalues", "B:Principal Components")]


def test_the_same_name_in_both_courses_is_two_nodes_not_one():
    first, second = _course("A", "Recursion"), _course("B", "Recursion")

    out = bridges.resolve_pairs([_answer(a="Recursion", b="Recursion")], first, second)

    assert [(r["a_node_id"], r["b_node_id"]) for r in out] == [("A:Recursion", "B:Recursion")]


def test_a_pair_is_kept_once_and_a_blank_why_is_dropped():
    first, second = _course("A", "Eigenvalues", "Basis"), _course("B", "Principal Components")

    out = bridges.resolve_pairs([
        _answer(a="Eigenvalues", b="Principal Components", why="  First.  "),
        _answer(a="Principal Components", b="Eigenvalues", why="Second."),
        _answer(a="Basis", b="Principal Components", why="   "),
    ], first, second)

    assert [r["why"] for r in out] == ["First."]


def test_a_pair_is_stored_smaller_id_first_whichever_course_it_came_from():
    first, second = _course("Z", "Late"), _course("A", "Early")

    [row] = bridges.resolve_pairs([_answer(a="Late", b="Early")], first, second)

    assert (row["a_node_id"], row["b_node_id"]) == ("A:Early", "Z:Late")


# ── what a refresh asks about (pure) ────────────────────────────────────────


def test_courses_are_read_off_the_graph_with_their_labels_and_no_roots():
    courses = bridges.courses_from(_graph()["nodes"])

    assert [(c.course_id, c.label) for c in courses] == [(MATH, LA), (STATS, DS), (CS, INTRO)]
    assert [c.name for c in courses[0].concepts] == ["Basis", "Eigenvalues"]  # name order
    assert [c.id for c in courses[2].concepts] == ["c-rec"]
    assert all("loose" not in [c.id for c in course.concepts] for course in courses)


def test_a_description_is_passed_on_only_where_the_node_has_one():
    nodes = [_node("a", "Alpha", MATH, description="First letter."), _node("b", "Beta", MATH)]

    [course] = bridges.courses_from(nodes)

    assert [(c.name, c.description) for c in course.concepts] == [
        ("Alpha", "First letter."), ("Beta", None)]


def test_a_course_past_the_cap_sends_its_most_mastered_concepts(monkeypatch):
    monkeypatch.setattr(bridges, "MAX_CONCEPTS_PER_COURSE", 2)
    nodes = [_node("a", "Alpha", MATH, 0.1), _node("b", "Beta", MATH, 0.9),
             _node("c", "Gamma", MATH, 0.5)]

    [course] = bridges.courses_from(nodes)

    assert [c.name for c in course.concepts] == ["Beta", "Gamma"]


def test_one_course_has_no_pairs_and_the_pairs_are_capped(monkeypatch):
    assert bridges.course_pairs([_course("A", "x")]) == []
    assert bridges.course_pairs([]) == []

    five = [_course(c, "x") for c in "ABCDE"]
    assert len(bridges.course_pairs(five)) == 10 == bridges.MAX_COURSE_PAIRS

    monkeypatch.setattr(bridges, "MAX_COURSE_PAIRS", 3)
    kept = bridges.course_pairs(five)
    assert [(a.course_id, b.course_id) for a, b in kept] == [("A", "B"), ("A", "C"), ("A", "D")]


def test_the_row_cap_covers_everything_one_refresh_can_write():
    assert bridges.MAX_ROWS == bridges.MAX_COURSE_PAIRS * MAX_PAIRS


# ── refresh ─────────────────────────────────────────────────────────────────


@pytest.mark.anyio
async def test_refresh_asks_about_every_pair_of_current_term_courses(store, graph, agent, usage):
    counts = await bridges.refresh_bridges(UID)

    assert graph.calls == [(UID, "Fall 2026")]
    assert agent.asked == [(LA, DS), (LA, INTRO), (DS, INTRO)]
    assert counts == {"courses": 3, "course_pairs": 3, "bridges": 0}
    # The two courses' concept names reach the model, each in its own envelope.
    first, second = agent.prompts[0].split("Second course:")
    assert "- Eigenvalues" in first and "- Basis" in first
    assert "- Principal Components" in second and "- Variance" in second
    assert "Recursion" not in agent.prompts[0]
    # One usage row per model call, attributed to the student.
    assert usage == [
        {"feature": "graph_mode", "task": "concept_bridges", "user_id": UID}] * 3


@pytest.mark.anyio
async def test_refresh_without_a_current_term_reads_the_whole_graph(
        store, graph, agent, usage, monkeypatch):
    monkeypatch.setattr(bridges, "current_term", lambda: None)

    await bridges.refresh_bridges(UID)

    assert graph.calls == [(UID, None)]


@pytest.mark.anyio
async def test_refresh_writes_what_resolves_sealed_to_its_own_row(
        store, graph, agent, usage, v2):
    agent.answers[(LA, DS)] = [
        _pair("Eigenvalues", "Principal Components", "PCA's axes are eigenvectors.", 0.9),
        _pair("Eigenvalues", "Basis"),                 # one course: dropped
        _pair("Basis", "Standard Deviation"),          # not a concept: dropped
    ]

    counts = await bridges.refresh_bridges(UID)

    assert counts["bridges"] == 1
    [row] = store.of(UID)
    assert (row["a_node_id"], row["b_node_id"]) == ("m-eig", "s-pca")
    assert (row["user_id"], row["source"], row["strength"]) == (UID, "agent", 0.9)
    assert row["id"] and row["created_at"]
    # Ciphertext at rest, in the v2 envelope, bound to this row.
    assert "eigenvectors" not in row["why"]
    assert row["why"].startswith(encryption.V2_PREFIX)
    assert _open(row) == "PCA's axes are eigenvectors."
    with pytest.raises(encryption.BindingMismatch):
        _open({**row, "id": "another-row"})


@pytest.mark.anyio
async def test_refresh_replaces_the_students_agent_rows_only(store, graph, agent, usage):
    stale = _seed(store, "old-1", "m-basis", "s-var")
    kept_source = _seed(store, "mine-1", "m-basis", "c-rec", source="student")
    neighbour = _seed(store, "theirs-1", "x-1", "x-2", user=OTHER)
    agent.answers[(LA, DS)] = [_pair("Eigenvalues", "Principal Components")]

    await bridges.refresh_bridges(UID)

    ids = {r["id"] for r in store.rows}
    assert stale["id"] not in ids
    assert {kept_source["id"], neighbour["id"]} <= ids
    assert [(r["a_node_id"], r["b_node_id"]) for r in store.of(UID) if r["source"] == "agent"] == [
        ("m-eig", "s-pca")]
    # The write merges on the pair FIRST; then the delete names the student,
    # the source, and only the stale row's id.
    assert [op[0] for op in store.ops] == ["upsert", "select", "delete"]
    assert store.ops[0] == ("upsert", "user_id,a_node_id,b_node_id", 1)
    assert store.ops[2] == ("delete", {"user_id": f"eq.{UID}", "source": "eq.agent",
                                       "id": 'in.("old-1")'})


@pytest.mark.anyio
async def test_a_failed_write_leaves_the_old_bridges_standing(store, graph, agent, usage, monkeypatch):
    """Upsert first: a write that fails leaves the student their old set,
    never none."""
    old = _seed(store, "old-1", "m-basis", "s-var")
    agent.answers[(LA, DS)] = [_pair("Eigenvalues", "Principal Components")]

    def broken(*_a, **_k):
        raise RuntimeError("postgrest down")

    real_table = store.table

    def table(name):
        handle = real_table(name)
        handle.upsert.side_effect = broken
        return handle

    monkeypatch.setattr(bridges, "table", table)
    with pytest.raises(RuntimeError):
        await bridges.refresh_bridges(UID)

    assert store.rows == [old]
    assert not [op for op in store.ops if op[0] == "delete"]


@pytest.mark.anyio
async def test_a_pair_found_again_is_kept_not_deleted(store, graph, agent, usage):
    """The row whose pair the new set holds is merged by the upsert and kept
    (under the new run's id); only pairs no longer found are deleted."""
    _seed(store, "old-1", "m-eig", "s-pca")
    _seed(store, "old-2", "m-basis", "s-var")
    agent.answers[(LA, DS)] = [_pair("Eigenvalues", "Principal Components")]

    await bridges.refresh_bridges(UID)

    assert [(r["a_node_id"], r["b_node_id"]) for r in store.of(UID)] == [("m-eig", "s-pca")]
    (delete,) = [op for op in store.ops if op[0] == "delete"]
    assert delete[1]["id"] == 'in.("old-2")'


@pytest.mark.anyio
async def test_refresh_is_re_runnable(store, graph, agent, usage):
    agent.answers[(LA, DS)] = [_pair("Eigenvalues", "Principal Components"),
                               _pair("Basis", "Variance", strength=0.6)]
    agent.answers[(LA, INTRO)] = [_pair("Basis", "Recursion")]

    await bridges.refresh_bridges(UID)
    first = sorted((r["a_node_id"], r["b_node_id"], r["strength"]) for r in store.of(UID))
    first_ids = {r["id"] for r in store.of(UID)}
    await bridges.refresh_bridges(UID)
    second = sorted((r["a_node_id"], r["b_node_id"], r["strength"]) for r in store.of(UID))

    assert first == second and len(second) == 3
    # Every run mints its rows afresh (the map's change keys rely on it).
    assert first_ids.isdisjoint({r["id"] for r in store.of(UID)})
    assert all(_open(r) == "One idea, two courses." for r in store.of(UID))


@pytest.mark.anyio
async def test_a_failed_model_call_leaves_the_stored_rows_untouched(store, graph, agent, usage):
    before = _seed(store, "old-1", "m-eig", "s-pca")
    agent.answers[(LA, DS)] = [_pair("Basis", "Variance")]
    agent.fail_on = (LA, INTRO)

    with pytest.raises(RuntimeError, match="provider down"):
        await bridges.refresh_bridges(UID)

    assert store.rows == [before]
    assert store.ops == []


@pytest.mark.anyio
async def test_a_student_with_one_course_ends_with_no_agent_rows(store, graph, agent, usage):
    _seed(store, "old-1", "m-eig", "s-pca")
    graph.payload = {"nodes": [_root(MATH, LA), _node("m-eig", "Eigenvalues", MATH)], "edges": []}

    counts = await bridges.refresh_bridges(UID)

    assert counts == {"courses": 1, "course_pairs": 0, "bridges": 0}
    assert agent.asked == [] and usage == []
    assert store.rows == []
    assert [op[0] for op in store.ops] == ["delete"]  # nothing to upsert


@pytest.mark.anyio
async def test_refresh_refuses_a_blank_user(store, graph, agent):
    with pytest.raises(ValueError):
        await bridges.refresh_bridges("")
    assert graph.calls == [] and store.ops == []


# ── the read behind the map ─────────────────────────────────────────────────


@pytest.fixture
def signals(monkeypatch):
    calls = []

    async def fake_report(tool, **kwargs):
        calls.append((tool, kwargs))
        return bool(kwargs.get("plausible"))

    monkeypatch.setattr(bridges, "report_empty_result_async", fake_report)
    return calls


def _model(payload=None):
    payload = payload or _graph()
    return graph_mode.build_model(payload["nodes"], payload["edges"])


@pytest.mark.anyio
async def test_each_bridge_runs_from_the_weak_side_to_the_strong_side(store, signals):
    # Stored smaller-id-first: m-eig (0.9) < s-pca (0.2), and c-rec (0.4) < m-basis (0.5).
    _seed(store, "b-1", "m-eig", "s-pca", why="PCA's axes are eigenvectors.", strength=0.9)
    _seed(store, "b-2", "m-basis", "c-rec", why="Both build from smaller parts.", strength=0.6)

    out = await bridges.get_bridges(UID, _model())

    assert out == [
        {"id": "b-1", "a": "s-pca", "b": "m-eig",
         "why": "PCA's axes are eigenvectors.", "strength": 0.9},
        {"id": "b-2", "a": "c-rec", "b": "m-basis",
         "why": "Both build from smaller parts.", "strength": 0.6},
    ]
    assert signals == []  # nothing empty to report


@pytest.mark.anyio
async def test_bridges_are_sorted_by_the_gap_between_the_two_widest_first(store, signals):
    _seed(store, "narrow", "m-basis", "c-rec")    # 0.5 vs 0.4: gap 0.1
    _seed(store, "wide", "m-eig", "s-pca")        # 0.9 vs 0.2: gap 0.7
    _seed(store, "middle", "m-eig", "c-rec")      # 0.9 vs 0.4: gap 0.5
    _seed(store, "tie-weak", "m-basis", "s-var", strength=0.3)   # 0.5 vs 0.7: gap 0.2
    _seed(store, "tie-strong", "s-var", "m-eig", strength=0.9)   # 0.7 vs 0.9: gap 0.2

    out = await bridges.get_bridges(UID, _model())

    assert [b["id"] for b in out] == ["wide", "middle", "tie-strong", "tie-weak", "narrow"]


@pytest.mark.anyio
async def test_the_read_is_the_students_own_and_capped(store, signals):
    _seed(store, "mine", "m-eig", "s-pca")
    _seed(store, "theirs", "m-eig", "s-pca", user=OTHER)

    out = await bridges.get_bridges(UID, _model())

    assert [b["id"] for b in out] == ["mine"]
    assert store.ops == [("select", {"user_id": f"eq.{UID}"}, bridges.MAX_ROWS)]


@pytest.mark.anyio
async def test_a_row_whose_concepts_are_not_both_on_the_map_is_skipped(store, signals):
    _seed(store, "on-map", "m-eig", "s-pca")
    _seed(store, "half", "m-eig", "gone-node")
    _seed(store, "off-map", "past-1", "past-2")

    out = await bridges.get_bridges(UID, _model())

    assert [b["id"] for b in out] == ["on-map"]


@pytest.mark.anyio
async def test_a_line_sealed_for_another_row_is_never_shown(store, signals, v2):
    good = _seed(store, "b-1", "m-eig", "s-pca", why="Readable.")
    moved = _seed(store, "b-2", "m-basis", "s-var", why="Sealed for b-2.")
    moved["why"] = good["why"]  # b-1's ciphertext, sitting in b-2's cell

    out = await bridges.get_bridges(UID, _model())

    assert [(b["id"], b["why"]) for b in out] == [("b-1", "Readable.")]


@pytest.mark.anyio
async def test_no_stored_rows_is_an_ordinary_empty_lens(store, signals):
    assert await bridges.get_bridges(UID, _model()) == []

    [(tool, kwargs)] = signals
    assert tool == "get_bridges"
    assert kwargs["feature"] == "graph_mode" and kwargs["user_id"] == UID
    assert kwargs["count"] == 0 and kwargs["expect"] is Expect.HAS_GRAPH
    # Before the job has run there is nothing to expect: no discrepancy.
    assert kwargs["plausible"] is False
    assert kwargs["payload"] == {"stored": 0, "on_map": 0}


@pytest.mark.anyio
async def test_rows_for_another_terms_courses_are_an_ordinary_empty_lens(store, signals):
    _seed(store, "past", "past-1", "past-2")

    assert await bridges.get_bridges(UID, _model()) == []
    assert signals[0][1]["plausible"] is False


@pytest.mark.anyio
async def test_a_stored_bridge_on_this_map_that_does_not_come_out_is_reported(store, signals):
    row = _seed(store, "b-1", "m-eig", "s-pca")
    row["why"] = "not ciphertext at all"

    assert await bridges.get_bridges(UID, _model()) == []

    [(_, kwargs)] = signals
    assert kwargs["plausible"] is True
    assert kwargs["payload"] == {"stored": 1, "on_map": 1}


# ── the map payload ─────────────────────────────────────────────────────────


@pytest.fixture
def quiet_map(monkeypatch):
    """`get_map` over the fixture graph, with every other read answered empty."""
    async def fake_aget_graph(user_id, semester=None, skill=False):
        return {**_graph(), "stats": {}}

    async def no_rows(*args, **kwargs):
        return []

    async def no_activity(*args, **kwargs):
        return {}

    monkeypatch.setattr(map_mod, "aget_graph", fake_aget_graph)
    monkeypatch.setattr(map_mod, "aget_courses", no_rows)
    monkeypatch.setattr(map_mod, "_activity", no_activity)
    monkeypatch.setattr(map_mod, "assessment_concepts", lambda *a, **k: {})


@pytest.mark.anyio
async def test_the_map_carries_the_stored_bridges(store, signals, quiet_map):
    _seed(store, "b-1", "m-eig", "s-pca", why="PCA's axes are eigenvectors.", strength=0.9)

    payload = await graph_mode.get_map(UID, "Fall 2026")

    assert payload["bridges"] == [{"id": "b-1", "a": "s-pca", "b": "m-eig",
                                   "why": "PCA's axes are eigenvectors.", "strength": 0.9}]
    # The lens panel counts the same list.
    assert payload["lenses"]["bridges"] == {"count": 1}
    assert "b:b-1" in graph_mode.change_keys(payload)


@pytest.mark.anyio
async def test_the_lens_is_empty_until_the_job_has_run(store, signals, quiet_map):
    payload = await graph_mode.get_map(UID)

    assert payload["bridges"] == []
    assert not [k for k in graph_mode.change_keys(payload) if k.startswith("b:")]


@pytest.mark.anyio
async def test_an_unreadable_bridges_table_empties_the_lens_not_the_map(quiet_map, monkeypatch):
    async def broken(user_id, model):
        raise RuntimeError("relation concept_bridges does not exist")

    monkeypatch.setattr(map_mod, "get_bridges", broken)

    payload = await graph_mode.get_map(UID)

    assert payload["bridges"] == []
    assert len(payload["nodes"]) == len(_graph()["nodes"])


def test_a_new_set_of_bridges_changes_the_maps_etag_keys():
    base = {"nodes": [], "edges": [], "courses": [], "exams": []}

    before = graph_mode.change_keys({**base, "bridges": [{"id": "b-1"}]})
    after = graph_mode.change_keys({**base, "bridges": [{"id": "b-2"}]})

    assert before == ["b:b-1"] and after == ["b:b-2"]
    assert graph_mode.change_keys(base) == []
