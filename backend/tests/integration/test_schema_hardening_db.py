"""The two schema-hardening migrations, against real Postgres.

The hermetic twin (tests/test_schema_hardening_migrations.py) pins the guards
in the files' text. This proves what they do to a database: that a clean one
ends up fully constrained, and that one holding rows which break the new rules
(what staging and production may hold) still migrates, says which rules those
rows broke and how many rows, and leaves every one of those rows writable: a
CHECK old rows break is dropped again unless its table is insert-only.

The database under test has the migrations applied already, so each test first
puts the schema back to its earlier shape, all inside one rolled-back
transaction: nothing persists. The one exception is `_committed_room`, a room
that has to come from an earlier transaction; it is valid while it exists and
is deleted again when the test ends.
"""
import contextlib
import pathlib
import re

import pytest

pytestmark = pytest.mark.integration

_MIG_DIR = pathlib.Path(__file__).resolve().parents[2] / "db" / "migrations"
INDEXES = next(_MIG_DIR.glob("*_schema_hardening_indexes.sql"))
CONSTRAINTS = next(_MIG_DIR.glob("*_schema_hardening_constraints.sql"))

# (table, constraint) rows of the constraints file's VALUES list. A constraint
# name always has an underscore; the members of an IN (...) list do not.
_CHECKS = re.findall(r"\(\s*'(\w+)',\s*'(\w+_\w+)',", CONSTRAINTS.read_text(encoding="utf-8"))

_SETTINGS_KEYS = {
    "equipped_avatar_frame_id": "cosmetics",
    "equipped_banner_id": "cosmetics",
    "equipped_name_color_id": "cosmetics",
    "equipped_title_id": "cosmetics",
    "featured_role_id": "roles",
}

BANNER = "5a5a5a5a-0000-4000-8000-000000000001"
TITLE = "5a5a5a5a-0000-4000-8000-000000000002"
GHOST_COSMETIC = "5a5a5a5a-0000-4000-8000-00000000dead"

_REPLACED_INDEXES = (
    "idx_users_google_id ON users (google_id)",
    "newsletter_emails_email_idx ON newsletter_emails (email)",
    "idx_user_courses_user_id ON enrollments (user_id)",
    "idx_user_roles_user_id ON user_roles (user_id)",
    "idx_room_reactions_message_id ON room_reactions (message_id)",
    "idx_gradescope_links_enrollment ON gradescope_course_links (enrollment_id)",
    "idx_course_chunks_course_id ON course_chunks (course_id)",
    "idx_quiz_attempts_user ON quiz_attempts (user_id)",
    "idx_sessions_user ON sessions (user_id)",
)

# New index -> its definition after "USING btree", as pg_indexes reports it.
_NEW_INDEXES = {
    "idx_room_messages_user_room": "(user_id, room_id)",
    "idx_room_messages_reply_to": "(reply_to_id) WHERE (reply_to_id IS NOT NULL)",
    "idx_room_members_user": "(user_id, room_id)",
    "idx_room_activity_room_created": "(room_id, created_at DESC)",
    "idx_friendships_friend": "(friend_id)",
    "idx_enrollments_offering": "(offering_id, user_id)",
    "idx_assignments_category": "(category_id) WHERE (category_id IS NOT NULL)",
    "idx_quiz_context_concept": "(concept_node_id)",
    "idx_quiz_attempts_user_created": "(user_id, created_at DESC, id DESC)",
    "idx_quiz_attempts_created": "(created_at)",
    "idx_flashcards_created": "(created_at)",
    "idx_sessions_user_started": "(user_id, started_at DESC)",
    "idx_note_concepts_concept": "(concept_node_id)",
    "idx_feedback_session": "(session_id) WHERE (session_id IS NOT NULL)",
    "idx_course_chunks_catalog": "(course_id, created_at DESC, id) WHERE (category = 'catalog'::text)",
}


# ── helpers ─────────────────────────────────────────────────────────────────


class _Warnings:
    """The WARNINGs a block of SQL raised, as db.migrate would print them."""

    def __init__(self, conn):
        self._conn, self.messages = conn, []

    def _on_notice(self, diagnostic):
        if (diagnostic.severity_nonlocalized or "").upper() == "WARNING":
            self.messages.append(diagnostic.message_primary or "")

    def __enter__(self):
        self._conn.add_notice_handler(self._on_notice)
        return self

    def __exit__(self, *exc):
        self._conn.remove_notice_handler(self._on_notice)

    def about(self, fragment: str) -> bool:
        return any(fragment in message for message in self.messages)


