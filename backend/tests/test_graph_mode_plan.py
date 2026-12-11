"""The stored plan (services/graph_mode/plan.py): "Plan these".

The bodies of the three ``/plan`` handlers, over an in-memory
``study_plan_items`` and a fixed graph. What is pinned: who may plan what, the
added / already split, the cap, that an item is done once its concept is
studied (and that reading a plan stamps it, in one write), and removal. The
last tests pin the plan the map carries.
"""
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock

import httpx
import pytest

import services.graph_mode as graph_mode
from services import tool_signals
from services.graph_mode import limits, plan
from services.graph_mode import map as map_mod
from tests.db_fakes import fake_table

pytestmark = pytest.mark.usefixtures("no_sync_db_on_loop")

UID = "user_andres"
OTHER = "user_someone_else"
COURSE = "course-cs"
ROOT = f"subject_root__{COURSE}"

T0 = datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)


def _at(days: float) -> str:
    return (T0 + timedelta(days=days)).isoformat()


def _node(node_id, last_studied_at=None, course_id=COURSE):
    return {
        "id": node_id, "concept_name": node_id.title(), "name": node_id.title(),
        "course_id": course_id, "mastery_score": 0.4, "mastery_tier": "learning",
        "is_subject_root": False, "last_studied_at": last_studied_at, "week_delta": 0.0,
    }


def _row(row_id, node_id, added_at, *, user_id=UID, source="ready", done_at=None):
    return {"id": row_id, "user_id": user_id, "node_id": node_id, "source": source,
            "added_at": added_at, "done_at": done_at}


def _in_values(cond):
    return {v.strip('"') for v in cond.removeprefix("in.(").removesuffix(")").split(",")}


def _matches(row, filters):
    for column, cond in (filters or {}).items():
        value = row.get(column)
        if cond == "is.null":
            ok = value is None
        elif cond.startswith("eq."):
            ok = str(value) == cond[3:]
        elif cond.startswith("in.("):
            ok = str(value) in _in_values(cond)
        else:
            raise AssertionError(f"filter {column}={cond!r} is not modelled")
        if not ok:
            return False
    return True


class PlanTable:
    """``study_plan_items`` in memory, behind a ``db_fakes.fake_table`` handle:
    it honours the filters the module sends and the partial unique index."""

    def __init__(self):
        self.rows: list[dict] = []
        self.minted = 0
        self.handle = fake_table()
        self.handle.select.side_effect = self._select
        self.handle.insert.side_effect = self._insert
        self.handle.update.side_effect = self._update
        self.handle.delete.side_effect = self._delete

    def open(self, user_id=UID):
        return [r for r in self.rows if r["user_id"] == user_id and r["done_at"] is None]

    def _select(self, columns="*", filters=None, order=None, **_):
        rows = [r for r in self.rows if _matches(r, filters)]
        if order:
            keys = [part.split(".")[0] for part in order.split(",")]
            rows.sort(key=lambda r: tuple(str(r.get(k)) for k in keys))
        wanted = columns.split(",")
        return [{c: r.get(c) for c in wanted} for r in rows]

    def _insert(self, data):
        new = data if isinstance(data, list) else [data]
        taken = {(r["user_id"], r["node_id"]) for r in self.rows if r["done_at"] is None}
        if any((r["user_id"], r["node_id"]) in taken for r in new):
            raise _conflict()
        out = []
        for r in new:
            self.minted += 1
            out.append({"id": f"minted-{self.minted}", "added_at": _at(10 + self.minted),
                        "done_at": None, **r})
        self.rows.extend(out)
        return out

    def _update(self, data, filters, **_):
        for r in self.rows:
            if _matches(r, filters):
                r.update(data)
        return []

    def _delete(self, filters):
        gone = [r for r in self.rows if _matches(r, filters)]
        self.rows = [r for r in self.rows if r not in gone]
        return gone


def _conflict(code="23505"):
    """PostgREST's 409: a unique violation (the partial unique index), or with
    ``code="23503"`` a foreign-key refusal (a concept deleted meanwhile)."""
    request = httpx.Request("POST", "http://db/rest/v1/study_plan_items")
    return httpx.HTTPStatusError(
        "409 Conflict", request=request,
        response=httpx.Response(409, request=request, json={"code": code}),
    )


@pytest.fixture
def db(monkeypatch):
    store = PlanTable()

    def table(name):
        assert name == "study_plan_items"
        return store.handle

    monkeypatch.setattr(plan, "table", table)
    return store


