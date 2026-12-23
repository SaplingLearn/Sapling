"""The Tutor's lesson artifacts and mistake log (`/api/learn/artifacts`,
services/tutor_artifacts; learning-loop spec §13 A154).

Listing, the mistake log and delete are driven through the real routes; a
make runs the lesson maker the chat runs (`generation.make_artifact`: there is
no route that makes one), against an in-memory PostgREST stand-in that
honours the filters, order and limit the services send. The writer runs on a
FunctionModel, so its answers (good, unfit, failing) are fixed per test, and
the integrity guard is a stub whose refusals and withholdings each test sets.
"""
from __future__ import annotations

import json
from collections import defaultdict
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic_ai.messages import ModelResponse, TextPart
from pydantic_ai.models.function import FunctionModel

from agents.function_handlers_e2e import E2E_TUTOR_ARTIFACTS
from agents.tutor_artifact import tutor_artifact_agent
from main import app
from models.tutor_artifact import KINDS, json_object, parse_artifact
from services import encryption, rag_service
from services.grounding import passages as grounding_passages
from services.tutor_artifacts import TutorArtifactError, generation, mistakes, shelf, store

client = TestClient(app, raise_server_exceptions=False)
ME, OTHER = "user_art_me", "user_art_other"


# ── the contract ────────────────────────────────────────────────────────────


@pytest.mark.parametrize("kind", KINDS)
def test_every_kind_parses_and_keeps_its_shape(kind):
    raw = E2E_TUTOR_ARTIFACTS[kind]
    title, body = parse_artifact(kind, "Here it is:\n```json\n" + json.dumps(raw) + "\n```", fallback_title="t")
    assert title == raw["title"]
    assert set(body) <= set(raw) - {"title"}


def test_a_step_through_must_point_at_its_own_lines():
    raw = json.loads(json.dumps(E2E_TUTOR_ARTIFACTS["trace"]))
    raw["steps"][0]["line"] = 40
    with pytest.raises(ValueError, match="past the code's last line"):
        parse_artifact("trace", json.dumps(raw), fallback_title="t")


def test_comparison_rows_that_do_not_fit_their_columns_are_dropped():
    raw = json.loads(json.dumps(E2E_TUTOR_ARTIFACTS["diagram"]))
    raw["rows"].append({"label": "Odd", "cells": ["a", "b", "c"]})
    _, body = parse_artifact("diagram", json.dumps(raw), fallback_title="t")
    assert [r["label"] for r in body["rows"]] == ["Read by index", "Insert at front"]
    raw["columns"] = ["Only one"]
    _, body = parse_artifact("diagram", json.dumps(raw), fallback_title="t")
    assert body["rows"] == [] and body["columns"] == []


def test_the_topic_stands_in_for_a_missing_title_and_prose_is_clipped():
    raw = {"takeaways": ["x" * 400], "traps": []}
    title, body = parse_artifact("sheet", json.dumps(raw), fallback_title="Recursion")
    assert title == "Recursion" and len(body["takeaways"][0]) <= 240


def test_no_object_is_an_error():
    with pytest.raises(ValueError):
        json_object("I can't do that.")
    assert json_object('noise {"a": 1} {"b": 2}') == {"a": 1}


# ── the routes ──────────────────────────────────────────────────────────────


def _matches(row: dict, filters: dict | None) -> bool:
    for col, cond in (filters or {}).items():
        value = row.get(col)
        if cond.startswith("eq."):
            want = cond[3:]
            have = None if value is None else str(value).lower() if isinstance(value, bool) else str(value)
            if have != want:
                return False
        elif cond.startswith("in.("):
            if str(value) not in cond[4:-1].split(","):
                return False
        elif cond == "not.is.null":
            if value is None:
                return False
        else:
            raise AssertionError(f"filter {col}={cond} not modelled")
    return True


class FakeDB:
    def __init__(self):
        self.rows: dict[str, list[dict]] = defaultdict(list, {
            "tutor_artifacts": [], "graph_nodes": [], "quiz_attempts": [], "quiz_responses": [],
        })

    def table(self, name):
        db = self

        class _T:
            def select(self, columns="*", filters=None, order=None, limit=None, **_):
                rows = [dict(r) for r in db.rows[name] if _matches(r, filters)]
                if order:
                    col = order.split(",")[0].split(".")[0]
                    rows.sort(key=lambda r: str(r.get(col) or ""), reverse=".desc" in order)
                return rows[:limit] if limit else rows

            def insert(self, data):
                row = {"created_at": f"2026-11-30T00:00:{len(db.rows[name]):02d}+00:00", **data}
                db.rows[name].append(row)
                return [dict(row)]

            def update(self, data, filters, **_):
                hit = [r for r in db.rows[name] if _matches(r, filters)]
                for r in hit:
                    r.update(data)
                return [dict(r) for r in hit]

            def delete(self, filters):
                gone = [r for r in db.rows[name] if _matches(r, filters)]
                db.rows[name] = [r for r in db.rows[name] if r not in gone]
                return gone

        return _T()


