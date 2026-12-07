"""The Quiz v2 seed (docs/design/quiz-v2-takeover.md §5e, §10b: "static, no-LLM").

Four promises, each checked against the REAL quiz v2 code rather than a copy of
its rules:

* every seeded item is valid by the pipeline's own validator, all 26 types are
  present, and every deterministic answer re-grades to what was stored;
* the rows are the writer's rows (sealed with the right bind, readable by the
  real `store` readers, so `sessions.render` / the retry planner / the
  quick-review plan see the states the frames need);
* the learner state really makes concepts due (and others not);
* a seed replaces rather than stacks, and wipes every table it writes.

No model, no network, no database: a small in-memory PostgREST stand-in.
"""
from __future__ import annotations

import json
from collections import defaultdict
from copy import deepcopy
from datetime import datetime, timedelta, timezone

import pytest

from learning import learner_state as learner_state_mod
from learning.shown_mastery import shown_mastery
from services import account_wipe
from services.account_seed import quiz_v2_rows, seeder
from services.account_seed.packs import PACKS
from services.account_seed.packs.biology_quiz_v2 import FRAMES, QUIZ_V2
from services.encryption import bind, decrypt_json
from services.quiz_v2 import (
    catalog,
    checking,
    grading,
    reviews as review_rules,
    retry as retry_rules,
    store,
    types,
    wire,
)
from services.quiz_v2 import items as item_service
from services.quiz_v2 import planner
from services.quiz_v2 import sessions as session_service

USER = "user_seed_quiz_v2"
TODAY = datetime.now(timezone.utc).date()  # the due maths reads the real clock
BIO = PACKS["biology"]
BI108 = next(c for c in BIO.courses if c.code == "CAS BI 108")


# ── in-memory PostgREST stand-in ─────────────────────────────────────────────


def _match(stored, expr: str) -> bool:
    if expr.startswith("in.("):
        return str(stored) in expr[4:-1].split(",")
    if expr in ("is.true", "is.false"):
        return stored is (expr == "is.true")
    if expr == "is.null":
        return stored is None
    if expr.startswith("gte."):
        return str(stored) >= expr[4:]
    if expr == "not.is.null":
        return stored is not None
    return str(stored) == expr.removeprefix("eq.")


class FakeDB:
    def __init__(self):
        self.rows: dict[str, list[dict]] = defaultdict(list)
        self.log: list[tuple[str, str]] = []

    def table(self, name):
        db = self

        class Handle:
            def _read(self, filters):
                return [r for r in db.rows[name]
                        if all(_match(r.get(k), v) for k, v in (filters or {}).items())]

            def select(self, columns="*", filters=None, order=None, limit=None, **_):
                rows = self._read(filters)
                if order:
                    col, _, direction = order.partition(".")
                    rows = sorted(rows, key=lambda r: (r.get(col) is None, r.get(col)),
                                  reverse=direction == "desc")
                return deepcopy(rows[:limit] if limit else rows)

            def insert(self, data):
                batch = data if isinstance(data, list) else [data]
                if isinstance(data, list):
                    assert len({frozenset(r) for r in batch}) == 1, (
                        f"{name}: PostgREST batch rows must share one key set")
                db.rows[name].extend(deepcopy(batch))
                db.log.append((name, "insert"))
                return deepcopy(batch)

            def update(self, data, filters, **_):
                hit = self._read(filters)
                for r in hit:
                    r.update(deepcopy(data))
                db.log.append((name, "update"))
                return deepcopy(hit)

            def upsert(self, data, on_conflict="id", **_):
                hit = self._read({k: f"eq.{data[k]}" for k in on_conflict.split(",")})
                if hit:
                    for r in hit:
                        r.update(deepcopy(data))
                    return deepcopy(hit)
                row = {"id": f"{name}-auto-{len(db.rows[name])}", **deepcopy(data)}
                db.rows[name].append(row)
                return [deepcopy(row)]

        return Handle()


