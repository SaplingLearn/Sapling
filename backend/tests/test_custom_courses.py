"""Custom school + custom courses (services/custom_courses.py, migration
20261212032606_custom_school_courses.sql).

A student types their school's name and courses of their own. A typed course
is private to its owner: nobody else finds or joins it, its chunks are never
shared, and its index partition is its own, never the typed code.
"""
from unittest.mock import MagicMock, patch

import httpx

import pytest
from fastapi.testclient import TestClient

import models
from main import app
from services import chunk_visibility as cv
from services import custom_courses as cc
from services.encryption import bind, decrypt
from services.share_screen import ShareScreen
from tests.test_onboarding_routes import TERM, VALID_PAYLOAD, FakeDB

client = TestClient(app)

U = "user_123"


# ── the partition rule ──────────────────────────────────────────────────────


def test_a_catalog_course_is_partitioned_by_its_code_an_owned_one_by_its_id():
    assert cc.chunk_partition({"id": "c1", "course_code": "CAS CS 111"}) == "CAS CS 111"
    assert cc.chunk_partition(
        {"id": "c2", "course_code": "CAS CS 111", "owner_user_id": U}
    ) == "custom:c2"
    assert cc.chunk_partition({"id": "c3", "course_code": "", "owner_user_id": U}) == "custom:c3"
    assert cc.chunk_partition({"id": "c4", "course_code": ""}) == "c4"  # a codeless catalog course: its id
    assert cc.chunk_partition(None) is None
    assert cc.is_custom_partition("custom:c2")
    assert not cc.is_custom_partition("CAS CS 111") and not cc.is_custom_partition(None)


def test_an_offering_of_a_typed_course_is_private_and_an_unread_one_too(monkeypatch):
    from services import academics

    fake_lookup = MagicMock(return_value="c2")  # has cache_clear, like the lru_cache
    monkeypatch.setattr(academics, "offering_course_id", fake_lookup)
    rows = MagicMock()
    rows.select.return_value = [{"owner_user_id": U}]
    with patch.object(cc, "table", return_value=rows):
        assert cc.offering_is_owned("o1") is True
    rows.select.return_value = [{"owner_user_id": None}]
    with patch.object(cc, "table", return_value=rows):
        assert cc.offering_is_owned("o1") is False
    boom = MagicMock()
    boom.select.side_effect = RuntimeError("down")
    with patch.object(cc, "table", return_value=boom):
        assert cc.offering_is_owned("o1") is True
    assert cc.offering_is_owned(None) is False


def test_an_owned_course_has_no_catalog_entry_and_reads_none():
    from services.tutor import course as tutor_course

    chunks = MagicMock()
    with patch.object(tutor_course, "table", return_value=chunks):
        assert tutor_course._get_catalog_chunk("custom:c2") == ""
    chunks.select.assert_not_called()


def test_the_tutor_and_the_quiz_key_retrieval_on_the_partition_not_the_typed_code():
    from services.quiz import grounding as quiz_grounding
    from services.tutor import course as tutor_course

    rows = MagicMock()
    rows.select.return_value = [
        {"id": "c2", "course_code": "CAS CS 111", "course_name": "Mine", "owner_user_id": U},
    ]
    with patch.object(tutor_course, "table", return_value=rows):
        info = tutor_course._get_course_info("c2")
    assert info["partition"] == "custom:c2" and info["course_code"] == "CAS CS 111"
    with patch.object(quiz_grounding, "table", return_value=rows):
        assert quiz_grounding._course_row("c2").code == "custom:c2"


def test_a_typed_course_is_never_shared_whatever_the_other_gates_say(monkeypatch):
    monkeypatch.setattr(cv, "shares_class_context", lambda uid: True)
    passed = ShareScreen(reason=None)
    shared = cv.decide_visibility(U, shareability=cv.COURSE_MATERIAL, confidence=0.99, screen=passed)
    assert shared == cv.SHARED
    assert cv.decide_visibility(
        U, shareability=cv.COURSE_MATERIAL, confidence=0.99, screen=passed, private_course=True,
    ) == cv.PRIVATE