class StubGuard:
    def __init__(self, refused=False, withhold=False):
        self.refused, self.withhold, self.screened = refused, withhold, []

    def screen(self, text):
        self.screened.append(text)
        return not self.withhold

    def screen_each(self, texts):
        self.screened.extend(texts)
        return [not self.withhold] * len(texts)


@pytest.fixture
def db(monkeypatch):
    fake = FakeDB()
    for module in (store, mistakes, shelf):
        monkeypatch.setattr(module, "table", fake.table)
    monkeypatch.setattr(shelf, "existing_guide_ids",
                        lambda uid, ids: {r["id"] for r in fake.rows["study_guides"] if r["user_id"] == uid} & set(ids))
    monkeypatch.setattr(generation, "enrolled_offering_for_course", lambda uid, cid: "off-cs" if cid == "course-cs" else None)
    monkeypatch.setattr(generation, "session_owned_by", lambda sid, uid, **_: sid == "ses-mine" and uid == ME)
    # the passages come through the grounding base, which reads the course's
    # BU code (its index partition) off `courses`
    fake.rows["courses"] = [{"id": "course-cs", "course_code": "CAS CS 111"}]
    monkeypatch.setattr(grounding_passages, "table", fake.table)
    fake.retrievals = []
    fake.chunks = [{"id": "c1", "chunk_text": "Recursion needs a base case.", "similarity": 0.74}]

    def retrieve(query, course_id=None, k=5, *args, **kwargs):
        fake.retrievals.append({"query": query, "course_id": course_id, "k": k, **kwargs})
        return rag_service.Retrieval(chunks=fake.chunks)

    monkeypatch.setattr(rag_service, "retrieve_chunks_detailed", retrieve)
    monkeypatch.setattr(generation, "record_agent_usage", lambda result, **_: result)
    # spec §13 A156: the checks open on the course, and the help rows a make writes on them
    fake.open_checks, fake.help = [], []
    monkeypatch.setattr(generation, "_open_checks", lambda uid, cid: list(fake.open_checks))
    monkeypatch.setattr(generation, "record_help",
                        lambda uid, qh, rung, *, source, session_id=None: fake.help.append((uid, qh, rung, source, session_id)))
    return fake


@pytest.fixture
def guard(monkeypatch):
    g = StubGuard()
    monkeypatch.setattr(generation.integrity_guard, "open_guard", lambda *a, **k: g)
    return g


@pytest.fixture
def writer():
    """The writer's answers, in order (a dict is sent as JSON, a str as is)."""
    answers: list = []
    prompts: list[str] = []

    def model(messages, info):
        for m in messages:
            for p in getattr(m, "parts", []):
                if getattr(p, "part_kind", "") == "user-prompt":
                    prompts.append(p.content)
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return ModelResponse(parts=[TextPart(content=answer if isinstance(answer, str) else json.dumps(answer))])

    with tutor_artifact_agent.override(model=FunctionModel(model)):
        yield SimpleNamespace(answers=answers, prompts=prompts)


class _Made:
    """A make's outcome, read the way a route would answer it."""

    def __init__(self, status_code: int, body: dict):
        self.status_code, self.body, self.text = status_code, body, json.dumps(body)

    def json(self) -> dict:
        return self.body


def _make(**over):
    body = {"course_id": "course-cs", "kind": "example", "topic": "summing a list", **over}
    try:
        return _Made(200, {"artifact": generation.make_artifact(ME, **body)})
    except TutorArtifactError as exc:
        return _Made(exc.status, {"detail": exc.detail})


def test_making_an_artifact_seals_it_to_its_row_and_lists_it_back(db, guard, writer):
    writer.answers.append(E2E_TUTOR_ARTIFACTS["example"])
    r = _make(session_id="ses-mine")
    assert r.status_code == 200, r.text
    art = r.json()["artifact"]
    assert art["kind"] == "example" and art["title"] == E2E_TUTOR_ARTIFACTS["example"]["title"]
    assert art["topic"] == "summing a list" and art["session_id"] == "ses-mine" and art["course_id"] == "course-cs"
    assert [s["title"] for s in art["content"]["steps"]] == ["Base case", "Recursive step", "Unwind"]
    [stored] = db.rows["tutor_artifacts"]
    for column in ("title", "topic", "content"):
        assert "summing" not in str(stored[column]).lower() and "Base case" not in str(stored[column])
    bind = encryption.bind("tutor_artifacts", "content", {"id": stored["id"]})
    assert encryption.decrypt_json_column(stored["content"], bind=bind)["problem"].startswith("Find sum")
    listed = client.get(f"/api/learn/artifacts/{ME}", params={"course_id": "course-cs"}).json()["artifacts"]
    assert [(a["id"], a["kind"]) for a in listed] == [(art["id"], "example")]
    # the writer read the course's passage, inside the envelope, and the kind's shape outside it
    assert "TASK: make A WORKED EXAMPLE" in writer.prompts[0] and "Recursion needs a base case." in writer.prompts[0]