@pytest.fixture
def seeded(monkeypatch):
    """The real biology pack seeded into the fake, through `seed_account`."""
    db = FakeDB()
    db.rows["users"].append({"id": USER, "onboarding_completed": False, "deleted_at": None})
    db.rows["user_profiles"].append({"user_id": USER, "name": "enc-name", "majors": []})
    for i, course in enumerate(BIO.courses):
        db.rows["courses"].append({"id": f"course-{i}", "school_id": "bu",
                                   "course_code": course.code, "course_name": course.name})
    # The real wipe, over the same fake: re-seeding must REPLACE.
    def wipe(user_id):
        removed = {}
        for name in ("learner_state", "mastery_xp_events", "quiz_v2_sessions",
                     "quiz_v2_items", "quiz_v2_item_responses", "graph_nodes",
                     "documents", "xp_events"):
            removed[name] = len(db.rows[name])
            db.rows[name].clear()
        return removed

    from services import account_bundle

    monkeypatch.setattr(seeder, "wipe_account_data", wipe)
    monkeypatch.setattr(seeder, "table", db.table)
    monkeypatch.setattr(account_bundle, "table", db.table)
    monkeypatch.setattr(store, "table", db.table)
    monkeypatch.setattr(seeder, "current_term", lambda today=None: {
        "id": "fall-2026", "start_date": (TODAY - timedelta(days=40)).isoformat(),
        "end_date": (TODAY + timedelta(days=60)).isoformat()})
    monkeypatch.setattr(seeder, "resolve_offering",
                        lambda course_id, term_id=None, **kw: f"off-{course_id}")
    monkeypatch.setattr(seeder, "level_for_xp", lambda xp: 7)
    # The account under review has quiz v2 on; without it the seed writes
    # none of this (test_the_flag_off_seed_writes_no_quiz_v2_state).
    monkeypatch.setattr(seeder, "flag_on", lambda key, user_id=None: key == "quiz_v2")
    seeder.seed_account(USER, "biology", today=TODAY)
    return db


def _all_items():
    return [e for s in QUIZ_V2.sessions for e in s.items]


def _hash(item) -> str:
    return checking.Candidate(
        slot=0, type_key=item.type, payload=_full_payload(item), key=item.key).hash_of()


def _full_payload(item, node_id="node-x"):
    return {**item.payload, "concept": {"id": node_id, "name": item.concept},
            "source": {"kind": "general"}}


# ── the content is valid by the pipeline's own rules ─────────────────────────


def test_every_payload_and_key_passes_the_real_validator():
    for entry in _all_items():
        item = entry.item
        types.validate_item(item.type, _full_payload(item), item.key)


def test_all_26_types_are_seeded():
    assert {e.item.type for e in _all_items()} == set(catalog.TYPE_KEYS)
    assert len(catalog.TYPE_KEYS) == 26


def test_every_stored_answer_parses_as_its_types_answer():
    for entry in _all_items():
        for r in entry.responses:
            if r.grader != "self":
                types.parse_answer(entry.item.type, r.answer)


def test_deterministic_answers_regrade_to_what_was_stored():
    """The stored outcome, credit and feedback are the real grader's."""
    checked = 0
    for entry in _all_items():
        item = entry.item
        for r in entry.responses:
            if r.grader == "self":
                continue
            graded = grading.grade(item.type, _full_payload(item), item.key, r.answer)
            if r.grader == "deterministic":
                assert graded.is_final, (item.type, "was stored as deterministic")
                assert (graded.outcome, graded.credit) == (r.outcome, r.credit), item.type
                assert item_service._feedback_json(
                    graded, None, _full_payload(item)) == json.loads(json.dumps(r.feedback)), item.type
                checked += 1
            elif graded.is_final:
                # An AI-graded row whose answer the deterministic pass would
                # have settled must agree with it.
                assert (graded.outcome, graded.credit) == (r.outcome, r.credit), item.type
    assert checked >= 20


def test_outcomes_span_the_mixed_states_the_summary_needs():
    finished = next(s for s in QUIZ_V2.sessions if s.key == "finished_mixed")
    last = {i.item.type: i.responses[-1].outcome for i in finished.items if i.responses and not i.spare}
    assert {"correct", "partial", "wrong"} <= set(last.values())
    assert any(i.returning and not i.responses for i in finished.items)  # a skipped item
    assert any(r.hints_used for i in finished.items for r in i.responses)  # hinted
    assert any(r.attempt == 2 for i in finished.items for r in i.responses)  # a try-again
    assert any(r.grader == "self" for i in finished.items for r in i.responses)  # ungraded -> self
    assert any(r.round == "retry" for i in finished.items for r in i.responses)  # a retry round