def test_typed_courses_collapse_by_casefolded_code_and_name():
    out = cc.dedupe_typed([
        {"course_code": " chem  101 ", "course_name": "General Chemistry"},
        {"course_code": "CHEM 101", "course_name": "general chemistry"},
        {"course_code": "", "course_name": "Pottery"},
        {"course_code": "X", "course_name": "   "},
    ])
    assert out == [
        {"course_code": "chem 101", "course_name": "General Chemistry"},
        {"course_code": "", "course_name": "Pottery"},
    ]


def test_the_models_bounds_are_the_services():
    assert models.CUSTOM_COURSE_CODE_MAX == cc.COURSE_CODE_MAX
    assert models.CUSTOM_COURSE_NAME_MAX == cc.COURSE_NAME_MAX
    assert models.CUSTOM_SCHOOL_NAME_MAX == cc.SCHOOL_NAME_MAX


# ── onboarding ──────────────────────────────────────────────────────────────


@pytest.fixture
def db():
    fake = FakeDB()
    with patch("routes.onboarding.table", side_effect=fake.table), \
         patch("services.academics.table", side_effect=fake.table), \
         patch("services.custom_courses.table", side_effect=fake.table), \
         patch("services.legal.table", side_effect=fake.table), \
         patch("routes.onboarding.onboarding_term", return_value=TERM), \
         patch("routes.onboarding.resync_user_chunk_visibility", MagicMock()):
        yield fake


def _post(**changes):
    return client.post("/api/onboarding/profile", json={**VALID_PAYLOAD, **changes})


def _enrolled_course_ids(db) -> set[str]:
    offerings = {o["id"]: o["course_id"] for o in db.rows["course_offerings"]}
    return {offerings[e["offering_id"]] for e in db.rows["enrollments"]}


def test_onboarding_makes_each_typed_course_the_students_own_and_enrolls_it(db):
    res = _post(
        course_ids=[],
        school_name="  Springfield   Community College ",
        custom_courses=[
            {"course_code": "CHEM 101", "course_name": "General Chemistry"},
            {"course_code": "chem 101", "course_name": "general chemistry"},  # a repeat
            {"course_name": "Pottery"},
        ],
    )

    assert res.status_code == 200, res.text
    assert res.json()["courses_linked"] == 2
    owned = [c for c in db.rows["courses"] if c.get("owner_user_id")]
    assert [(c["course_code"], c["course_name"]) for c in owned] == [
        ("CHEM 101", "General Chemistry"), ("", "Pottery"),
    ]
    for c in owned:
        assert c["owner_user_id"] == U and c["school_id"] is None
        # The school is never copied onto the course (it is 🔒 on the profile).
        assert "custom_school_name" not in c
    assert _enrolled_course_ids(db) == {c["id"] for c in owned}
    [profile] = db.rows["user_profiles"]
    assert decrypt(profile["school_name"], bind=bind("user_profiles", "school_name", U)) == (
        "Springfield Community College"
    )


def test_typed_courses_rescue_catalog_picks_that_are_gone(db):
    res = _post(course_ids=["cid-gone"], custom_courses=[{"course_name": "Pottery"}])

    assert res.status_code == 200, res.text
    assert res.json()["courses_linked"] == 1


def test_catalog_and_typed_courses_enroll_together(db):
    res = _post(custom_courses=[{"course_code": "", "course_name": "Pottery"}])

    assert res.status_code == 200, res.text
    assert res.json()["courses_linked"] == 3
    assert {"cid-cs111", "cid-ma225"} <= _enrolled_course_ids(db)


def test_an_old_client_writes_no_school_and_makes_no_course(db):
    res = _post()

    assert res.status_code == 200, res.text
    [profile] = db.rows["user_profiles"]
    assert "school_name" not in profile
    assert not any(c.get("owner_user_id") for c in db.rows["courses"])