def test_the_passages_come_through_the_grounding_base_for_the_named_reader(db, guard, writer):
    """The `tutor_artifact` profile: k=6 over the course's index partition
    (its BU code, never the abstract course id, which matched nothing), the
    student named as the reader, the class pool included."""
    writer.answers.append(E2E_TUTOR_ARTIFACTS["example"])
    assert _make(topic="recursion").status_code == 200
    [asked] = db.retrievals
    assert (asked["query"], asked["course_id"], asked["k"]) == ("recursion", "CAS CS 111", 6)
    assert asked["user_id"] == ME and asked["own_only"] is False and asked["feature"] == "tutor_artifact"


def test_a_failed_retrieval_writes_without_passages(db, guard, writer, monkeypatch):
    monkeypatch.setattr(rag_service, "retrieve_chunks_detailed",
                        lambda *a, **k: rag_service.Retrieval(chunks=[], failed=True))
    writer.answers.append(E2E_TUTOR_ARTIFACTS["example"])
    assert _make().status_code == 200
    assert "COURSE PASSAGES" not in writer.prompts[0]


# ── written from the course, or not (#1032) ─────────────────────────────────


#: The best chunks a CS course has for a topic it never mentions: over
#: retrieval's 0.55 floor, about something else.
_NEARBY = [{"id": "c1", "chunk_text": "Recursion needs a base case.", "similarity": 0.61},
           {"id": "c2", "chunk_text": "A quantum of memory is a page.", "similarity": 0.58}]


def test_a_topic_the_course_covers_is_written_from_its_passages(db, guard, writer):
    db.chunks = [{"id": "c1", "chunk_text": "A recursive call needs a base case.", "similarity": 0.6}]
    writer.answers.append(E2E_TUTOR_ARTIFACTS["sheet"])
    r = _make(kind="sheet", topic="Recursion")
    assert "COURSE PASSAGES:\nA recursive call needs a base case." in writer.prompts[0]
    made = r.json()["artifact"]
    assert made["content"]["source"] == "course" and made["also"] is None


@pytest.mark.parametrize("chunks", [_NEARBY, []])
def test_an_off_syllabus_topic_is_written_without_the_course_and_says_so(db, guard, writer, chunks):
    db.chunks = chunks
    writer.answers.append({**E2E_TUTOR_ARTIFACTS["sheet"], "source": "course"})  # never the writer's word
    r = _make(kind="sheet", topic="Quantum Computing")
    assert r.status_code == 200, r.text
    assert "COURSE PASSAGES" not in writer.prompts[0] and "base case" not in writer.prompts[0]
    made = r.json()["artifact"]
    assert made["content"]["source"] == "general" and made["also"] == "general"
    [listed] = store.list_artifacts(ME, "course-cs")  # and the pane still knows after a reload
    assert listed["content"]["source"] == "general"


def test_the_course_is_searched_for_what_was_asked_not_the_concept_it_was_matched_to(db, guard, writer):
    """"Quantum Computing" is matched to the course's "Computing", whose
    passages would then look on topic."""
    db.chunks = [{"id": "c1", "chunk_text": "Computing is running a program.", "similarity": 0.63}]
    writer.answers += [E2E_TUTOR_ARTIFACTS["sheet"], E2E_TUTOR_ARTIFACTS["sheet"]]
    off = _make(kind="sheet", topic="Computing", asked="Quantum Computing").json()["artifact"]
    assert db.retrievals[-1]["query"] == "Quantum Computing" and "COURSE PASSAGES" not in writer.prompts[0]
    assert off["topic"] == "Quantum Computing" and "asked for: Quantum Computing" in writer.prompts[0]
    on = _make(kind="sheet", topic="Computing", asked="computing").json()["artifact"]
    assert on["topic"] == "Computing" and "COURSE PASSAGES" in writer.prompts[1]


def test_an_answer_that_does_not_fit_goes_back_once_with_the_problem(db, guard, writer):
    bad = json.loads(json.dumps(E2E_TUTOR_ARTIFACTS["trace"]))
    bad["steps"][1]["line"] = 99
    writer.answers.extend([bad, E2E_TUTOR_ARTIFACTS["trace"]])
    r = _make(kind="trace", topic="factorial")
    assert r.status_code == 200, r.text
    assert r.json()["artifact"]["content"]["code"].startswith("def fact")


def test_a_writer_that_never_fits_or_fails_stores_nothing(db, guard, writer):
    writer.answers.extend(["no json here"] * 3)
    res = _make()
    assert res.status_code == 502
    writer.answers.append(RuntimeError("provider down"))
    res = _make()
    assert res.status_code == 502
    assert db.rows["tutor_artifacts"] == []


def test_a_session_that_is_not_theirs_is_dropped_not_trusted(db, guard, writer):
    writer.answers.append(E2E_TUTOR_ARTIFACTS["sheet"])
    art = _make(kind="sheet", session_id="ses-theirs").json()["artifact"]
    assert art["session_id"] is None


def test_the_integrity_guard_refuses_and_withholds(db, writer, monkeypatch):
    refused = StubGuard(refused=True)
    monkeypatch.setattr(generation.integrity_guard, "open_guard", lambda *a, **k: refused)
    r = _make()
    assert r.status_code == 409 and writer.prompts == []  # no model ran
    held = StubGuard(withhold=True)
    monkeypatch.setattr(generation.integrity_guard, "open_guard", lambda *a, **k: held)
    writer.answers.append(E2E_TUTOR_ARTIFACTS["example"])
    res = _make()
    assert res.status_code == 409
    assert db.rows["tutor_artifacts"] == []
    assert any("Base case" in t for t in held.screened)  # the artifact itself was scanned