@pytest.fixture
def graph(monkeypatch):
    """The student's graph: three concepts under one course root. Tests set
    ``graph.nodes`` to change what was studied when."""
    class _Graph:
        nodes = [
            {"id": ROOT, "concept_name": "CS 101", "course_id": COURSE,
             "mastery_tier": "subject_root", "is_subject_root": True, "last_studied_at": None},
            _node("a"), _node("b"), _node("c"),
        ]
        calls: list = []

    state = _Graph()

    async def fake_aget_graph(user_id, semester=None, skill=False):
        state.calls.append((user_id, semester))
        return {"nodes": [dict(n) for n in state.nodes], "edges": [], "stats": {}}

    monkeypatch.setattr(plan, "aget_graph", fake_aget_graph)
    return state


@pytest.fixture
def empties(monkeypatch):
    seen = AsyncMock(return_value=False)
    monkeypatch.setattr(plan, "report_empty_result_async", seen)
    return seen


# ── add ─────────────────────────────────────────────────────────────────────


@pytest.mark.anyio
async def test_add_splits_what_is_new_from_what_was_already_planned(db, graph, empties):
    db.rows.append(_row("row-a", "a", _at(0)))

    out = await plan.add_to_plan(UID, ["a", "b", "c"], "what_if")

    assert out == {"added": ["b", "c"], "already": ["a"]}
    # One insert for the new ones, as the student and from the tool named.
    db.handle.ainsert.assert_awaited_once()
    assert db.handle.insert.call_args.args[0] == [
        {"user_id": UID, "node_id": "b", "source": "what_if"},
        {"user_id": UID, "node_id": "c", "source": "what_if"},
    ]
    assert [r["node_id"] for r in db.open()] == ["a", "b", "c"]
    # The whole graph, every term: a plan is not one semester's.
    assert graph.calls == [(UID, None)]


@pytest.mark.anyio
async def test_adding_what_is_all_planned_already_writes_nothing(db, graph, empties):
    db.rows.append(_row("row-a", "a", _at(0)))

    out = await plan.add_to_plan(UID, ["a"], "ready")

    assert out == {"added": [], "already": ["a"]}
    db.handle.insert.assert_not_called()


@pytest.mark.anyio
async def test_an_id_given_twice_is_added_once(db, graph, empties):
    out = await plan.add_to_plan(UID, ["b", "b"], "route")

    assert out == {"added": ["b"], "already": []}
    assert [r["node_id"] for r in db.open()] == ["b"]


@pytest.mark.anyio
async def test_add_refuses_more_than_its_cap_before_reading(db, graph, empties):
    too_many = [f"n{i}" for i in range(limits.MAX_PLAN_IDS + 1)]

    with pytest.raises(graph_mode.TooMany) as err:
        await plan.add_to_plan(UID, too_many, "ready")

    assert err.value.status == 422
    assert err.value.limit == 10
    assert graph.calls == []
    db.handle.select.assert_not_called()
    db.handle.insert.assert_not_called()


@pytest.mark.anyio
async def test_add_at_the_cap_is_answered(db, graph, empties):
    at_cap = [f"n{i}" for i in range(limits.MAX_PLAN_IDS)]
    graph.nodes = [_node(i) for i in at_cap]

    out = await plan.add_to_plan(UID, at_cap, "ready")

    assert out == {"added": at_cap, "already": []}


@pytest.mark.anyio
async def test_add_refuses_a_concept_that_is_not_the_students(db, graph, empties):
    """The graph read is the student's own, so someone else's node id is
    simply not on it. One such id refuses the whole call: nothing is added."""
    with pytest.raises(graph_mode.ConceptNotFound) as err:
        await plan.add_to_plan(UID, ["a", "someone-elses-node"], "ready")

    assert err.value.status == 404
    assert err.value.concept_id == "someone-elses-node"
    db.handle.insert.assert_not_called()
    db.handle.update.assert_not_called()
    assert db.rows == []


@pytest.mark.anyio
async def test_add_refuses_a_course_root(db, graph, empties):
    with pytest.raises(graph_mode.ConceptNotFound):
        await plan.add_to_plan(UID, [ROOT], "ready")

    db.handle.insert.assert_not_called()