def test_another_students_typed_course_is_no_known_course(db):
    db.rows["courses"].append({"id": "theirs", "owner_user_id": "user_other", "school_id": None})

    res = _post(course_ids=["theirs"])

    assert res.status_code == 422
    assert res.json()["detail"]["code"] == "no_known_courses"
    assert db.rows["enrollments"] == []


def test_the_course_cap_counts_both_kinds(db):
    res = _post(
        course_ids=[f"cid-{i}" for i in range(models.ONBOARDING_MAX_COURSES)],
        custom_courses=[{"course_name": "One too many"}],
    )
    assert res.status_code == 422


@pytest.mark.parametrize("bad", [{"course_name": ""}, {"course_name": "x" * 121},
                                 {"course_code": "x" * 33, "course_name": "Ok"}])
def test_a_typed_course_out_of_bounds_is_refused(db, bad):
    assert _post(custom_courses=[bad]).status_code == 422


def test_the_catalog_search_never_returns_a_typed_course():
    seen = {}
    rows = MagicMock()

    def select(columns="*", filters=None, **kw):
        seen.update(filters or {})
        return []

    rows.select.side_effect = select
    with patch("routes.onboarding.table", return_value=rows):
        assert client.get("/api/onboarding/courses", params={"q": "chem"}).status_code == 200
    assert seen["owner_user_id"] == "is.null"


# ── add a typed course later ────────────────────────────────────────────────


class _Courses:
    """`courses`, as custom_courses reads and writes it. ``race`` makes the
    first insert lose to a concurrent one (the unique index's 23505)."""

    def __init__(self, rows=(), race=None):
        self.rows = [dict(r) for r in rows]
        self.race = race
        self.inserted: list[dict] = []

    def table(self, name):
        db = self
        t = MagicMock()
        if name == "courses":
            def select(columns="*", filters=None, **kw):
                filters = filters or {}
                owner = filters.get("owner_user_id", "").removeprefix("eq.")
                name = filters.get("course_name", "ilike.").removeprefix("ilike.")
                return [r for r in db.rows if r.get("owner_user_id") == owner
                        and (not name or r.get("course_name", "").lower() == name.lower())]

            def insert(data):
                if db.race:
                    db.rows.append(db.race)
                    db.race = None
                    from tests.test_onboarding_routes import _pg_error
                    raise _pg_error(409, "23505")
                db.inserted.append(dict(data))
                db.rows.append(dict(data))
                return [data]

            t.select.side_effect = select
            t.insert.side_effect = insert
        return t


def test_add_custom_course_makes_it_then_enrolls_like_add_course():
    fake = _Courses()
    add = MagicMock(return_value={"course_id": "x", "already_existed": False})
    with patch.object(cc, "table", side_effect=fake.table), \
         patch("services.graph_service.add_course", add):
        out = cc.add_custom_course(U, "CHEM 101", "General Chemistry", color="#fff", term="Fall 2026")

    [made] = fake.inserted
    assert made["owner_user_id"] == U and made["school_id"] is None
    assert set(made) == {"id", "owner_user_id", "school_id", "course_code", "course_name"}
    add.assert_called_once_with(U, made["id"], "#fff", None, "Fall 2026")
    assert out == {"course_id": "x", "already_existed": False}


def test_add_custom_course_reuses_the_students_course_with_the_same_code_and_name():
    fake = _Courses(rows=[{"id": "mine", "owner_user_id": U, "course_code": "CHEM 101",
                           "course_name": "General Chemistry"}])
    add = MagicMock(return_value={"course_id": "mine", "already_existed": True, "term": "Fall 2026"})
    with patch.object(cc, "table", side_effect=fake.table), \
         patch("services.graph_service.add_course", add):
        out = cc.add_custom_course(U, "chem 101", "GENERAL chemistry")

    assert fake.inserted == []
    assert add.call_args.args[1] == "mine"
    assert out["already_existed"] is True