@pytest.mark.parametrize(("kind", "rung"), [("example", 4), ("trace", 4), ("diagram", 2), ("sheet", 2)])
def test_a_make_during_an_open_check_counts_as_help_at_its_ladder_step(db, guard, writer, kind, rung):
    """Spec §13 A156: made all the same, and a help row on every open check."""
    db.open_checks = [("ses-mine", "qh-open"), ("ses-other-tab", "qh-probe")]
    writer.answers.append(E2E_TUTOR_ARTIFACTS[kind])
    r = _make(kind=kind)  # no session named: the open checks are the course's, not the request's
    assert r.status_code == 200, r.text
    assert r.json()["artifact"]["check_help"] == {"rung": rung, "checks": 2}
    assert db.help == [(ME, "qh-open", rung, "outside", "ses-mine"), (ME, "qh-probe", rung, "outside", "ses-other-tab")]
    assert len(db.rows["tutor_artifacts"]) == 1


def test_no_open_check_costs_nothing_and_a_withheld_artifact_charges_nothing(db, guard, writer, monkeypatch):
    writer.answers.append(E2E_TUTOR_ARTIFACTS["example"])
    assert _make().json()["artifact"]["check_help"] is None and db.help == []
    db.open_checks = [("ses-mine", "qh-open")]
    monkeypatch.setattr(generation.integrity_guard, "open_guard", lambda *a, **k: StubGuard(withhold=True))
    writer.answers.append(E2E_TUTOR_ARTIFACTS["example"])
    assert _make().status_code == 409 and db.help == []  # the guard's own row is the cost of a withholding


def test_help_that_cannot_be_recorded_makes_nothing(db, guard, writer, monkeypatch):
    db.open_checks = [("ses-mine", "qh-open")]

    def lost(*a, **k):
        raise RuntimeError("ledger down")

    monkeypatch.setattr(generation, "record_help", lost)
    writer.answers.append(E2E_TUTOR_ARTIFACTS["example"])
    assert _make().status_code == 503 and db.rows["tutor_artifacts"] == []
    monkeypatch.setattr(generation, "_open_checks", lost)
    writer.answers.append(E2E_TUTOR_ARTIFACTS["example"])
    assert _make().status_code == 503 and db.rows["tutor_artifacts"] == []


def test_a_course_they_are_not_in_and_a_full_shelf_are_refused(db, guard, writer):
    res = _make(course_id="course-other")
    assert res.status_code == 404
    for i in range(store.PER_COURSE_MAX):
        db.rows["tutor_artifacts"].append({"id": f"x{i}", "user_id": ME, "course_id": "course-cs"})
    res = _make()
    assert res.status_code == 409
    assert writer.prompts == []


def test_delete_takes_only_your_own_artifact(db, guard, writer):
    writer.answers.append(E2E_TUTOR_ARTIFACTS["diagram"])
    mine = _make(kind="diagram", topic="arrays").json()["artifact"]["id"]
    db.rows["tutor_artifacts"].append({"id": "theirs", "user_id": OTHER, "course_id": "course-cs"})
    theirs = client.delete("/api/learn/artifacts/theirs", params={"user_id": ME})
    assert theirs.status_code == 404
    own = client.delete(f"/api/learn/artifacts/{mine}", params={"user_id": ME})
    assert own.json() == {"deleted": True}
    assert [r["id"] for r in db.rows["tutor_artifacts"]] == ["theirs"]


def test_every_route_checks_the_caller(db, guard, monkeypatch):
    with patch("routes.tutor_artifacts.require_self", side_effect=HTTPException(403, "Forbidden")):
        assert client.get(f"/api/learn/artifacts/{ME}", params={"course_id": "course-cs"}).status_code == 403
        assert client.get(f"/api/learn/artifacts/{ME}/mistakes", params={"course_id": "course-cs"}).status_code == 403
        res = client.delete("/api/learn/artifacts/x", params={"user_id": ME})
        assert res.status_code == 403
        res = client.put("/api/learn/artifacts/x/attempt", json={"user_id": ME, "attempt_id": "a"})
        assert res.status_code == 403
    assert db.rows["tutor_artifacts"] == []


def test_a_practice_sets_quiz_is_linked_through_its_route(db, guard, monkeypatch):
    monkeypatch.setattr("services.tutor_artifacts.references.table", db.table)
    row = store.create(ME, course_id="course-cs", session_id=None, kind="practice", title="Practice: Stacks",
                       topic="Stacks", content={"concept_ids": ["n-stack"], "concept_name": "Stacks"})
    db.rows["quiz_attempts"].append({"id": "att-1", "user_id": ME, "concept_node_id": "n-stack"})
    res = client.put(f"/api/learn/artifacts/{row['id']}/attempt", json={"user_id": ME, "attempt_id": "att-1"})
    assert res.status_code == 200 and res.json()["artifact"]["content"]["attempt_id"] == "att-1"
    res = client.put(f"/api/learn/artifacts/{row['id']}/attempt", json={"user_id": ME, "attempt_id": "att-9"})
    assert res.status_code == 409