@pytest.mark.anyio
async def test_a_concept_studied_since_it_was_planned_can_be_planned_again(db, graph, empties):
    """Its old item is done, so this is a new item, not "already"."""
    db.rows.append(_row("row-a", "a", _at(0)))
    graph.nodes = [_node("a", last_studied_at=_at(1))]

    out = await plan.add_to_plan(UID, ["a"], "ready")

    assert out == {"added": ["a"], "already": []}
    (old,) = [r for r in db.rows if r["id"] == "row-a"]
    assert old["done_at"] is not None
    assert [r["id"] for r in db.open()] == ["minted-1"]


@pytest.mark.anyio
async def test_an_add_that_loses_a_race_answers_already(db, graph, empties):
    """A double press: the other request's row lands between this one's read
    and its insert, and the unique index refuses the batch (409)."""
    real_insert = db.handle.insert.side_effect
    raced = []

    def insert(data):
        if not raced:
            raced.append(True)
            db.rows.append(_row("row-b", "b", _at(2)))
        return real_insert(data)

    db.handle.insert.side_effect = insert

    out = await plan.add_to_plan(UID, ["b", "c"], "ready")

    assert out == {"added": ["c"], "already": ["b"]}
    assert sorted(r["node_id"] for r in db.open()) == ["b", "c"]


@pytest.mark.anyio
async def test_an_insert_that_fails_for_another_reason_is_raised(db, graph, empties):
    request = httpx.Request("POST", "http://db/rest/v1/study_plan_items")
    boom = httpx.HTTPStatusError(
        "500", request=request, response=httpx.Response(500, request=request)
    )
    db.handle.insert.side_effect = boom

    with pytest.raises(httpx.HTTPStatusError):
        await plan.add_to_plan(UID, ["b"], "ready")

    assert db.handle.insert.call_count == 1


@pytest.mark.anyio
async def test_an_add_naming_a_concept_deleted_meanwhile_is_a_409_not_a_retry(db, graph, empties):
    """PostgREST answers a foreign-key refusal with a 409 too: only a unique
    violation is a lost race. A concept deleted after the map was read is
    the student's map changing, answered at once, with nothing written."""
    db.handle.insert.side_effect = _conflict("23503")

    with pytest.raises(graph_mode.MapChanged) as err:
        await plan.add_to_plan(UID, ["b"], "ready")

    assert err.value.status == 409
    assert isinstance(err.value, graph_mode.GraphModeError)
    assert db.handle.insert.call_count == 1
    assert db.open() == []


@pytest.mark.anyio
async def test_a_409_with_no_code_is_not_taken_for_a_lost_race(db, graph, empties):
    request = httpx.Request("POST", "http://db/rest/v1/study_plan_items")
    db.handle.insert.side_effect = httpx.HTTPStatusError(
        "409", request=request, response=httpx.Response(409, request=request)
    )

    with pytest.raises(graph_mode.MapChanged):
        await plan.add_to_plan(UID, ["b"], "ready")
    assert db.handle.insert.call_count == 1


# ── read ────────────────────────────────────────────────────────────────────


@pytest.mark.anyio
async def test_the_plan_is_the_students_open_items_oldest_first(db, graph, empties):
    db.rows += [
        _row("row-c", "c", _at(2), source="route"),
        _row("row-a", "a", _at(0), source="what_if"),
        _row("row-b", "b", _at(1), done_at=_at(1.5)),       # done before: not in the plan
        _row("row-x", "a", _at(0), user_id=OTHER),          # someone else's
    ]

    out = await plan.get_plan(UID)

    assert out == {"items": [
        {"node_id": "a", "source": "what_if", "added_at": _at(0)},
        {"node_id": "c", "source": "route", "added_at": _at(2)},
    ]}
    db.handle.aselect.assert_awaited_once()
    assert db.handle.select.call_args.kwargs == {
        "filters": {"user_id": f"eq.{UID}", "done_at": "is.null"},
        "order": "added_at.asc,id.asc",
    }
    db.handle.update.assert_not_called()
    empties.assert_not_awaited()