def test_a_lost_create_race_lands_on_the_winners_course():
    fake = _Courses(race={"id": "winner", "owner_user_id": U, "course_code": "CHEM 101",
                          "course_name": "General Chemistry"})
    with patch.object(cc, "table", side_effect=fake.table):
        assert cc.ensure_owned_course(U, "chem 101", "general chemistry") == "winner"
    assert fake.inserted == []


def test_the_route_cleans_what_was_typed_and_answers_like_add_course():
    add = MagicMock(return_value={"course_id": "c9", "already_existed": False})
    with patch("routes.graph.add_custom_course", add), \
         patch("routes.graph.enforce_abuse_limit"):
        res = client.post(f"/api/graph/{U}/courses/custom",
                          json={"course_code": "  CHEM   101 ", "course_name": " Chem ", "term": "Fall 2026"})
    assert res.status_code == 200, res.text
    assert res.json() == {"course_id": "c9", "already_existed": False}
    add.assert_called_once_with(U, "CHEM 101", "Chem", color=None, nickname=None, term="Fall 2026", credits=None, description=None)


@pytest.mark.parametrize("body", [{"course_name": ""}, {"course_name": "   "},
                                  {"course_code": "x" * 33, "course_name": "Ok"}])
def test_the_route_refuses_a_nameless_or_oversized_course(body):
    with patch("routes.graph.add_custom_course") as add, patch("routes.graph.enforce_abuse_limit"):
        res = client.post(f"/api/graph/{U}/courses/custom", json=body)
    assert res.status_code == 422
    add.assert_not_called()


def test_catalog_add_refuses_another_students_typed_course_as_unknown():
    from services import graph_service

    rows = MagicMock()
    rows.select.return_value = [{"id": "theirs", "owner_user_id": "user_other"}]
    with patch.object(graph_service, "table", return_value=rows):
        out = graph_service.add_course(U, "theirs")
    assert out == {"course_id": "theirs", "error": "Course not found in catalog"}
    rows.insert.assert_not_called()


def test_a_concurrent_add_of_the_same_course_answers_already_existed(monkeypatch):
    from services import academics, graph_service
    from tests.test_onboarding_routes import _pg_error

    monkeypatch.setattr(academics, "user_offering_ids_for_course", lambda u, c: [])
    monkeypatch.setattr(academics, "onboarding_term", lambda: {"id": "fall-2026"})
    monkeypatch.setattr(academics, "resolve_offering", lambda c, term_id=None, create=False: "o1")
    monkeypatch.setattr(academics, "term_for_offering", lambda o: {"label": "Fall 2026"})
    refresh = MagicMock()
    monkeypatch.setattr(graph_service, "_refresh_course_context", refresh)
    t = MagicMock()
    t.select.side_effect = [[{"id": "c1", "owner_user_id": U}], [{"id": "e-winner"}]]
    t.insert.side_effect = _pg_error(409, "23505")
    with patch.object(graph_service, "table", return_value=t):
        out = graph_service.add_course(U, "c1")
    assert out == {"course_id": "c1", "already_existed": True, "term": "Fall 2026"}
    refresh.assert_not_called()

    # Any other failure is not swallowed.
    t.select.side_effect = [[{"id": "c1", "owner_user_id": U}]]
    t.insert.side_effect = _pg_error(409, "23503")
    with patch.object(graph_service, "table", return_value=t), pytest.raises(httpx.HTTPStatusError):
        graph_service.add_course(U, "c1")


def test_the_enrolled_list_marks_a_typed_course():
    from services import graph_service

    entry = graph_service._course_entry(
        ("c2", graph_service._reshape_enrollment({
            "id": "e1", "offering_id": "o1",
            "course_offerings": {"course_id": "c2", "courses": {
                "course_code": "", "course_name": "Pottery", "owner_user_id": U,
            }, "terms": {"label": "Fall 2026"}},
        }), ["e1"], ["Fall 2026"]),
        0,
    )
    assert entry["custom"] is True and entry["course_code"] == ""


