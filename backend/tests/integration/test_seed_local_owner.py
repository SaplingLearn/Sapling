"""Owner seeding against real local Supabase, with raw SQL and app API assertions.

A new local account gets the rich copy and then the study dataset
(`db.seed_local_study`), so the counts below are the two together."""
import pytest

from db import seed_local_rich
from e2e_oracles import judges
from e2e_oracles.gather import _ORPHAN_CHECKS, ciphertext_manifest
from services.encryption import bind, decrypt
from tests.integration.conftest import _client_for

pytestmark = pytest.mark.integration


def test_personal_account_seed_populates_api_surfaces_and_stays_idempotent(
    db_conn, seeded_user, monkeypatch,
):
    monkeypatch.setenv("APP_ENV", "local")
    uid = seeded_user(onboarding_completed=False, name="Personal Developer")
    client = _client_for(uid)
    seed_local_rich.main(["--owner-user-id", uid])

    paths = [
        (f"/api/graph/{uid}/courses", "courses", 4),
        (f"/api/documents/user/{uid}", "documents", 38),
        (f"/api/notes/user/{uid}", "notes", 2),
        (f"/api/social/rooms/{uid}", "rooms", 2),
    ]
    for path, key, count in paths:
        response = client.get(path)
        assert response.status_code == 200, response.text
        payload = response.json()
        rows = payload if isinstance(payload, list) else payload[key]
        assert len(rows) == count
        if key in {"documents", "notes"}:
            stored_count = db_conn.execute(
                f'SELECT count(*) AS n FROM "{key}" WHERE user_id = %s AND deleted_at IS NULL', (uid,),
            ).fetchone()["n"]
            assert judges.count_findings(key, len(rows), stored_count) == []

    graph = client.get(f"/api/graph/{uid}")
    assert graph.status_code == 200, graph.text
    assert len([n for n in graph.json()["nodes"] if n.get("mastery_tier") != "subject_root"]) == 51
    quizzes = client.get("/api/quiz/attempts", params={"user_id": uid})
    assert quizzes.status_code == 200, quizzes.text
    # The account has 44 attempts; the list answers its newest page of 20.
    assert len(quizzes.json()["attempts"]) == 20
    gradebook = client.get("/api/gradebook/summary", params={"user_id": uid, "semester": "Fall 2025"})
    assert gradebook.status_code == 200, gradebook.text
    assert len(gradebook.json()["courses"]) == 2
    guides = client.get(f"/api/study-guide/{uid}/guides")
    assert guides.status_code == 200, guides.text
    assert len(guides.json()["guides"]) == 14
    me = client.get("/api/auth/me")
    assert me.status_code == 200 and me.json()["onboarding_completed"] is True

    chunks = db_conn.execute(
        "SELECT * FROM course_chunks WHERE uploader_id = %s", (uid,),
    ).fetchall()
    assert len(chunks) == 3
    assert all(row["visibility"] == "private" and row["embedding"] is not None for row in chunks)

    # Compare stored rows, including ciphertext/timestamps, rather than only
    # counts: a merge-upsert would re-encrypt and overwrite edits on every run.
    tables = [
        "users", "enrollments", "graph_nodes", "documents", "notes", "quiz_attempts", "course_chunks",
        "study_guides", "flashcards", "flashcard_sets", "quiz_responses",
    ]
    before = {
        name: db_conn.execute(f'SELECT * FROM "{name}" ORDER BY id').fetchall()
        for name in tables
    }
    seed_local_rich.main(["--owner-user-id", uid])
    for name in tables:
        assert db_conn.execute(f'SELECT * FROM "{name}" ORDER BY id').fetchall() == before[name]

    for name, pk, column in ciphertext_manifest():
        rows = db_conn.execute(
            f'SELECT * FROM "{name}" WHERE "{column}" IS NOT NULL',
        ).fetchall()
        # Each value opens in its own cell (finding M13): the row's binding.
        cell = {r[column]: r for r in rows}

        def opened(value, name=name, column=column, cell=cell):
            return decrypt(value, bind=bind(name, column, cell[value]))

        assert judges.ciphertext_findings(name, column, [(r[pk], r[column]) for r in rows], opened) == []
    for name, sql in _ORPHAN_CHECKS:
        assert judges.orphan_findings(name, [r["id"] for r in db_conn.execute(sql).fetchall()]) == []


def test_owner_email_flag_finds_a_signed_in_account(db_conn, seeded_user, monkeypatch):
    monkeypatch.setenv("APP_ENV", "local")
    uid = seeded_user()
    seed_local_rich.main(["--owner-email", f"{uid}@integration.test"])
    assert db_conn.execute("SELECT count(*) AS n FROM enrollments WHERE user_id = %s", (uid,)).fetchone()["n"] == 5


def test_showcase_overlay_then_a_rich_reseed_is_idempotent(db_conn, monkeypatch):
    """The two-seed round trip #610 broke, against the real database.

    `db/seed_showcase.py` renames the rich seed's rooms AND their invite codes
    for the /gallery captures. The rich seed used to upsert rooms
    ON CONFLICT (invite_code) while `rooms.id` is the primary key, so the next
    rich seed matched no row under the renamed code, fell through to an INSERT
    and collided on `rooms_pkey`: PostgREST 409, `db/connection.py` raised, and
    `e2e-up` aborted with "rich seed failed". The autouse reset has already
    seeded the baseline, so this runs seed #2 by hand.
    """
    from db import seed_showcase

    monkeypatch.setenv("APP_ENV", "local")
    before = db_conn.execute(
        "SELECT id, name, invite_code FROM rooms ORDER BY id",
    ).fetchall()
    assert [row["invite_code"] for row in before] == ["RICH-LOUNGE", "RICH-CS101"]

    seed_showcase.overlay_rooms()
    overlaid = db_conn.execute("SELECT invite_code FROM rooms ORDER BY id").fetchall()
    assert [row["invite_code"] for row in overlaid] == ["LATE-NIGHT", "CS101-FALL"]

    seed_local_rich.main()  # the write that used to 409 on rooms_pkey

    after = db_conn.execute(
        "SELECT id, name, invite_code FROM rooms ORDER BY id",
    ).fetchall()
    assert after == before, "the rich seed must restore its own rooms, not duplicate them"