# ── the mistake log ─────────────────────────────────────────────────────────


def _quiz(db: FakeDB, attempt_id: str, *, node: str, finished: bool, questions: list[dict], answers: list[tuple[int, int, bool]]):
    sealed = encryption.encrypt_json(questions, bind=encryption.bind("quiz_attempts", "questions_json", attempt_id))
    db.rows["quiz_attempts"].append({"id": attempt_id, "user_id": ME, "concept_node_id": node, "questions_json": sealed,
                                     "completed_at": "2026-11-29T10:00:00Z" if finished else None})
    for index, selected, correct in answers:
        db.rows["quiz_responses"].append({"attempt_id": attempt_id, "question_index": index,
                                          "selected_index": selected, "is_correct": correct})


def _mc(question: str, right: int, explanation: str | None = "Because.") -> dict:
    return {"question": question, "type": "multiple_choice", "explanation": explanation,
            "options": [{"label": label, "text": f"opt {label}", "correct": i == right} for i, label in enumerate("ABCD")]}


def test_the_mistake_log_lists_wrong_answers_of_finished_quizzes_only(db, guard):
    db.rows["graph_nodes"] += [{"id": "n-rec", "user_id": ME, "course_id": "course-cs", "concept_name": "Recursion"},
                               {"id": "n-other", "user_id": ME, "course_id": "course-x", "concept_name": "Elsewhere"}]
    _quiz(db, "qa1", node="n-rec", finished=True,
          questions=[_mc("What stops recursion?", 1), _mc("Right one", 0),
                     {"question": "Explain", "type": "short_answer", "options": []}],
          answers=[(0, 2, False), (1, 0, True), (2, 0, False)])
    _quiz(db, "qa2", node="n-rec", finished=False, questions=[_mc("Open quiz", 0)], answers=[(0, 1, False)])
    _quiz(db, "qa3", node="n-other", finished=True, questions=[_mc("Other course", 0)], answers=[(0, 1, False)])
    r = client.get(f"/api/learn/artifacts/{ME}/mistakes", params={"course_id": "course-cs"})
    assert r.status_code == 200, r.text
    assert r.json()["mistakes"] == [{
        "id": "qa1:0", "concept": "Recursion", "when": "2026-11-29T10:00:00Z", "question": "What stops recursion?",
        "yours": "C. opt C", "right": "B. opt B", "why": "Because.", "source": "quiz",
    }]
    assert guard.screened  # screened before it was served


def test_a_mistake_stating_an_open_checks_key_is_dropped(db, monkeypatch):
    held = StubGuard(withhold=True)
    monkeypatch.setattr(generation.integrity_guard, "open_guard", lambda *a, **k: held)
    db.rows["graph_nodes"].append({"id": "n-rec", "user_id": ME, "course_id": "course-cs", "concept_name": "Recursion"})
    _quiz(db, "qa1", node="n-rec", finished=True, questions=[_mc("Q", 0)], answers=[(0, 1, False)])
    assert client.get(f"/api/learn/artifacts/{ME}/mistakes", params={"course_id": "course-cs"}).json() == {"mistakes": []}


def test_a_hidden_sections_kinds_are_neither_listed_nor_their_log_served(db, guard, monkeypatch):
    """The owner's plan (2026-12-06), step 1b: each kind follows its own
    section's flag (services/tutor_artifacts/kinds.py). While Quiz is hidden a
    practice set made in a chat is not listed and the mistake log (quiz
    misses) 404s before anything is read; while Study is hidden a deck is not
    listed. The Tutor's own lessons stay."""
    for i, kind in enumerate(("practice", "flashcards", "sheet")):
        db.rows["tutor_artifacts"].append({"id": f"a{i}", "user_id": ME, "course_id": "course-cs", "kind": kind,
                                           "created_at": f"2026-11-30T00:00:0{i}+00:00"})
    on: set[str] = set()
    monkeypatch.setattr("services.feature_flags.flag_on", lambda key, uid: key in on)

    def listed() -> list[str]:
        r = client.get(f"/api/learn/artifacts/{ME}", params={"course_id": "course-cs"})
        assert r.status_code == 200, r.text
        return sorted(a["kind"] for a in r.json()["artifacts"])

    def mistakes() -> int:
        return client.get(f"/api/learn/artifacts/{ME}/mistakes", params={"course_id": "course-cs"}).status_code

    assert listed() == ["flashcards", "practice", "sheet"] and mistakes() == 200
    on.add("hide_quiz")
    guard.screened.clear()
    assert listed() == ["flashcards", "sheet"] and mistakes() == 404
    assert guard.screened == []  # the log was never read
    on.add("hide_study")
    assert listed() == ["sheet"]