def test_every_frame_note_names_a_seeded_session():
    assert set(FRAMES) == {s.key for s in QUIZ_V2.sessions}


def test_spares_are_isomorphs_of_a_missed_item_and_never_the_same_question():
    for session in QUIZ_V2.sessions:
        main = [i for i in session.items if not i.spare]
        for spare in (i for i in session.items if i.spare):
            same = [m for m in main if (m.item.type, m.item.concept, m.item.difficulty)
                    == (spare.item.type, spare.item.concept, spare.item.difficulty)]
            assert same, (session.key, spare.item.type)
            assert all(m.item.payload != spare.item.payload for m in same)
            # ... and a different QUESTION by the repetition guard's identity
            # (checking.Candidate.hash_of: prompt + options), or no isomorph
            # can ever be assigned (`isomorphs.is_isomorph`)
            spare_hash = _hash(spare.item)
            assert all(_hash(m.item) != spare_hash for m in same)


# ── the rows are the writer's rows ───────────────────────────────────────────


def _rows(db, table):
    return db.rows[table]


def test_seeding_writes_every_v2_table_but_events(seeded):
    created = {t: len(seeded.rows[t]) for t in (
        "quiz_v2_sessions", "quiz_v2_items", "quiz_v2_item_responses",
        "learner_state", "mastery_xp_events")}
    assert created["quiz_v2_sessions"] == 6
    assert created["quiz_v2_items"] == sum(len(s.items) for s in QUIZ_V2.sessions)
    assert created["quiz_v2_item_responses"] == sum(
        len(i.responses) for i in _all_items())
    assert created["learner_state"] == len(QUIZ_V2.reviews)
    assert created["mastery_xp_events"] == 1 + sum(
        1 for i in _all_items() for r in i.responses if r.xp_delta)
    assert "quiz_v2_item_events" not in seeded.rows


def test_ids_follow_the_writers_prefixes(seeded):
    assert all(r["id"].startswith("qs_") for r in _rows(seeded, "quiz_v2_sessions"))
    assert all(r["id"].startswith("qi_") for r in _rows(seeded, "quiz_v2_items"))
    assert all(r["id"].startswith("qr_") for r in _rows(seeded, "quiz_v2_item_responses"))
    assert all(r["id"].startswith("mxp_") for r in _rows(seeded, "mastery_xp_events"))


def test_sealed_columns_open_only_with_their_own_bind(seeded):
    for row in _rows(seeded, "quiz_v2_sessions"):
        plan = decrypt_json(row["plan_json"], bind=bind("quiz_v2_sessions", "plan_json", row))
        assert plan["length"] == row["length"] and plan["types"] == row["types"]
    for row in _rows(seeded, "quiz_v2_items"):
        for column in ("payload_json", "key_json", "hints_json"):
            assert isinstance(row[column], str) and row[column].startswith("enc2:"), column
            decrypt_json(row[column], bind=bind("quiz_v2_items", column, row))
        # a value moved to another cell must not open
        other = _rows(seeded, "quiz_v2_items")[0] if row is not _rows(seeded, "quiz_v2_items")[0] \
            else _rows(seeded, "quiz_v2_items")[1]
        with pytest.raises(Exception):  # noqa: B017 - any refusal is the point
            decrypt_json(row["payload_json"], bind=bind("quiz_v2_items", "payload_json", other))
    for row in _rows(seeded, "quiz_v2_item_responses"):
        for column in ("answer_json", "feedback_json"):
            decrypt_json(row[column], bind=bind("quiz_v2_item_responses", column, row))


def test_stored_items_validate_after_the_round_trip_and_name_real_nodes(seeded):
    nodes = {n["id"]: n["concept_name"] for n in _rows(seeded, "graph_nodes")}
    for row in _rows(seeded, "quiz_v2_items"):
        payload = decrypt_json(row["payload_json"], bind=bind("quiz_v2_items", "payload_json", row))
        key = decrypt_json(row["key_json"], bind=bind("quiz_v2_items", "key_json", row))
        types.validate_item(row["type"], payload, key)
        assert payload["concept"] == {"id": row["concept_node_id"],
                                      "name": nodes[row["concept_node_id"]]}
        hints = decrypt_json(row["hints_json"], bind=bind("quiz_v2_items", "hints_json", row))
        assert len(hints["hints"]) == 3
        assert row["recommended_ms"] == catalog.BY_KEY[row["type"]].recommended_ms
        assert row["question_hash"] and len(row["question_hash"]) == 16