def _apply(conn, path) -> list[str]:
    with _Warnings(conn) as warnings:
        conn.execute(path.read_text(encoding="utf-8"))
    return warnings.messages


def _undo_constraints(conn) -> None:
    """Put the schema back to its shape before the constraints migration."""
    for table, constraint in _CHECKS:
        conn.execute(f"ALTER TABLE {table} DROP CONSTRAINT IF EXISTS {constraint}")
    conn.execute(
        "ALTER TABLE user_profiles DROP CONSTRAINT IF EXISTS user_profiles_username_lowercase")
    conn.execute(
        "ALTER TABLE assignments DROP CONSTRAINT IF EXISTS assignments_enrollment_id_not_null")
    conn.execute("ALTER TABLE assignments ALTER COLUMN enrollment_id DROP NOT NULL")
    conn.execute("ALTER TABLE achievement_cosmetics"
                 " DROP CONSTRAINT IF EXISTS achievement_cosmetics_cosmetic_id_fkey")
    conn.execute("ALTER TABLE rooms DROP CONSTRAINT IF EXISTS rooms_owner_id_fkey")
    for column, parent in _SETTINGS_KEYS.items():
        conn.execute(
            f"ALTER TABLE user_settings DROP CONSTRAINT IF EXISTS user_settings_{column}_fkey")
        # Under a name no migration ever used: the file must find it by what
        # it is, the way it has to on an environment whose names drifted.
        conn.execute(
            f"ALTER TABLE user_settings ADD CONSTRAINT drifted_{column}"
            f" FOREIGN KEY ({column}) REFERENCES {parent} (id)")
    # The source CHECK back to NOT VALID under production's name, and the
    # duplicate curve_mode CHECK back beside the named one.
    for row in conn.execute(
        "SELECT conname FROM pg_constraint WHERE conrelid = 'assignments'::regclass"
        " AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%gradescope%'"
    ).fetchall():
        conn.execute(f"ALTER TABLE assignments DROP CONSTRAINT {row['conname']}")
    conn.execute(
        "ALTER TABLE assignments ADD CONSTRAINT assignments_source_check1"
        " CHECK (source IN ('manual', 'syllabus', 'gradescope')) NOT VALID")
    conn.execute(
        "ALTER TABLE enrollments DROP CONSTRAINT IF EXISTS user_courses_curve_mode_check")
    conn.execute(
        "ALTER TABLE enrollments ADD CONSTRAINT user_courses_curve_mode_check"
        " CHECK (curve_mode IN ('raw', 'curved'))")


def _world(conn) -> None:
    """Three students, one of them enrolled; two cosmetics; a tutor session."""
    for statement in (
        "INSERT INTO schools (id, name, slug) VALUES ('shard-school', 'shard', 'shard-school')",
        "INSERT INTO courses (id, school_id, course_code, course_name)"
        " VALUES ('shard-course', 'shard-school', 'SHARD101', 'shard')",
        "INSERT INTO terms (id, term, year, label, start_date, end_date, sort_key)"
        " VALUES ('shard-term', 'Winter', 2096, 'shard Winter 2096', '2096-01-05', '2096-03-20', 2096001)",
        "INSERT INTO course_offerings (id, course_id, term_id, section)"
        " VALUES ('shard-off', 'shard-course', 'shard-term', 'shard')",
        "INSERT INTO users (id, email) VALUES ('shard-a', 'shard-a@example.com'),"
        " ('shard-b', 'shard-b@example.com'), ('shard-c', 'shard-c@example.com')",
        "INSERT INTO enrollments (id, user_id, offering_id) VALUES ('shard-enr', 'shard-a', 'shard-off')",
        "INSERT INTO sessions (id, user_id, mode, topic) VALUES ('shard-sess', 'shard-a', 'socratic', 't')",
        f"INSERT INTO cosmetics (id, type, name, slug) VALUES ('{BANNER}', 'banner', 'shard banner',"
        f" 'shard-banner'), ('{TITLE}', 'title', 'shard title', 'shard-title')",
        "INSERT INTO graph_nodes (id, user_id, course_id, concept_name, mastery_score)"
        " VALUES ('shard-node', 'shard-a', 'shard-course', 'limits', 0.4)",
    ):
        conn.execute(statement)