def test_the_session_line_leaves_out_a_hidden_sections_kinds(monkeypatch):
    """Phase 2 (owner, 2026-12-06): the session list's line names what a
    session made only while its section is shown, as the list does."""
    import asyncio

    rows = [{"session_id": "s1", "kind": k} for k in ("flashcards", "sheet", "guide", "practice")]

    class _T:
        async def aselect(self, *a, **k):
            return [dict(r) for r in rows]

    monkeypatch.setattr(store, "table", lambda name: _T())
    on: set[str] = set()
    monkeypatch.setattr("services.feature_flags.flag_on", lambda key, uid: key in on)
    assert asyncio.run(store.akinds_by_session(ME, ["s1"])) == {"s1": ["flashcards", "sheet", "guide", "practice"]}
    on.add("hide_study")
    assert asyncio.run(store.akinds_by_session(ME, ["s1"])) == {"s1": ["sheet", "practice"]}


def test_there_is_no_route_that_makes_an_artifact():
    """Artifacts are made in the conversation (services/tutor_artifacts/chat.py);
    the pane's old direct make (POST /api/learn/artifacts) is gone."""
    from routes import tutor_artifacts as route

    assert all("POST" not in getattr(r, "methods", set()) for r in route.router.routes)
    assert client.post("/api/learn/artifacts", json={}).status_code in (404, 405)


def test_optional_artifact_fields_are_kept_and_cleaned():
    """A worked example's result, a step-through's line tags and a cheat
    sheet's template (the design's result bar, tagged code, template block):
    optional; a tag on a line the code lacks, an empty or non-string-shaped
    tag set, and an over-long label are cleaned, never an error."""
    import json as _json

    from models.tutor_artifact import LINE_TAG_MAX, parse_artifact

    _, example = parse_artifact("example", _json.dumps({
        "problem": "p", "steps": [{"title": "a", "math": "1", "why": "w"}, {"title": "b", "math": "2", "why": "w"}],
        "result": "It returns 2."}), fallback_title="t")
    assert example["result"] == "It returns 2."
    _, trace = parse_artifact("trace", _json.dumps({
        "code": "a\nb\nc", "steps": [{"line": 0, "frames": [{"call": "f()", "state": "running"}], "caption": "x"},
                                     {"line": 2, "frames": [{"call": "f()", "state": "returned", "value": "1"}], "caption": "y"}],
        "tags": {"2": "x" * 40, "0": "base case", "9": "past the end", "one": "not a line", "1": "  "}}), fallback_title="t")
    assert trace["tags"] == {"0": "base case", "2": "x" * LINE_TAG_MAX}
    _, bare = parse_artifact("trace", _json.dumps({
        "code": "a\nb", "steps": [{"line": 0, "frames": [{"call": "f()", "state": "running"}], "caption": "x"},
                                  {"line": 1, "frames": [{"call": "f()", "state": "running"}], "caption": "y"}],
        "tags": ["not", "a", "dict"]}), fallback_title="t")
    assert bare["tags"] == {}
    _, sheet = parse_artifact("sheet", _json.dumps({
        "takeaways": ["one"], "template": {"title": "Shape", "code": "def f(n):\n    return f(n - 1)", "tags": {"1": "step"}}}),
        fallback_title="t")
    assert sheet["template"] == {"title": "Shape", "code": "def f(n):\n    return f(n - 1)", "tags": {"1": "step"}}
    _, plain = parse_artifact("sheet", _json.dumps({"takeaways": ["one"]}), fallback_title="t")
    assert "template" not in plain
    with pytest.raises(ValueError):
        parse_artifact("sheet", _json.dumps({"takeaways": ["one"], "template": {
            "title": "Long", "code": "\n".join(["x"] * 17)}}), fallback_title="t")


# ── what the writer cannot get wrong (validators, not the prompt) ───────────


def _trace(frames: list[dict]) -> dict:
    return {"code": "a\nb", "steps": [{"line": 0, "frames": frames, "caption": "x"},
                                      {"line": 1, "frames": frames, "caption": "y"}]}


def test_only_the_top_of_the_stack_runs():
    _, trace = parse_artifact("trace", json.dumps(_trace([
        {"call": "f(3)", "state": "running"}, {"call": "f(2)", "state": "running"},
        {"call": "f(1)", "state": "running"}])), fallback_title="t")
    assert [f["state"] for f in trace["steps"][0]["frames"]] == ["waiting", "waiting", "running"]
    _, trace = parse_artifact("trace", json.dumps(_trace([
        {"call": "f(2)", "state": "running"}, {"call": "f(1)", "state": "returned", "value": "1"}])),
        fallback_title="t")
    assert [f["state"] for f in trace["steps"][0]["frames"]] == ["waiting", "returned"]  # a value is kept
    _, trace = parse_artifact("trace", json.dumps(_trace([
        {"call": "f(2)", "state": "waiting"}, {"call": "f(1)", "state": "waiting"}])), fallback_title="t")
    assert [f["state"] for f in trace["steps"][0]["frames"]] == ["waiting", "running"]