def test_row_columns_are_exactly_the_writers(seeded):
    """No invented column: each row's keys are a subset of what the store
    selects/inserts (a parallel schema would fail PostgREST on the real DB)."""
    session_cols = set(store.SESSION_COLS.split(",")) | {"plan_json"}
    assert set(_rows(seeded, "quiz_v2_sessions")[0]) <= session_cols
    item_cols = set(store.ITEM_PUBLIC_COLS.split(",")) | {"payload_json", "key_json", "hints_json"}
    assert set(_rows(seeded, "quiz_v2_items")[0]) <= item_cols
    response_cols = set(store.RESPONSE_COLS.split(","))
    assert set(_rows(seeded, "quiz_v2_item_responses")[0]) <= response_cols


# ── what the real readers see ─────────────────────────────────────────────────


def _session(db, key):
    """The seeded session for a pack session key (matched by shape)."""
    seed = next(s for s in QUIZ_V2.sessions if s.key == key)
    created = TODAY - timedelta(days=seed.days_ago)
    return next(r for r in _rows(db, "quiz_v2_sessions")
                if r["created_at"].startswith(created.isoformat()) and r["entry"] == seed.entry
                and r["status"] == seed.status and r["preset"] == seed.preset)


def test_finished_session_totals_equal_the_summary_services(seeded):
    row = _session(seeded, "finished_mixed")
    rendered = session_service.render(row["id"], user_id=USER)
    items = rendered["items"]
    # `wire.complete`'s score, computed from the same render it uses.
    answered = [i for i in items if i.get("responses")]
    correct = sum(1 for i in answered if i["responses"][-1].get("outcome") == "correct")
    assert (correct, len(answered), len(items)) == (6, 11, 12)
    assert row["status"] == "completed" and row["completed_at"] and row["started_at"]
    every_response = [r for i in items for r in i["responses"]]
    retry = store.responses_for([str(i["id"]) for i in store.session_items(row["id"], spares=True)])
    all_rows = every_response + [r for rs in retry.values() for r in rs]
    assert row["xp_delta"] == sum(int(r["xp_delta"]) for r in all_rows)
    assert row["elapsed_ms"] == sum(int(r["time_ms"]) for r in all_rows)
    assert row["budget_ms"] == catalog.session_budget_ms([i["type"] for i in items])
    # the skipped item is owed at the END of the main round, and is the one left
    assert rendered["resume_position"] == items[-1]["position"] and items[-1]["is_returning"]
    assert not items[-1]["responses"]


def test_in_progress_session_resumes_at_its_first_unanswered_item(seeded):
    row = _session(seeded, "in_progress_skipped")
    rendered = session_service.render(row["id"], user_id=USER)
    items = rendered["items"]
    first = next(i for i in items if not i["responses"])
    assert rendered["resume_position"] == first["position"] == 6
    assert first["type"] == "highlight"
    assert [bool(i["responses"]) for i in items] == [True] * 6 + [False] * 6
    assert items[-1]["is_returning"] and items[-1]["type"] == "dialogue"
    assert row["status"] == "in_progress" and row["completed_at"] is None
    assert store.item_counts(row["id"]) == (6, 12)


def test_the_hub_resume_card_shows_the_newest_open_session_per_course(seeded):
    course_id = _session(seeded, "in_progress_skipped")["course_id"]
    since = (datetime.now(timezone.utc) - timedelta(days=store.RESUME_DAYS)).isoformat()
    found = store.resumable_sessions(USER, since_iso=since, limit=1)
    assert found and found[0]["status"] == "in_progress" and found[0]["course_id"] == course_id
    assert found[0]["entry"] == "builder"
    # another course has nothing to resume: the `11-hub-no-resume` frame
    assert store.resumable_sessions(USER, course_id="some-other-course", since_iso=since) == []
    # finished sessions are never offered
    offered = {r["status"] for r in store.resumable_sessions(USER, since_iso=since, limit=20)}
    assert offered <= set(store.RESUMABLE) and "completed" not in offered