def test_enrollment_helper_refuses_another_students_typed_course(monkeypatch):
    from services import academics

    monkeypatch.setattr(academics, "user_offering_ids_for_course", lambda u, c: [])
    monkeypatch.setattr(cc, "foreign_owned", lambda u, ids: set(ids))
    resolve = MagicMock()
    monkeypatch.setattr(academics, "resolve_offering", resolve)
    assert academics.enrollment_id_for(U, "theirs", create=True) is None
    resolve.assert_not_called()


# ── the account bundle ──────────────────────────────────────────────────────


def test_the_account_copy_recreates_owned_courses_as_the_targets_own(monkeypatch):
    from services import account_bundle

    fake = _Courses(rows=[{"id": "already", "owner_user_id": U, "course_code": "",
                           "course_name": "Pottery"}])
    catalog_rows = MagicMock()
    catalog_rows.select.return_value = [{"id": "dst-cs111", "course_code": "CS 111", "school_id": None}]

    def table(name):
        if name == "courses":
            t = fake.table("courses")
            plain = t.select.side_effect

            def select(columns="*", filters=None, **kw):
                if "course_code" in (filters or {}):
                    return catalog_rows.select()
                return plain(columns, filters, **kw)

            t.select.side_effect = select
            return t
        return MagicMock(select=MagicMock(return_value=[]))

    monkeypatch.setattr(account_bundle, "table", table)
    monkeypatch.setattr(cc, "table", table)  # ensure_owned_course's own reads
    course_map = account_bundle._resolve_courses({"courses": {
        "src-cs111": {"course_code": "CS 111", "course_name": "Intro", "school_slug": None},
        "src-pottery": {"course_code": "", "course_name": "pottery", "owned": True},
        "src-chem": {"course_code": "CHEM 101", "course_name": "Chem", "owned": True},
    }}, U)

    assert course_map["src-cs111"] == "dst-cs111"
    assert course_map["src-pottery"] == "already"  # reused, not made twice
    [made] = fake.inserted
    assert course_map["src-chem"] == made["id"]
    assert made["owner_user_id"] == U and "custom_school_name" not in made


# ── the typed school on the profile ─────────────────────────────────────────


def _profile_tables(profile_row, captured):
    def table(name):
        m = MagicMock()
        if name == "users":
            m.select.return_value = [{"id": U, "email": None, "streak_count": 0,
                                      "created_at": "2025-01-01"}]
        elif name == "user_profiles":
            m.select.return_value = [dict(profile_row)]
            m.update.side_effect = lambda payload, filters: captured.append(payload) or [{}]
        elif name == "user_settings":
            m.select.return_value = [{"user_id": U, "profile_visibility": "public"}]
        else:
            m.select.return_value = []
        return m
    return table


@pytest.mark.parametrize("sent,stored", [("  Springfield   CC ", "Springfield CC"),
                                         ("", None), (None, None)])
def test_settings_sets_or_clears_the_typed_school(sent, stored):
    from tests.split_patches import patch_profile_table

    captured: list[dict] = []
    with patch("routes.profile.require_self", return_value=None), \
         patch_profile_table(side_effect=_profile_tables({"user_id": U, "name": "T"}, captured)):
        res = client.patch(f"/api/profile/{U}", json={"school_name": sent})

    assert res.status_code == 200, res.text
    [payload] = captured
    got = payload["school_name"]
    assert (decrypt(got, bind=bind("user_profiles", "school_name", U)) if got else None) == stored


def test_a_profile_patch_without_the_school_leaves_it_alone():
    from tests.split_patches import patch_profile_table

    captured: list[dict] = []
    with patch("routes.profile.require_self", return_value=None), \
         patch_profile_table(side_effect=_profile_tables({"user_id": U, "name": "T"}, captured)):
        assert client.patch(f"/api/profile/{U}", json={"bio": "hi"}).status_code == 200
    assert "school_name" not in captured[0]