@contextlib.contextmanager
def _committed_room(conn):
    """A room, its creator and its owner, committed before the test's
    transaction opens.

    Postgres skips a foreign key's re-check on an UPDATE that leaves the key
    alone ONLY for a row from an earlier transaction: one inserted by the
    current transaction is always re-checked. So "a room with a ghost owner
    can still be renamed" cannot be shown on a room the test's own transaction
    inserted. The test turns this owner into a ghost by deleting the user
    inside its rolled-back transaction, so what is committed is valid
    throughout.
    """
    def clean():
        conn.execute("DELETE FROM rooms WHERE id = 'shard-room-old'")
        conn.execute("DELETE FROM users WHERE id IN ('shard-keeper', 'shard-leaver')")

    clean()
    conn.execute("INSERT INTO users (id, email) VALUES ('shard-keeper', 'shard-keeper@example.com'),"
                 " ('shard-leaver', 'shard-leaver@example.com')")
    conn.execute("INSERT INTO rooms (id, name, invite_code, created_by, owner_id)"
                 " VALUES ('shard-room-old', 'r', 'SHARD-X1', 'shard-keeper', 'shard-leaver')")
    try:
        yield
    finally:
        clean()


def _refused(conn, error, sql: str) -> None:
    """`sql` fails with `error`; the savepoint keeps the outer transaction usable."""
    with pytest.raises(error):
        with conn.transaction():
            conn.execute(sql)


#: CHECKs another migration adds NOT VALID on purpose, for lock behaviour
#: (every row they would scan was NULL then): the learning system
#: (20261206174653_learning_system.sql). This file neither adds nor validates
#: them, so they are not its to judge.
_NOT_VALID_ELSEWHERE = frozenset({
    "node_mastery_events_grader_backend_check",
    "node_mastery_events_retention_check",
    "node_mastery_events_propagated_to_check",
    "node_mastery_events_student_confidence_check",
    "node_mastery_events_seeds_check",
    "documents_check_items_status_check",
    "misconceptions_resolved_reason_check",
})


def _not_valid(conn) -> set[str]:
    rows = conn.execute(
        "SELECT conname FROM pg_constraint"
        " WHERE connamespace = 'public'::regnamespace AND NOT convalidated"
    ).fetchall()
    return {r["conname"] for r in rows} - _NOT_VALID_ELSEWHERE


def _constraints(conn, table: str) -> dict[str, str]:
    rows = conn.execute(
        "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint"
        " WHERE conrelid = %s::regclass", (table,)
    ).fetchall()
    return {r["conname"]: r["def"] for r in rows}


def _indexes(conn) -> set[str]:
    rows = conn.execute("SELECT indexname FROM pg_indexes WHERE schemaname = 'public'").fetchall()
    return {r["indexname"] for r in rows}