def test_retry_round_is_offered_with_an_isomorph_for_every_miss(seeded):
    row = _session(seeded, "retry_offered")
    rendered = session_service.render(row["id"], user_id=USER)
    assert rendered["resume_position"] is None and row["status"] == "in_progress"
    missed = [
        retry_rules.Missed(
            item_id=str(i["id"]), concept_node_id=i.get("concept_node_id") or "",
            type_key=str(i["type"]), wager=str(i["responses"][-1].get("wager") or ""),
            mastery=0.5)
        for i in rendered["items"]
        if i["responses"] and i["responses"][-1].get("outcome") == "wrong"
    ]
    assert len(missed) == 3
    plan = retry_rules.plan_retry(missed)
    pool = store.session_items(row["id"], spares=True)
    assert len(pool) == 3 and all(p["is_spare"] for p in pool)
    spares = wire._spares_for(rendered, pool, plan.retry)  # noqa: SLF001
    assert set(spares) == {m.item_id for m in plan.retry} and len(plan.retry) == 3
    assert not plan.to_review_queue
    # a spare never rides the main round
    assert all(not i["is_spare"] for i in rendered["items"])


def test_retry_session_is_mid_round(seeded):
    row = _session(seeded, "retry_round_midway")
    assert row["status"] == "retry" and row["entry"] == "quick_review"
    pool = store.session_items(row["id"], spares=True)
    answers = store.responses_for([str(p["id"]) for p in pool])
    assert [len(answers.get(str(p["id"]), [])) for p in pool] == [1, 0]
    only = answers[str(pool[0]["id"])][0]
    assert (only["round"], only["wager"]) == ("retry", None)


def test_ready_and_review_sessions(seeded):
    ready = _session(seeded, "ready_preview")
    assert ready["status"] == "ready" and ready["started_at"] is None
    assert store.item_counts(ready["id"]) == (0, 5)
    review = _session(seeded, "quick_review_done")
    assert review["entry"] == "quick_review" and review["status"] == "completed"
    rendered = session_service.render(review["id"], user_id=USER)
    assert all(i["responses"][-1]["outcome"] == "correct" for i in rendered["items"])


# ── due ────────────────────────────────────────────────────────────────────────


def _states(db):
    now = datetime.now(timezone.utc)
    return {r["node_id"]: learner_state_mod._from_row(r, now)  # noqa: SLF001
            for r in _rows(db, "learner_state")}


def test_concepts_are_due_exactly_when_the_seed_says(seeded):
    nodes = {n["concept_name"]: n["id"] for n in _rows(seeded, "graph_nodes")}
    states = _states(seeded)
    now = datetime.now(timezone.utc)
    due = {name for name, node in nodes.items()
           if node in states and review_rules.is_due_state(states[node], now)}
    assert due == {"DNA Replication", "Meiosis", "Gene Regulation in Prokaryotes",
                   "Linkage and Recombination"}
    # a concept the student never studied has no state: not started, not due
    assert nodes["Eukaryotic Gene Regulation"] not in states


def test_quick_review_plan_reads_the_seeded_state(seeded):
    graph = {n["concept_name"]: n for n in _rows(seeded, "graph_nodes")
             if n["course_id"] == _session(seeded, "finished_mixed")["course_id"]}
    states = _states(seeded)
    now = datetime.now(timezone.utc)
    needs = [
        planner.ConceptNeed(
            node_id=n["id"], name=name, mastery=shown_mastery(states.get(n["id"])),
            stale=review_rules.is_due_state(states.get(n["id"]), now))
        for name, n in graph.items()
    ]
    plan = review_rules.plan(needs, states)
    assert plan["due_total"] == 4 and plan["questions"] == 4
    assert [d["name"] for d in plan["due"]] == sorted(
        (d["name"] for d in plan["due"]), key=lambda n: shown_mastery(states[graph[n]["id"]]))
    # not due, but coming within a week: Translation (6 days since review,
    # stability 12) and Photosynthesis (1 day, stability 3)
    assert {u["name"] for u in plan["upcoming"]} == {"Translation", "Photosynthesis"}