@pytest.mark.anyio
async def test_an_item_is_done_once_its_concept_is_studied(db, graph, empties):
    db.rows += [
        _row("row-a", "a", _at(0)),
        _row("row-b", "b", _at(0)),
        _row("row-c", "c", _at(0)),
    ]
    graph.nodes = [
        _node("a", last_studied_at=_at(1)),      # studied after it was planned: done
        _node("b", last_studied_at=_at(-1)),     # studied before: still to do
        _node("c"),                              # never studied
    ]

    out = await plan.get_plan(UID)

    assert [i["node_id"] for i in out["items"]] == ["b", "c"]
    # One bounded write for the ids found, scoped to the student's open rows.
    db.handle.aupdate.assert_awaited_once()
    (data,) = db.handle.update.call_args.args
    assert set(data) == {"done_at"}
    assert datetime.fromisoformat(data["done_at"]).tzinfo is not None
    assert db.handle.update.call_args.kwargs["filters"] == {
        "id": 'in.("row-a")', "user_id": f"eq.{UID}", "done_at": "is.null",
    }
    assert {r["id"]: r["done_at"] is not None for r in db.rows} == {
        "row-a": True, "row-b": False, "row-c": False,
    }

    # Read again: it stays out, and there is nothing left to stamp.
    again = await plan.get_plan(UID)
    assert again == out
    assert db.handle.update.call_count == 1


@pytest.mark.anyio
async def test_every_done_item_is_stamped_in_the_one_update(db, graph, empties):
    db.rows += [_row("row-a", "a", _at(0)), _row("row-b", "b", _at(0))]
    graph.nodes = [_node("a", last_studied_at=_at(1)), _node("b", last_studied_at=_at(2))]

    out = await plan.get_plan(UID)

    assert out == {"items": []}
    assert db.handle.update.call_count == 1
    assert db.handle.update.call_args.kwargs["filters"]["id"] == 'in.("row-a","row-b")'


@pytest.mark.anyio
async def test_studied_at_the_moment_it_was_planned_is_not_done(db, graph, empties):
    db.rows.append(_row("row-a", "a", _at(0)))
    graph.nodes = [_node("a", last_studied_at=_at(0))]

    out = await plan.get_plan(UID)

    assert [i["node_id"] for i in out["items"]] == ["a"]
    db.handle.update.assert_not_called()


@pytest.mark.anyio
async def test_a_stamp_that_fails_does_not_change_the_answer(db, graph, empties):
    """The rule decides, not the stamp: the item is done either way, and the
    next read stamps it."""
    db.rows += [_row("row-a", "a", _at(0)), _row("row-b", "b", _at(0))]
    graph.nodes = [_node("a", last_studied_at=_at(1)), _node("b")]
    db.handle.update.side_effect = httpx.ConnectError("db is away")

    out = await plan.get_plan(UID)

    assert [i["node_id"] for i in out["items"]] == ["b"]


@pytest.mark.anyio
async def test_an_empty_plan_is_never_reported_as_a_gap(db, graph, monkeypatch):
    """An empty plan is every student's normal state, so the read goes through
    the tool-signals seam saying so: no probe, no `quiz.tool_empty`."""
    probes, events = [], []
    monkeypatch.setattr(tool_signals, "table", lambda name: probes.append(name))
    monkeypatch.setattr(tool_signals, "log_event", lambda *a, **k: events.append((a, k)))
    seen = AsyncMock(side_effect=tool_signals.report_empty_result_async)
    monkeypatch.setattr(plan, "report_empty_result_async", seen)

    out = await plan.get_plan(UID)

    assert out == {"items": []}
    seen.assert_awaited_once()
    assert seen.await_args.args == ("graph_mode_plan",)
    kwargs = seen.await_args.kwargs
    assert (kwargs["user_id"], kwargs["count"], kwargs["feature"]) == (UID, 0, "graph_mode")
    assert kwargs["plausible"] is False
    assert probes == [] and events == []


# ── remove ──────────────────────────────────────────────────────────────────


@pytest.mark.anyio
async def test_remove_takes_items_out_and_answers_what_is_left(db, graph, empties):
    db.rows += [
        _row("row-a", "a", _at(0)),
        _row("row-b", "b", _at(1), source="route"),
        _row("row-x", "a", _at(0), user_id=OTHER),
    ]

    out = await plan.remove_from_plan(UID, ["a"])

    assert out == {"items": [{"node_id": "b", "source": "route", "added_at": _at(1)}]}
    db.handle.adelete.assert_awaited_once()
    assert db.handle.delete.call_args.kwargs == {
        "filters": {"id": 'in.("row-a")', "user_id": f"eq.{UID}"},
    }
    # Someone else's item for the same concept id is not this student's to remove.
    assert [r["id"] for r in db.rows] == ["row-b", "row-x"]