# (rule, a write that breaks it). A rule is a CHECK by name, or the NOT NULL.
_BAD_CHECK_WRITES = (
    ("assignments_source_check",
     "INSERT INTO assignments (id, enrollment_id, title, source)"
     " VALUES ('shard-x', 'shard-enr', 'x', 'imported')"),
    ("graph_nodes_mastery_score_check",
     "INSERT INTO graph_nodes (id, user_id, course_id, concept_name, mastery_score)"
     " VALUES ('shard-x', 'shard-a', 'shard-course', 'x', 1.5)"),
    ("graph_nodes_mastery_score_check",
     "UPDATE graph_nodes SET mastery_score = -0.1 WHERE id = 'shard-node'"),
    ("graph_nodes_times_studied_check",
     "UPDATE graph_nodes SET times_studied = -1 WHERE id = 'shard-node'"),
    ("graph_edges_no_self_loop",
     "INSERT INTO graph_edges (id, user_id, source_node_id, target_node_id)"
     " VALUES ('shard-x', 'shard-a', 'shard-node', 'shard-node')"),
    ("flashcards_last_rating_check",
     "INSERT INTO flashcards (id, user_id, topic, front, back, last_rating)"
     " VALUES ('shard-x', 'shard-a', 't', 'f', 'b', 4)"),
    ("flashcards_last_rating_check",
     "INSERT INTO flashcards (id, user_id, topic, front, back, last_rating)"
     " VALUES ('shard-x', 'shard-a', 't', 'f', 'b', 0)"),
    ("quiz_attempts_score_check",
     "INSERT INTO quiz_attempts (id, user_id, score, total) VALUES ('shard-x', 'shard-a', 6, 5)"),
    ("quiz_attempts_score_check",
     "INSERT INTO quiz_attempts (id, user_id, score) VALUES ('shard-x', 'shard-a', 1)"),
    ("quiz_attempts_mastery_range_check",
     "INSERT INTO quiz_attempts (id, user_id, mastery_after) VALUES ('shard-x', 'shard-a', 1.2)"),
    ("messages_role_check",
     "INSERT INTO messages (id, session_id, role, content)"
     " VALUES ('shard-x', 'shard-sess', 'tool', 'x')"),
    ("feedback_rating_check",
     "INSERT INTO feedback (user_id, type, rating) VALUES ('shard-a', 'global', 6)"),
    ("feedback_type_check",
     "INSERT INTO feedback (user_id, type, rating) VALUES ('shard-a', 'bug', 3)"),
    ("gradebook_categories_weight_check",
     "INSERT INTO gradebook_categories (enrollment_id, name, weight) VALUES ('shard-enr', 'x', 101)"),
    ("users_level_check", "UPDATE users SET level = 0 WHERE id = 'shard-a'"),
    ("users_total_xp_check", "UPDATE users SET total_xp = -1 WHERE id = 'shard-a'"),
    ("users_daily_goal_xp_check", "UPDATE users SET daily_goal_xp = 0 WHERE id = 'shard-a'"),
    ("xp_events_amount_check",
     "INSERT INTO xp_events (user_id, rule_key, amount, idempotency_key)"
     " VALUES ('shard-a', 'shard', 0, 'shard:zero')"),
    ("terms_dates_check",
     "INSERT INTO terms (id, term, year, label, start_date, end_date, sort_key)"
     " VALUES ('shard-bad-term', 'Winter', 2095, 'w', '2095-02-01', '2095-01-01', 2095001)"),
)


def _bad_writes(conn, *, not_added: frozenset[str] = frozenset()) -> None:
    """Every rule that is in place refuses a new write that breaks it, valid or
    NOT VALID. `not_added` names the rules old rows kept off this database."""
    from psycopg import errors

    assert not_added <= {rule for rule, _ in _BAD_CHECK_WRITES}, "a rule no write here covers"
    for rule, sql in _BAD_CHECK_WRITES:
        if rule not in not_added:
            _refused(conn, errors.CheckViolation, sql)

    for sql in (
        "INSERT INTO rooms (id, name, invite_code, created_by, owner_id)"
        " VALUES ('shard-x', 'r', 'SHARD-X9', 'shard-a', 'shard-nobody')",
        "INSERT INTO achievement_cosmetics (achievement_id, cosmetic_id)"
        f" SELECT id, '{GHOST_COSMETIC}' FROM achievements LIMIT 1",
    ):
        _refused(conn, errors.ForeignKeyViolation, sql)


def _good_writes(conn) -> None:
    """The values the app, the seeders and the tests legitimately store."""
    for sql in (
        "INSERT INTO flashcards (id, user_id, topic, front, back, last_rating) VALUES"
        " ('shard-fc1', 'shard-a', 't', 'f', 'b', 1), ('shard-fc2', 'shard-a', 't', 'f', 'b', NULL)",
        # Open, completed-but-unscored (the submit claim), scored, and a 0/0.
        "INSERT INTO quiz_attempts (id, user_id) VALUES ('shard-qa1', 'shard-a')",
        "INSERT INTO quiz_attempts (id, user_id, completed_at) VALUES ('shard-qa2', 'shard-a', now())",
        "INSERT INTO quiz_attempts (id, user_id, score, total, mastery_before, mastery_after)"
        " VALUES ('shard-qa3', 'shard-a', 3, 5, 0, 1), ('shard-qa4', 'shard-a', 0, 0, NULL, NULL)",
        "INSERT INTO messages (id, session_id, role, content) VALUES"
        " ('shard-m1', 'shard-sess', 'user', 'x'), ('shard-m2', 'shard-sess', 'assistant', 'x')",
        # Percent from the API, a fraction from the account seed packs.
        "INSERT INTO gradebook_categories (enrollment_id, name, weight) VALUES"
        " ('shard-enr', 'a', 100), ('shard-enr', 'b', 0.25), ('shard-enr', 'c', 0)",
        "UPDATE graph_nodes SET mastery_score = 1, times_studied = 0 WHERE id = 'shard-node'",
        "UPDATE users SET total_xp = 0, level = 1, streak_count = 0, longest_streak = 0"
        " WHERE id = 'shard-a'",
    ):
        conn.execute(sql)