def test_the_belief_the_app_reads_is_the_one_the_graph_shows(seeded):
    scores = {n["id"]: n["mastery_score"] for n in _rows(seeded, "graph_nodes")}
    for node_id, state in _states(seeded).items():
        assert abs(state.p_known - scores[node_id]) < 0.02, node_id


def test_mastery_xp_ledger_agrees_with_its_cache_and_the_answers(seeded):
    ledger = _rows(seeded, "mastery_xp_events")
    user = _rows(seeded, "users")[0]
    assert ledger[-1]["total_after"] == user["mastery_xp"]
    answers = {r["id"]: r["xp_delta"] for r in _rows(seeded, "quiz_v2_item_responses")}
    rows = [r for r in ledger if r["cause"] == "quiz_answer"]
    assert {r["source_id"] for r in rows} == {rid for rid, xp in answers.items() if xp}
    assert all(r["amount"] == answers[r["source_id"]] for r in rows)
    assert all(r["idempotency_key"] == f"quiz_answer:{r['source_id']}" for r in rows)
    assert len({r["idempotency_key"] for r in ledger}) == len(ledger)
    running = ledger[0]["total_after"]
    for r in ledger[1:]:
        running += r["amount"]
        assert r["total_after"] == running >= 0
    seen = [r["created_at"] for r in ledger]
    assert seen == sorted(seen)
    # the ledger is the total AT SEED TIME; reading it back hours later decays a
    # little further, which is what the next `sync` is for
    assert abs(user["mastery_xp"] - quiz_v2_rows.seeded_mastery_xp(_acc(seeded))) <= 10


def _acc(db):
    acc = quiz_v2_rows.QuizV2Accumulator()
    now = datetime.now(timezone.utc)
    for r in _rows(db, "learner_state"):
        state = learner_state_mod._from_row(r, now)  # noqa: SLF001
        acc.states.append(quiz_v2_rows._StateView(  # noqa: SLF001
            state.p_known, state.n_strong_unassisted, state.opps))
    return acc


def test_nothing_is_dated_in_the_future(seeded):
    now = datetime.now(timezone.utc).isoformat()
    for table, columns in (
        ("quiz_v2_sessions", ("created_at", "started_at", "completed_at")),
        ("quiz_v2_items", ("created_at",)),
        ("quiz_v2_item_responses", ("answered_at",)),
        ("mastery_xp_events", ("created_at",)),
        ("learner_state", ("fsrs_last_review_at", "last_evidence_at")),
    ):
        for row in _rows(seeded, table):
            for column in columns:
                assert row[column] is None or row[column] <= now, (table, column)


# ── replacement, wipe and the schema contract ─────────────────────────────────


def test_seeding_twice_replaces_instead_of_stacking(seeded):
    first = {t: len(seeded.rows[t]) for t in (
        "quiz_v2_sessions", "quiz_v2_items", "quiz_v2_item_responses",
        "learner_state", "mastery_xp_events")}
    first_ids = {r["id"] for r in _rows(seeded, "quiz_v2_sessions")}
    seeder.seed_account(USER, "biology", today=TODAY)
    assert {t: len(seeded.rows[t]) for t in first} == first
    assert first_ids.isdisjoint(r["id"] for r in _rows(seeded, "quiz_v2_sessions"))


def test_every_table_the_seed_writes_is_wiped_first():
    wiped = account_wipe.WIPED_DIRECTLY | set(account_wipe.WIPED_BY_CASCADE)
    for name in seeder.INSERT_ORDER:
        assert name in wiped, f"{name} is seeded but the wipe does not clear it"


V2_TABLES = ("quiz_v2_sessions", "quiz_v2_items", "quiz_v2_item_responses",
             "learner_state", "mastery_xp_events")


def test_the_flag_off_seed_writes_no_quiz_v2_state(seeded, monkeypatch):
    """"Test and review accounts only": an account without `quiz_v2` gets the
    seed it got before quiz v2 existed — above all, no learner_state."""
    assert all(seeded.rows[t] for t in V2_TABLES)
    monkeypatch.setattr(seeder, "flag_on", lambda key, user_id=None: False)
    seeder.seed_account(USER, "biology", today=TODAY)
    assert not any(seeded.rows[t] for t in V2_TABLES)
    # The rest of the seed is untouched by the gate.
    assert seeded.rows["graph_nodes"] and seeded.rows["documents"]