@pytest.mark.anyio
async def test_removing_what_is_not_in_the_plan_is_not_an_error(db, graph, empties):
    db.rows.append(_row("row-a", "a", _at(0)))

    out = await plan.remove_from_plan(UID, ["b", "never-heard-of-it"])

    assert [i["node_id"] for i in out["items"]] == ["a"]
    db.handle.delete.assert_not_called()


@pytest.mark.anyio
async def test_remove_leaves_the_plans_history_alone(db, graph, empties):
    """A done item is not in the plan, so removing its concept deletes nothing."""
    db.rows.append(_row("row-a", "a", _at(0), done_at=_at(1)))

    out = await plan.remove_from_plan(UID, ["a"])

    assert out == {"items": []}
    db.handle.delete.assert_not_called()
    assert [r["id"] for r in db.rows] == ["row-a"]


@pytest.mark.anyio
async def test_remove_refuses_more_than_its_cap_before_reading(db, graph, empties):
    too_many = [f"n{i}" for i in range(limits.MAX_PLAN_IDS + 1)]

    with pytest.raises(graph_mode.TooMany) as err:
        await plan.remove_from_plan(UID, too_many)

    assert err.value.status == 422
    assert graph.calls == []
    db.handle.select.assert_not_called()


# ── the plan on the map ─────────────────────────────────────────────────────


@pytest.fixture
def the_map(monkeypatch, graph):
    """``get_map`` with every read but the plan's replaced by nothing-to-say,
    over the same graph. Returns the terms it was asked for."""
    terms = []

    async def fake_aget_graph(user_id, semester=None, skill=False):
        terms.append(semester)
        return {"nodes": [dict(n) for n in graph.nodes], "edges": [], "stats": {}}

    async def nothing(*_args, **_kwargs):
        return []

    async def no_map(*_args, **_kwargs):
        return {}

    async def no_coverage(*_args, **_kwargs):
        return {}, set()

    monkeypatch.setattr(map_mod, "aget_graph", fake_aget_graph)
    monkeypatch.setattr(map_mod, "aget_courses", nothing)
    monkeypatch.setattr(map_mod, "_assignments_for", nothing)
    monkeypatch.setattr(map_mod, "_exam_coverage", no_coverage)
    monkeypatch.setattr(map_mod, "_activity", no_map)
    return terms


@pytest.mark.anyio
async def test_the_map_carries_the_open_plan(db, graph, empties, the_map):
    db.rows += [_row("row-a", "a", _at(0), source="what_if"), _row("row-b", "b", _at(1))]
    graph.nodes = [_node("a"), _node("b", last_studied_at=_at(2)), _node("c")]

    payload = await map_mod.get_map(UID)

    assert payload["plan"] == [{"node_id": "a", "source": "what_if", "added_at": _at(0)}]
    assert payload["plan"] == (await plan.get_plan(UID))["items"]
    # b was studied since: the map's read stamped it, once.
    assert db.handle.update.call_count == 1
    assert db.handle.update.call_args.kwargs["filters"]["id"] == 'in.("row-b")'


@pytest.mark.anyio
async def test_a_map_of_one_term_leaves_another_terms_items_out_and_alone(
    db, graph, empties, the_map,
):
    """`other` is a concept of a course from another term, so this term's map
    does not hold it: its item is not shown here, and nothing read could say
    whether it is done, so it is not touched."""
    db.rows += [_row("row-a", "a", _at(0)), _row("row-o", "other", _at(0))]
    graph.nodes = [_node("a")]

    payload = await map_mod.get_map(UID, "Fall 2026")

    assert the_map == ["Fall 2026"]
    assert [i["node_id"] for i in payload["plan"]] == ["a"]
    db.handle.update.assert_not_called()
    assert [r["id"] for r in db.open()] == ["row-a", "row-o"]


def test_the_maps_change_keys_move_when_the_plan_does():
    base = {"nodes": [{"id": "a"}], "edges": [], "courses": [], "exams": [], "plan": []}
    planned = dict(base, plan=[{"node_id": "a", "source": "ready", "added_at": _at(0)}])
    replanned = dict(base, plan=[{"node_id": "a", "source": "ready", "added_at": _at(3)}])

    keys = [graph_mode.change_keys(p) for p in (base, planned, replanned)]

    assert keys[0] != keys[1] != keys[2]
    assert graph_mode.change_keys(planned) == keys[1]