# ── constraints ─────────────────────────────────────────────────────────────


def test_a_clean_database_ends_up_fully_constrained_and_a_rerun_changes_nothing(db_conn):
    with db_conn.transaction(force_rollback=True):
        _undo_constraints(db_conn)
        _world(db_conn)
        db_conn.execute(
            "INSERT INTO user_settings (user_id, equipped_banner_id) VALUES ('shard-a', %s)", (BANNER,))

        assert _apply(db_conn, CONSTRAINTS) == []           # nothing to warn about

        assert _not_valid(db_conn) == set()
        for table, constraint in _CHECKS:
            assert constraint in _constraints(db_conn, table), constraint
        assert "user_profiles_username_lowercase" in _constraints(db_conn, "user_profiles")

        # NOT NULL landed and its helper CHECK is gone again.
        assert db_conn.execute(
            "SELECT attnotnull FROM pg_attribute WHERE attrelid = 'assignments'::regclass"
            " AND attname = 'enrollment_id'").fetchone()["attnotnull"] is True
        assert "assignments_enrollment_id_not_null" not in _constraints(db_conn, "assignments")

        # The drifted keys were found by definition and replaced; each SETs NULL.
        settings = _constraints(db_conn, "user_settings")
        assert not [name for name in settings if name.startswith("drifted_")]
        for column in _SETTINGS_KEYS:
            assert "ON DELETE SET NULL" in settings[f"user_settings_{column}_fkey"]

        # One curve_mode CHECK left, and it is the named one.
        curve = [n for n, d in _constraints(db_conn, "enrollments").items() if "curve_mode" in d]
        assert curve == ["user_courses_curve_mode_valid"]

        _bad_writes(db_conn)
        _good_writes(db_conn)
        from psycopg import errors
        _refused(db_conn, errors.NotNullViolation,
                 "INSERT INTO assignments (id, enrollment_id, title) VALUES ('shard-y', NULL, 'y')")
        _refused(db_conn, errors.CheckViolation,
                 "INSERT INTO user_profiles (user_id, username) VALUES ('shard-b', 'Alice')")

        # Deleting an equipped cosmetic used to fail on the key; now it clears it.
        db_conn.execute("DELETE FROM cosmetics WHERE id = %s", (BANNER,))
        assert db_conn.execute(
            "SELECT equipped_banner_id FROM user_settings WHERE user_id = 'shard-a'"
        ).fetchone()["equipped_banner_id"] is None

        before = {t: _constraints(db_conn, t) for t in {table for table, _ in _CHECKS}
                  | {"user_settings", "user_profiles", "assignments", "rooms",
                     "achievement_cosmetics", "enrollments"}}
        assert _apply(db_conn, CONSTRAINTS) == []            # re-runnable on its own result
        assert {t: _constraints(db_conn, t) for t in before} == before