def test_build_rows_writes_quiz_v2_state_only_when_asked():
    courses = [seeder.ResolvedCourse(f"c{i}", f"o{i}", c.name) for i, c in enumerate(BIO.courses)]
    default = seeder.build_rows(USER, BIO, courses, term_start=TODAY - timedelta(days=40), today=TODAY)
    assert not any(default[t] for t in V2_TABLES)


def test_a_pack_without_quiz_v2_state_writes_none():
    rows = seeder.build_rows(
        USER, BIO, [seeder.ResolvedCourse(f"c{i}", f"o{i}", c.name) for i, c in enumerate(BIO.courses)],
        term_start=TODAY - timedelta(days=40), today=TODAY, with_quiz_v2=True)
    assert rows["quiz_v2_sessions"] and rows["mastery_xp_events"]
    stripped = BIO.model_copy(update={"courses": [
        c.model_copy(update={"quiz_v2": None}) for c in BIO.courses]})
    none = seeder.build_rows(
        USER, stripped,
        [seeder.ResolvedCourse(f"c{i}", f"o{i}", c.name) for i, c in enumerate(BIO.courses)],
        term_start=TODAY - timedelta(days=40), today=TODAY, with_quiz_v2=True)
    assert not any(none[t] for t in ("quiz_v2_sessions", "quiz_v2_items",
                                     "quiz_v2_item_responses", "learner_state",
                                     "mastery_xp_events"))


def test_only_the_biology_pack_declares_quiz_v2_state():
    declaring = [(k, c.code) for k, p in PACKS.items() for c in p.courses if c.quiz_v2]
    assert declaring == [("biology", "CAS BI 108")]


def test_schema_rejects_incoherent_sessions():
    from pydantic import ValidationError

    from services.account_seed.schema import QuizV2Seed

    good = QUIZ_V2.model_dump()
    bad = deepcopy(good)
    bad["sessions"][0]["items"][0]["responses"][0]["wager"] = None  # a main answer needs its wager
    with pytest.raises(ValidationError):
        QuizV2Seed.model_validate(bad)
    bad = deepcopy(good)
    bad["sessions"][1]["days_ago"] = bad["sessions"][0]["days_ago"]
    bad["sessions"][1]["status"] = "in_progress"  # two open sessions on one day
    with pytest.raises(ValidationError):
        QuizV2Seed.model_validate(bad)
    bad = deepcopy(good)
    bad["sessions"][2]["items"] = [i for i in bad["sessions"][2]["items"] if not i["spare"]] + [
        i for i in bad["sessions"][2]["items"] if i["spare"]][::-1][:0]
    QuizV2Seed.model_validate(bad)  # dropping the spares is legal for a completed session


def test_course_rejects_a_concept_the_course_does_not_have():
    from pydantic import ValidationError

    from services.account_seed.schema import Course

    data = BI108.model_dump()
    data["quiz_v2"]["sessions"][0]["items"][0]["item"]["concept"] = "Not A Concept"
    with pytest.raises(ValidationError, match="quiz_v2 concept"):
        Course.model_validate(data)
    data = BI108.model_dump()
    data["quiz_v2"]["sessions"][0]["items"][0]["item"]["source_doc"] = "missing.pdf"
    with pytest.raises(ValidationError, match="source_doc"):
        Course.model_validate(data)
    data = BI108.model_dump()
    data["quiz_v2"]["reviews"][0]["concept"] = "Not A Concept"
    with pytest.raises(ValidationError, match="quiz_v2 review"):
        Course.model_validate(data)


def test_the_due_date_is_where_fsrs_says_retention_crosses_the_target(seeded):
    from learning import fsrs

    for row in _rows(seeded, "learner_state"):
        last = datetime.fromisoformat(row["fsrs_last_review_at"])
        due = datetime.fromisoformat(row["fsrs_due_at"])
        expected = fsrs.interval(0.90, row["fsrs_s"])
        assert abs((due - last).total_seconds() / 86400 - expected) < 1e-6