def test_a_diagrams_changed_cells_are_computed_from_the_step_before():
    raw = {"tracks": [{"label": "Bits", "index_from": "RIGHT", "steps": [
        {"cells": [{"label": "0", "on": True}, {"label": "0"}, {"label": "1", "index": "2^0"}], "caption": "1"},
        {"cells": [{"label": "0"}, {"label": "1"}, {"label": "0", "on": False}], "caption": "2"},
        {"cells": [{"label": "0", "on": True}, {"label": "1"}, {"label": "1"}, {"label": "1"}], "caption": "3"},
    ]}, {"label": "Other", "steps": [{"cells": [{"label": "x", "index": "a very long place"}], "caption": "x"}]}]}
    _, body = parse_artifact("diagram", json.dumps(raw), fallback_title="t")
    bits, other = body["tracks"]
    assert [[c["on"] for c in s["cells"]] for s in bits["steps"]] == [
        [False, False, False],  # the first step changes nothing
        [False, True, True],  # exactly the values that differ from step 1
        [False, False, True, True],  # a place the step before lacked counts as changed
    ]
    assert bits["index_from"] == "right" and other["index_from"] == "left"
    assert bits["steps"][0]["cells"][2]["index"] == "2^0" and "index" not in bits["steps"][0]["cells"][0]
    assert other["steps"][0]["cells"][0]["index"] == "a very l"  # a place name is a short label
    assert body["table_title"] == "" and body["rows"] == []


def test_a_diagrams_table_title_is_the_writers_and_goes_with_its_table():
    raw = json.loads(json.dumps(E2E_TUTOR_ARTIFACTS["diagram"]))
    raw["table_title"] = "Range of each format"
    _, body = parse_artifact("diagram", json.dumps(raw), fallback_title="t")
    assert body["table_title"] == "Range of each format"
    raw["columns"] = []
    _, body = parse_artifact("diagram", json.dumps(raw), fallback_title="t")
    assert body["table_title"] == "" and body["rows"] == []


def test_a_sheets_traps_say_where_they_came_from():
    _, sheet = parse_artifact("sheet", json.dumps({"takeaways": ["x"], "traps": [{"title": "t", "fix": "f"}],
                                                   "traps_source": "mistakes"}), fallback_title="t")
    assert sheet["traps_source"] == "mistakes"
    for said in ("MISTAKES?", None, "both"):
        _, sheet = parse_artifact("sheet", json.dumps({"takeaways": ["x"], "traps": [{"title": "t", "fix": "f"}],
                                                       "traps_source": said}), fallback_title="t")
        assert sheet["traps_source"] == "general"
    _, sheet = parse_artifact("sheet", json.dumps({"takeaways": ["x"], "traps_source": "mistakes"}), fallback_title="t")
    assert sheet["traps_source"] == "general"  # no traps, no source


def test_a_sheet_made_without_mistakes_never_says_its_traps_are_theirs(db, guard, writer):
    writer.answers.append({**E2E_TUTOR_ARTIFACTS["sheet"], "traps_source": "mistakes"})
    r = _make(kind="sheet", topic="recursion")
    assert r.status_code == 200, r.text
    assert r.json()["artifact"]["content"]["traps_source"] == "general"


def test_the_writer_reads_the_students_own_words_when_given():
    prompt = generation._prompt("example", "Two's Complement", [], [],
                                "work through converting -37 into 8-bit two's complement")
    head, envelope = prompt.split("MATERIAL:", 1)
    assert "converting -37" in envelope and "converting -37" not in head
    assert "Two's Complement" in envelope


def test_open_check_rungs_are_the_ladders():
    """A diagram and a cheat sheet log the ladder's H2, an example and a trace
    its H4; generation.py writes H2 as a number (the ladder is PKG-06)."""
    from learning.ladder import Rung
    from services.tutor_artifacts.generation import OPEN_CHECK_RUNG

    assert OPEN_CHECK_RUNG == {"example": Rung.H4, "trace": Rung.H4, "diagram": Rung.H2, "sheet": Rung.H2}


# ── the shelf: what counts toward the cap (services/tutor_artifacts/shelf.py) ──


def _ref(db, rid: str, kind: str, content: dict, *, at: int = 0) -> None:
    """A reference row as a chat stores it (content sealed to its id)."""
    db.rows["tutor_artifacts"].append({
        "id": rid, "user_id": ME, "course_id": "course-cs", "kind": kind, "session_id": None,
        "title": None, "topic": None, "created_at": f"2026-11-30T00:01:{at:02d}+00:00",
        "content": encryption.encrypt_json(content, bind=encryption.bind("tutor_artifacts", "content", {"id": rid})),
    })


def test_every_reference_kind_has_a_target_reader():
    from models.tutor_artifact import REF_KINDS

    assert set(shelf._READERS) == set(REF_KINDS)