def test_rows_that_break_the_rules_do_not_stop_the_migration_or_get_locked(db_conn):
    from psycopg import errors

    with _committed_room(db_conn), db_conn.transaction(force_rollback=True):
        _undo_constraints(db_conn)
        _world(db_conn)
        for statement in (
            # The legacy rows the rules were never applied to.
            # With its key gone, the room's owner can leave it a ghost.
            "DELETE FROM users WHERE id = 'shard-leaver'",
            "INSERT INTO assignments (id, enrollment_id, title) VALUES ('shard-asg-null', NULL, 'orphan')",
            "INSERT INTO graph_nodes (id, user_id, course_id, concept_name, mastery_score)"
            " VALUES ('shard-node-bad', 'shard-a', 'shard-course', 'too sure', 2)",
            "INSERT INTO graph_edges (id, user_id, source_node_id, target_node_id)"
            " VALUES ('shard-loop', 'shard-a', 'shard-node', 'shard-node')",
            "INSERT INTO flashcards (id, user_id, topic, front, back, last_rating) VALUES"
            " ('shard-fc-bad', 'shard-a', 't', 'f', 'b', 99), ('shard-fc-bad2', 'shard-a', 't', 'f', 'b', 0)",
            "UPDATE users SET level = 0 WHERE id = 'shard-b'",
            "INSERT INTO messages (id, session_id, role, content)"
            " VALUES ('shard-msg-bad', 'shard-sess', 'tool', 'x')",
            "INSERT INTO feedback (id, user_id, session_id, type, rating)"
            " VALUES ('shard-fb-bad', 'shard-a', 'shard-sess', 'session', 9)",
            # The ledger: rows nothing ever rewrites.
            "INSERT INTO xp_events (user_id, rule_key, amount, idempotency_key) VALUES"
            " ('shard-a', 'shard', 0, 'shard:old-zero'), ('shard-a', 'shard', -5, 'shard:old-neg')",
            "INSERT INTO user_profiles (user_id, username) VALUES ('shard-a', 'ShardAlice'),"
            " ('shard-b', 'shardalice')",
            # One link to a cosmetic that is gone, one to a real one.
            f"INSERT INTO achievement_cosmetics (achievement_id, cosmetic_id)"
            f" SELECT id, '{GHOST_COSMETIC}' FROM achievements ORDER BY slug LIMIT 1",
            f"INSERT INTO achievement_cosmetics (achievement_id, cosmetic_id)"
            f" SELECT id, '{TITLE}' FROM achievements ORDER BY slug LIMIT 1",
            f"INSERT INTO user_settings (user_id, equipped_banner_id, equipped_title_id, featured_role_id)"
            f" SELECT 'shard-a', '{BANNER}', '{TITLE}', id FROM roles ORDER BY slug LIMIT 1",
            # The source CHECK is NOT VALID here, so this needs it out of the way.
            "ALTER TABLE assignments DROP CONSTRAINT assignments_source_check1",
            "INSERT INTO assignments (id, enrollment_id, title, source)"
            " VALUES ('shard-asg-src', 'shard-enr', 'odd', 'imported')",
            "ALTER TABLE assignments ADD CONSTRAINT assignments_source_check1"
            " CHECK (source IN ('manual', 'syllabus', 'gradescope')) NOT VALID",
        ):
            db_conn.execute(statement)

        with _Warnings(db_conn) as warned:
            db_conn.execute(CONSTRAINTS.read_text(encoding="utf-8"))   # does not raise

        # Each broken rule is named with its row count, and only those.
        dropped = {
            "graph_nodes_mastery_score_check": ("graph_nodes", 1),
            "graph_edges_no_self_loop": ("graph_edges", 1),
            "flashcards_last_rating_check": ("flashcards", 2),
            "users_level_check": ("users", 1),
            "messages_role_check": ("messages", 1),
            "feedback_rating_check": ("feedback", 1),
        }
        for rule, (table, rows) in dropped.items():
            fragment = f"{table}.{rule} NOT added: {rows} existing row(s) violate it"
            assert warned.about(fragment), (fragment, warned.messages)
        for fragment in (
            "xp_events.xp_events_amount_check left NOT VALID: 2 existing row(s) violate it",
            "assignments_enrollment_id_not_null was NOT added: 1 existing row(s) have no enrollment",
            "rooms.rooms_owner_id_fkey left NOT VALID: 1 existing room(s)",
            "assignments.assignments_source_check1 stays NOT VALID, as it was before",
            "user_profiles_username_lowercase NOT added: 1 stored username(s)",
            "deleted 1 achievement_cosmetics row(s)",
        ):
            assert warned.about(fragment), (fragment, warned.messages)
        assert len(warned.messages) == len(dropped) + 6, warned.messages

        # A CHECK old rows break is gone again from every table whose rows get
        # updated. What stays NOT VALID: the insert-only ledger's CHECK, the
        # foreign key, and the CHECK that was NOT VALID before this file.
        assert _not_valid(db_conn) == {
            "xp_events_amount_check", "rooms_owner_id_fkey", "assignments_source_check1",
        }
        for rule, (table, _rows) in dropped.items():
            assert rule not in _constraints(db_conn, table), rule
        assert "user_profiles_username_lowercase" not in _constraints(db_conn, "user_profiles")
        assert "assignments_enrollment_id_not_null" not in _constraints(db_conn, "assignments")
        assert db_conn.execute(
            "SELECT attnotnull FROM pg_attribute WHERE attrelid = 'assignments'::regclass"
            " AND attname = 'enrollment_id'").fetchone()["attnotnull"] is False

        # The rules no old row broke all landed, valid.
        for table, constraint in _CHECKS:
            if constraint not in dropped:
                assert constraint in _constraints(db_conn, table), constraint

        # The point of dropping: every row that breaks a rule can still be
        # written, on some other column, the way the app writes it. (Postgres
        # re-checks all of a row's CHECKs on any update, so a NOT VALID CHECK
        # left on these tables would have refused each of these.)
        for sql in (
            "UPDATE users SET last_sign_in_at = now() WHERE id = 'shard-b'",
            "UPDATE graph_nodes SET subject = 'x' WHERE id = 'shard-node-bad'",
            "UPDATE graph_edges SET strength = 0.9 WHERE id = 'shard-loop'",
            "UPDATE flashcards SET topic = 'edited' WHERE id = 'shard-fc-bad'",
            "UPDATE messages SET content = 'resealed' WHERE id = 'shard-msg-bad'",
            "UPDATE feedback SET comment = 'resealed' WHERE id = 'shard-fb-bad'",
            "UPDATE assignments SET title = 'edited' WHERE id = 'shard-asg-null'",
            "UPDATE user_profiles SET website = 'https://example.com' WHERE user_id = 'shard-a'",
        ):
            assert db_conn.execute(sql).rowcount == 1, sql

        # The one row this file leaves locked was locked before it ran: the
        # source CHECK was already NOT VALID, and is left exactly as found.
        _refused(db_conn, errors.CheckViolation,
                 "UPDATE assignments SET title = 'edited' WHERE id = 'shard-asg-src'")

        # A foreign key is re-checked only when its own column changes, so it
        # can stay NOT VALID: the room with a ghost owner can be touched and
        # renamed (services/social/rooms.py::_touch_room), a new ghost is
        # refused, and the app's ownership transfer (a real member, guarded on
        # the stale owner) repairs it.
        assert db_conn.execute(
            "UPDATE rooms SET name = 'renamed', updated_at = now() WHERE id = 'shard-room-old'"
        ).rowcount == 1
        _refused(db_conn, errors.ForeignKeyViolation,
                 "UPDATE rooms SET owner_id = 'shard-nobody' WHERE id = 'shard-room-old'")
        assert db_conn.execute(
            "UPDATE rooms SET owner_id = 'shard-b', updated_at = now()"
            " WHERE id = 'shard-room-old' AND owner_id = 'shard-leaver'").rowcount == 1

        # The insert-only ledger keeps its old rows and checks new ones. No
        # key out of it can rewrite a row behind the app's back either: a SET
        # NULL / SET DEFAULT action is an update of the child row.
        assert db_conn.execute(
            "SELECT count(*) AS n FROM xp_events WHERE amount <= 0").fetchone()["n"] == 2
        assert db_conn.execute(
            "SELECT count(*) AS n FROM pg_constraint WHERE conrelid = 'xp_events'::regclass"
            " AND contype = 'f' AND confdeltype IN ('n', 'd')").fetchone()["n"] == 0

        # Every rule that is in place holds for a new write.
        _bad_writes(db_conn, not_added=frozenset(dropped))
        _good_writes(db_conn)

        # Deleting a tutor session SETs NULL on its feedback, which is an
        # update of the feedback row that breaks the rating rule.
        db_conn.execute("DELETE FROM sessions WHERE id = 'shard-sess'")
        assert db_conn.execute(
            "SELECT session_id FROM feedback WHERE id = 'shard-fb-bad'"
        ).fetchone()["session_id"] is None

        # The dead link went; the live one stayed, and now follows its cosmetic.
        links = db_conn.execute(
            "SELECT cosmetic_id::text AS id FROM achievement_cosmetics"
            " WHERE cosmetic_id IN (%s, %s)", (GHOST_COSMETIC, TITLE)).fetchall()
        assert [r["id"] for r in links] == [TITLE]

        # Deleting what a student has equipped or features clears the setting.
        db_conn.execute("DELETE FROM cosmetics WHERE id IN (%s, %s)", (BANNER, TITLE))
        db_conn.execute("DELETE FROM roles WHERE id ="
                        " (SELECT featured_role_id FROM user_settings WHERE user_id = 'shard-a')")
        row = db_conn.execute(
            "SELECT equipped_banner_id, equipped_title_id, featured_role_id"
            " FROM user_settings WHERE user_id = 'shard-a'").fetchone()
        assert row == {"equipped_banner_id": None, "equipped_title_id": None,
                       "featured_role_id": None}
        assert db_conn.execute(
            "SELECT count(*) AS n FROM achievement_cosmetics WHERE cosmetic_id = %s", (TITLE,)
        ).fetchone()["n"] == 0