def test_the_owner_reads_the_typed_school_and_it_stands_in_for_a_catalog_school():
    from services.encryption import encrypt_if_present
    from tests.split_patches import patch_profile_table

    row = {"user_id": U, "name": "T", "school_name": encrypt_if_present(
        "Springfield CC", bind=bind("user_profiles", "school_name", U))}
    tables = _profile_tables(row, [])
    with patch("routes.profile.get_session_user_id", return_value=U), \
         patch_profile_table(side_effect=tables), \
         patch("services.profile.public._get_featured_achievements", return_value=[]):
        own = client.get(f"/api/profile/{U}").json()
    assert own["school_name"] == "Springfield CC"
    assert own["school"] == "Springfield CC"

    with patch("routes.profile.get_session_user_id", return_value="user_other"), \
         patch_profile_table(side_effect=tables), \
         patch("services.profile.public._get_featured_achievements", return_value=[]):
        theirs = client.get(f"/api/profile/{U}").json()
    assert "school_name" not in theirs
    assert theirs["school"] == "Springfield CC"


# ── the migration, pinned in its text ───────────────────────────────────────


def _migration() -> tuple[str, str]:
    import pathlib

    (path,) = (pathlib.Path(__file__).resolve().parents[1] / "db" / "migrations").glob(
        "*_custom_school_courses.sql")
    lines = [line.split("--", 1)[0] for line in path.read_text(encoding="utf-8").splitlines()]
    return path.name, " ".join(" ".join(lines).split())


def test_the_migration_is_valid_safe_and_non_destructive():
    import pathlib

    from db.migrate import is_valid_migration_name
    from promotion.preflight import scan_destructive

    name, sql = _migration()
    assert is_valid_migration_name(name)
    assert sql.startswith("SET LOCAL lock_timeout = '5s';")
    path = pathlib.Path(__file__).resolve().parents[1] / "db" / "migrations" / name
    assert scan_destructive([path]) == []
    # Rules land NOT VALID, then validate in a guarded block.
    assert "NOT VALID" in sql and "VALIDATE CONSTRAINT" in sql
    assert "owner_user_id IS NULL OR school_id IS NULL" in sql


def test_the_migration_hides_other_students_courses_and_their_enrollments():
    _, sql = _migration()
    assert ("owner_user_id IS NULL OR owner_user_id = (SELECT app_auth.uid())" in sql)
    fn = sql.split("CREATE OR REPLACE FUNCTION app_auth.check_enrollment_owned_course()", 1)[1]
    head = fn.split("AS $$", 1)[0]
    assert "SECURITY DEFINER" in head and "SET search_path = ''" in head
    assert "BEFORE INSERT OR UPDATE OF offering_id, user_id ON public.enrollments" in sql
    # An offering is visible exactly when its course is.
    assert "CREATE POLICY course_offerings_select_signed_in" in sql
    assert "c.owner_user_id IS NULL OR c.owner_user_id = (SELECT app_auth.uid())" in sql


def test_the_migration_keeps_one_course_per_typed_code_and_name_and_no_school_copy():
    _, sql = _migration()
    assert ("CREATE UNIQUE INDEX courses_owner_code_name_key ON public.courses "
            "(owner_user_id, lower(course_code), lower(course_name)) WHERE owner_user_id IS NOT NULL") in sql
    assert "HAVING count(*) > 1" in sql  # duplicates counted first, never a failed deploy
    assert "custom_school_name" not in sql


# ── what other students see ─────────────────────────────────────────────────


def _owner_rows(rows):
    t = MagicMock()
    t.select.return_value = rows
    return t