def test_a_reference_whose_target_is_gone_is_not_listed(db, guard):
    db.rows["study_guides"].append({"id": "g-live", "user_id": ME})
    db.rows["flashcards"].append({"id": "c-live", "user_id": ME})
    db.rows["graph_nodes"].append({"id": "n-live", "user_id": ME})
    _ref(db, "guide-live", "guide", {"guide_id": "g-live"}, at=1)
    _ref(db, "guide-gone", "guide", {"guide_id": "g-gone"}, at=2)
    _ref(db, "deck-live", "flashcards", {"topic": "Stacks", "count": 2, "card_ids": ["c-gone", "c-live"]}, at=3)
    _ref(db, "deck-gone", "flashcards", {"topic": "Queues", "count": 1, "card_ids": ["c-gone"]}, at=4)
    _ref(db, "practice-gone", "practice", {"concept_ids": ["n-gone"], "concept_name": "Heaps"}, at=5)
    _ref(db, "practice-live", "practice", {"concept_ids": ["n-live"], "concept_name": "Trees"}, at=6)
    # a deck that names no cards cannot be checked: it is kept
    _ref(db, "deck-unknown", "flashcards", {"topic": "Lists", "count": 0, "card_ids": []}, at=7)
    db.rows["study_guides"].append({"id": "g-gone", "user_id": OTHER})  # someone else's guide is not theirs
    r = client.get(f"/api/learn/artifacts/{ME}", params={"course_id": "course-cs"})
    assert r.status_code == 200, r.text
    assert sorted(a["id"] for a in r.json()["artifacts"]) == ["deck-live", "deck-unknown", "guide-live", "practice-live"]
    assert len(db.rows["tutor_artifacts"]) == 7  # a list deletes nothing


def test_a_target_that_cannot_be_read_keeps_its_references(db, guard, monkeypatch):
    _ref(db, "guide-1", "guide", {"guide_id": "g-1"})
    monkeypatch.setattr(shelf, "existing_guide_ids", lambda uid, ids: None)
    assert [a["id"] for a in store.list_artifacts(ME, "course-cs")] == ["guide-1"]

    def down(name):
        raise RuntimeError("PostgREST down")

    monkeypatch.setattr(shelf, "table", down)
    _ref(db, "deck-1", "flashcards", {"topic": "Stacks", "count": 1, "card_ids": ["c-1"]}, at=1)
    assert shelf.gone(ME, store.list_artifacts(ME, "course-cs")) == set()


def test_a_full_shelf_drops_its_dangling_references_and_makes_room(db, guard, writer):
    for i in range(store.PER_COURSE_MAX - 2):
        db.rows["tutor_artifacts"].append({"id": f"x{i}", "user_id": ME, "course_id": "course-cs", "kind": "sheet"})
    db.rows["study_guides"].append({"id": "g-live", "user_id": ME})
    _ref(db, "guide-live", "guide", {"guide_id": "g-live"})
    _ref(db, "guide-gone", "guide", {"guide_id": "g-deleted"}, at=1)
    writer.answers.append(E2E_TUTOR_ARTIFACTS["example"])
    res = _make()
    assert res.status_code == 200, res.text
    ids = {r["id"] for r in db.rows["tutor_artifacts"]}
    assert "guide-gone" not in ids and "guide-live" in ids
    assert len(ids) == store.PER_COURSE_MAX


def test_a_full_shelf_of_live_artifacts_says_where_to_delete(db, guard, writer):
    for i in range(store.PER_COURSE_MAX - 1):
        db.rows["tutor_artifacts"].append({"id": f"x{i}", "user_id": ME, "course_id": "course-cs", "kind": "sheet"})
    db.rows["study_guides"].append({"id": "g-live", "user_id": ME})
    _ref(db, "guide-live", "guide", {"guide_id": "g-live"})
    with pytest.raises(TutorArtifactError) as raised:
        store.assert_room(ME, "course-cs")
    assert raised.value.status == 409 and raised.value.reason == "full"
    assert "Open Artifacts and delete one" in raised.value.detail
    assert len(db.rows["tutor_artifacts"]) == store.PER_COURSE_MAX  # nothing live is ever dropped


def test_a_hidden_sections_rows_are_not_on_the_shelf(db, guard, monkeypatch):
    for i in range(store.PER_COURSE_MAX):
        db.rows["tutor_artifacts"].append({"id": f"d{i}", "user_id": ME, "course_id": "course-cs", "kind": "flashcards"})
    monkeypatch.setattr("services.feature_flags.flag_on", lambda key, uid: key == "hide_study")
    store.assert_room(ME, "course-cs")  # sixty decks, none of them on the shelf while Study is hidden
    monkeypatch.setattr("services.feature_flags.flag_on", lambda key, uid: False)
    with pytest.raises(TutorArtifactError):
        store.assert_room(ME, "course-cs")


def test_deleting_a_reference_removes_only_the_reference(db, guard):
    db.rows["study_guides"].append({"id": "g-1", "user_id": ME})
    _ref(db, "guide-1", "guide", {"guide_id": "g-1"})
    # someone else asking (past require_self, which the route test above pins) finds no such artifact
    assert client.delete("/api/learn/artifacts/guide-1", params={"user_id": OTHER}).status_code == 404
    assert [r["id"] for r in db.rows["tutor_artifacts"]] == ["guide-1"]
    assert client.delete("/api/learn/artifacts/guide-1", params={"user_id": ME}).json() == {"deleted": True}
    assert db.rows["tutor_artifacts"] == [] and db.rows["study_guides"] == [{"id": "g-1", "user_id": ME}]
    assert client.delete("/api/learn/artifacts/guide-1", params={"user_id": ME}).status_code == 404