# ── indexes ─────────────────────────────────────────────────────────────────


def test_redundant_indexes_are_dropped_only_where_something_covers_them(db_conn):
    with db_conn.transaction(force_rollback=True):
        # Back to the earlier shape: the single-column indexes exist again...
        for definition in _REPLACED_INDEXES:
            db_conn.execute(f"CREATE INDEX IF NOT EXISTS {definition}")
        # ...and on this "environment" the index that covers one of them is missing.
        db_conn.execute("DROP INDEX idx_course_chunks_course_visibility")
        db_conn.execute("DROP INDEX idx_quiz_attempts_user_created")

        warnings = _apply(db_conn, INDEXES)

        assert len(warnings) == 1 and "kept index idx_course_chunks_course_id" in warnings[0]
        present = _indexes(db_conn)
        assert "idx_course_chunks_course_id" in present            # nothing covers it: kept
        gone = {d.split(" ", 1)[0] for d in _REPLACED_INDEXES} - {"idx_course_chunks_course_id"}
        assert not gone & present
        # The file re-created the composite before judging the index it replaces.
        assert "idx_quiz_attempts_user_created" in present
        # The two graph indexes are not candidates.
        assert {"idx_graph_nodes_user", "idx_graph_edges_user"} <= present

        assert _apply(db_conn, INDEXES) == warnings                # re-runnable; same one kept