def test_a_graph_shown_to_others_leaves_typed_courses_and_their_concepts_out():
    from services import graph_service

    enrolled = [
        {"course_id": "cat", "courses": {"course_name": "Intro", "owner_user_id": None}},
        {"course_id": "mine", "courses": {"course_name": "Diary", "owner_user_id": U}},
    ]
    # "dropped": a typed course no longer enrolled in (delete_course keeps its
    # nodes); "old": a catalog course no longer enrolled in; None: no course.
    nodes = [{"id": "n1", "course_id": "cat"}, {"id": "n2", "course_id": "mine"},
             {"id": "n3", "course_id": "dropped"}, {"id": "n4", "course_id": "old"},
             {"id": "n5", "course_id": None}]
    rows = _owner_rows([
        {"id": "cat", "owner_user_id": None}, {"id": "mine", "owner_user_id": U},
        {"id": "dropped", "owner_user_id": U}, {"id": "old", "owner_user_id": None},
    ])
    with patch.object(graph_service, "table", return_value=rows):
        courses, kept = graph_service._without_owned_courses(enrolled, nodes)
    assert [c["course_id"] for c in courses] == ["cat"]
    assert [n["id"] for n in kept] == ["n1", "n4", "n5"]

    # The enrollment read failed ([]): ownership still comes from the nodes.
    with patch.object(graph_service, "table", return_value=rows):
        _, kept = graph_service._without_owned_courses([], nodes)
    assert [n["id"] for n in kept] == ["n1", "n4", "n5"]


def test_a_failed_owner_read_shows_only_confirmed_catalog_courses():
    from services import graph_service

    enrolled = [{"course_id": "cat", "courses": {"course_name": "Intro", "owner_user_id": None}}]
    nodes = [{"id": "n1", "course_id": "cat"}, {"id": "n3", "course_id": "dropped"},
             {"id": "n5", "course_id": None}]
    boom = MagicMock()
    boom.select.side_effect = RuntimeError("down")
    with patch.object(graph_service, "table", return_value=boom):
        courses, kept = graph_service._without_owned_courses(enrolled, nodes)
    assert [c["course_id"] for c in courses] == ["cat"]
    assert [n["id"] for n in kept] == ["n1", "n5"]


def test_rooms_and_matching_ask_for_the_others_view():
    import inspect

    from services.social import matching, overview

    for module in (matching, overview):
        src = inspect.getsource(module)
        assert "get_graph(" in src
        assert src.count("get_graph(") == src.count("others_view=True")


def test_the_checklist_prompt_is_unchanged_for_a_catalog_course_and_neutral_for_a_typed_one():
    from types import SimpleNamespace

    from agents import topic_checklist as tc

    assert "for the selected Boston University course. " in tc.SYSTEM_PROMPT
    catalog = tc._system_prompt(SimpleNamespace(deps={"course": {"code": "CS 111", "name": "Intro"}}))
    owned = tc._system_prompt(SimpleNamespace(deps={"course": {"code": "", "name": "Mine", "owned": True}}))
    assert catalog == tc.SYSTEM_PROMPT
    assert "Boston University course. " not in owned and "added themselves" in owned


def test_the_school_read_filters_to_school_bearing_courses_before_its_limit():
    from services.profile import public

    seen = {}

    def table(name):
        m = MagicMock()
        if name == "enrollments":
            def select(columns, filters=None, limit=None, **kw):
                seen.update(columns=columns, filters=filters, limit=limit)
                return [{"course_offerings": {"courses": {"school_id": "bu"}}}]
            m.select.side_effect = select
        return m

    user = {"id": U, "school_name": "Springfield CC"}
    with patch.object(public, "table", side_effect=table), \
         patch.object(public, "_public_user_or_404", return_value=user), \
         patch.object(public, "_read_settings", return_value={"profile_visibility": "public"}), \
         patch.object(public, "_get_user_roles", return_value=[]), \
         patch.object(public, "_get_equipped_cosmetics", return_value={}), \
         patch.object(public, "_get_featured_achievements", return_value=[]), \
         patch.object(public, "_get_user_stats", return_value={}):
        out = public.public_profile(U, U)
    assert out["school"] == "bu"  # a catalog school beats the typed one
    assert seen["columns"] == "course_offerings!inner(courses!inner(school_id))"
    assert seen["filters"]["course_offerings.courses.school_id"] == "not.is.null"