def test_the_new_indexes_have_the_shape_their_queries_need(db_conn):
    rows = db_conn.execute(
        "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'").fetchall()
    shape = {r["indexname"]: r["indexdef"].split(" USING btree ", 1)[-1] for r in rows}
    assert {name: shape.get(name) for name in _NEW_INDEXES} == _NEW_INDEXES


def test_the_ordered_reads_come_straight_off_their_index(db_conn):
    """History, the session list, the catalog lookup and the room feed each
    page one owner's rows in a fixed order; the index hands them over already
    sorted, tiebreaker included."""
    with db_conn.transaction(force_rollback=True):
        # A near-empty table is always cheapest to scan whole; the question is
        # whether the index CAN answer the query without a sort.
        db_conn.execute("SET LOCAL enable_seqscan = off")
        db_conn.execute("SET LOCAL enable_bitmapscan = off")
        for index, query in (
            ("idx_quiz_attempts_user_created",
             "SELECT id FROM quiz_attempts WHERE user_id = 'u'"
             " ORDER BY created_at DESC, id DESC LIMIT 20 OFFSET 40"),
            ("idx_sessions_user_started",
             "SELECT id FROM sessions WHERE user_id = 'u' ORDER BY started_at DESC LIMIT 10"),
            ("idx_course_chunks_catalog",
             "SELECT id FROM course_chunks WHERE course_id = 'c' AND category = 'catalog'"
             " ORDER BY created_at DESC, id LIMIT 5"),
            ("idx_room_activity_room_created",
             "SELECT id FROM room_activity WHERE room_id = 'r' ORDER BY created_at DESC LIMIT 20"),
        ):
            plan = "\n".join(
                r["QUERY PLAN"] for r in db_conn.execute(f"EXPLAIN (COSTS OFF) {query}").fetchall())
            assert index in plan, (index, plan)
            assert "Sort" not in plan, (index, plan)
