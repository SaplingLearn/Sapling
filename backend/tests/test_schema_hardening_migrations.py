"""The two schema-hardening migrations' invariants (indexes, then constraints).

Production and staging hold rows nobody has checked against the new rules, and
their index and constraint NAMES have drifted from a clean replay before
(20260828172725 exists because of `assignments_source_check1`). So these two
files have to apply cleanly whatever the data and the names are. The rules
that make that true are pinned here, so a later edit to either file cannot
drop one silently:

* one transaction each (db/migrate.py), so no CONCURRENTLY, and a lock_timeout
  first so a busy table fails the file instead of stalling requests;
* every index statement is IF NOT EXISTS / IF EXISTS;
* every constraint is added NOT VALID and validated inside a block that
  catches the violation, so bad legacy rows leave a WARNING, not a failed
  deploy;
* existing constraints are found by definition, never by an assumed name.

What the files DO to a real database is in
tests/integration/test_schema_hardening_db.py.
"""
import pathlib
import re

from db.migrate import is_valid_migration_name
from promotion.preflight import scan_destructive

MIG_DIR = pathlib.Path(__file__).resolve().parents[1] / "db" / "migrations"


def _path(suffix: str) -> pathlib.Path:
    hits = sorted(MIG_DIR.glob(f"*_{suffix}.sql"))
    assert len(hits) == 1, f"expected exactly one *_{suffix}.sql, got {hits}"
    return hits[0]


def _sql(suffix: str) -> str:
    """The file's executable SQL: `--` comments removed, whitespace collapsed.

    Neither file holds `--` inside a string literal, so a line-wise strip is
    exact here.
    """
    raw = _path(suffix).read_text(encoding="utf-8")
    lines = [line.split("--", 1)[0] for line in raw.splitlines()]
    return " ".join(" ".join(lines).split())


INDEXES = "schema_hardening_indexes"
CONSTRAINTS = "schema_hardening_constraints"

NEW_INDEXES = {
    "idx_room_messages_user_room",
    "idx_room_messages_reply_to",
    "idx_room_members_user",
    "idx_room_activity_room_created",
    "idx_friendships_friend",
    "idx_enrollments_offering",
    "idx_assignments_category",
    "idx_quiz_context_concept",
    "idx_quiz_attempts_user_created",
    "idx_quiz_attempts_created",
    "idx_flashcards_created",
    "idx_sessions_user_started",
    "idx_note_concepts_concept",
    "idx_feedback_session",
    "idx_course_chunks_catalog",
}

DROP_CANDIDATES = {
    "idx_users_google_id",
    "newsletter_emails_email_idx",
    "idx_user_courses_user_id",
    "idx_user_roles_user_id",
    "idx_room_reactions_message_id",
    "idx_gradescope_links_enrollment",
    "idx_course_chunks_course_id",
    "idx_quiz_attempts_user",
    "idx_sessions_user",
}

# (table, constraint) of every CHECK the constraints file's first section adds.
CHECKS = {
    ("flashcards", "flashcards_last_rating_check"),
    ("flashcards", "flashcards_times_reviewed_check"),
    ("quiz_attempts", "quiz_attempts_score_check"),
    ("quiz_attempts", "quiz_attempts_total_check"),
    ("quiz_attempts", "quiz_attempts_mastery_range_check"),
    ("graph_nodes", "graph_nodes_mastery_score_check"),
    ("graph_nodes", "graph_nodes_times_studied_check"),
    ("graph_edges", "graph_edges_strength_check"),
    ("graph_edges", "graph_edges_no_self_loop"),
    ("messages", "messages_role_check"),
    ("feedback", "feedback_type_check"),
    ("feedback", "feedback_rating_check"),
    ("gradebook_categories", "gradebook_categories_weight_check"),
    ("users", "users_total_xp_check"),
    ("users", "users_level_check"),
    ("users", "users_streak_count_check"),
    ("users", "users_longest_streak_check"),
    ("users", "users_daily_goal_xp_check"),
    ("xp_events", "xp_events_amount_check"),
    ("xp_rules", "xp_rules_amount_check"),
    ("achievements", "achievements_xp_reward_check"),
    ("achievement_triggers", "achievement_triggers_trigger_threshold_check"),
    ("documents", "documents_index_counters_check"),
    ("email_broadcasts", "email_broadcasts_counts_check"),
    ("terms", "terms_dates_check"),
}


def declared_checks() -> set[tuple[str, str]]:
    """The (table, constraint) rows of the constraints file's VALUES list.

    A constraint name always has an underscore, which is what tells a row from
    the `role IN ('user', 'assistant', ...)` list inside one of them.
    """
    return set(re.findall(r"\(\s*'(\w+)',\s*'(\w+_\w+)',", _sql(CONSTRAINTS)))


# ── both files ──────────────────────────────────────────────────────────────


def test_both_files_exist_and_indexes_apply_first():
    indexes, constraints = _path(INDEXES).name, _path(CONSTRAINTS).name
    assert is_valid_migration_name(indexes) and is_valid_migration_name(constraints)
    assert re.match(r"^\d{14}_", indexes) and re.match(r"^\d{14}_", constraints)
    assert indexes < constraints


def test_each_file_bounds_its_lock_waits_before_anything_else():
    for suffix in (INDEXES, CONSTRAINTS):
        assert _sql(suffix).startswith("SET LOCAL lock_timeout = '5s';"), suffix


def test_nothing_runs_concurrently():
    """A migration is one transaction; CONCURRENTLY would fail the whole file."""
    for suffix in (INDEXES, CONSTRAINTS):
        assert "CONCURRENTLY" not in _sql(suffix).upper(), suffix


def test_neither_file_is_destructive_for_the_promotion_preflight():
    """Migrations apply BEFORE the code merges; the runner blocks on these."""
    assert scan_destructive([_path(INDEXES), _path(CONSTRAINTS)]) == []


def test_neither_file_touches_what_other_changes_own():
    """Policies, grants, functions and the vector index settings are owned by
    other migrations, and so are the two unique keys that need code changes."""
    for suffix in (INDEXES, CONSTRAINTS):
        sql = _sql(suffix).upper()
        for owned in ("CREATE POLICY", "DROP POLICY", "GRANT ", "REVOKE ", "FUNCTION",
                      "HNSW", "MATCH_COURSE_CHUNKS", "ROW LEVEL SECURITY",
                      "DOCUMENTS_USER_REQUEST", "GRADESCOPE_COURSE_LINKS_ENROLLMENT_KEY"):
            assert owned not in sql, f"{suffix}: {owned}"


# ── indexes ─────────────────────────────────────────────────────────────────


def test_every_index_statement_is_guarded():
    sql = _sql(INDEXES)
    creates = re.findall(r"CREATE\s+(?:UNIQUE\s+)?INDEX\s+(.*?)\s+ON\s", sql)
    assert creates and all(c.startswith("IF NOT EXISTS ") for c in creates), creates
    drops = re.findall(r"DROP INDEX\s+(\S+\s+\S+)", sql)
    assert drops and all(d.upper() == "IF EXISTS" for d in drops), drops


def test_the_new_indexes_are_exactly_the_audited_set():
    created = set(re.findall(r"CREATE INDEX IF NOT EXISTS (\w+)", _sql(INDEXES)))
    assert created == NEW_INDEXES


def test_the_indexes_carry_the_columns_their_queries_need():
    sql = _sql(INDEXES)
    for fragment in (
        # Both achievement stat readers are answered from the index alone.
        "idx_room_messages_user_room ON public.room_messages (user_id, room_id)",
        # The history page's order, tiebreaker included: no sort.
        "idx_quiz_attempts_user_created ON public.quiz_attempts (user_id, created_at DESC, id DESC)",
        "idx_sessions_user_started ON public.sessions (user_id, started_at DESC)",
        # order=created_at.desc,id on the catalog readers.
        "idx_course_chunks_catalog ON public.course_chunks (course_id, created_at DESC, id) "
        "WHERE category = 'catalog'",
        "idx_enrollments_offering ON public.enrollments (offering_id, user_id)",
        "idx_room_members_user ON public.room_members (user_id, room_id)",
    ):
        assert fragment in sql, fragment


def test_only_the_agreed_indexes_can_be_dropped():
    sql = _sql(INDEXES)
    listed = set(re.findall(r"'((?:idx|newsletter)_\w+)'", sql))
    assert listed == DROP_CANDIDATES
    # The two graph indexes stay: their covering unique keys are much wider
    # and "all of this student's nodes/edges" is the hottest graph read.
    assert "idx_graph_nodes_user" not in sql
    assert "idx_graph_edges_user" not in sql
    # No bare, by-name drop: the only DROP INDEX is the guarded dynamic one.
    assert sql.count("DROP INDEX") == 1
    assert "EXECUTE format('DROP INDEX IF EXISTS public.%I', cand)" in sql


def test_a_drop_needs_a_covering_index_found_in_the_catalog():
    """Names have drifted between environments; coverage is proven at apply
    time, and an index nothing covers is kept with a WARNING."""
    sql = _sql(INDEXES)
    guard, drop = sql.index("IF cover IS NULL THEN"), sql.index("EXECUTE format('DROP INDEX")
    assert guard < drop
    between = sql[guard:drop]
    assert "RAISE WARNING" in between and "CONTINUE;" in between
    for column_vector in ("indkey", "indclass", "indcollation", "indoption"):
        assert f"j.{column_vector}::text" in sql, column_vector
    assert "j.indisvalid" in sql and "j.indpred IS NULL" in sql
    assert "NOT i.indisunique" in sql
    # The replacements exist before their predecessors are judged.
    assert sql.index("idx_quiz_attempts_user_created ON") < sql.index("FOREACH cand")


# ── constraints ─────────────────────────────────────────────────────────────


def test_every_added_constraint_is_not_valid():
    sql = _sql(CONSTRAINTS)
    added = re.findall(r"ADD CONSTRAINT[^;]*;", sql)
    assert len(added) >= 6
    for statement in added:
        assert "NOT VALID" in statement, statement


def test_every_validation_is_caught_in_its_own_block():
    """An exception inside a plpgsql BEGIN/EXCEPTION block rolls back only that
    block, so one constraint's bad rows cannot fail the file."""
    sql = _sql(CONSTRAINTS)
    validations = [m.start() for m in re.finditer(r"VALIDATE CONSTRAINT", sql)]
    assert len(validations) >= 7
    for at in validations:
        before = sql[:at]
        opened = before.rindex(" BEGIN ")
        assert "ALTER TABLE" in before[opened:], "VALIDATE is not the block's own statement"
        assert "EXCEPTION" not in before[opened:]
        handler = sql[at:sql.index(" END;", at)]
        assert re.search(r"EXCEPTION WHEN (check_violation|foreign_key_violation) THEN", handler)
        assert "RAISE WARNING" in handler


def test_the_check_list_is_the_audited_set_and_runs_through_one_guarded_loop():
    assert declared_checks() == CHECKS
    sql = _sql(CONSTRAINTS)
    assert ("'ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (%s) NOT VALID'") in sql
    # Skipped when a constraint of that name is already there (a re-run).
    add = sql.index("ADD CONSTRAINT %I CHECK")
    assert "IF NOT EXISTS ( SELECT 1 FROM pg_constraint" in sql[sql.index("LOOP"):add]


def test_checks_admit_every_value_a_writer_legitimately_stores():
    sql = _sql(CONSTRAINTS)
    # An open or abandoned attempt has no score; a scored one has a total.
    assert "score IS NULL OR (total IS NOT NULL AND score >= 0 AND score <= total)" in sql
    # 'model'/'system' are legacy roles the history reader still handles.
    assert "role IN ('user', 'assistant', 'model', 'system')" in sql
    # The API writes percent (0..100); the account seed packs write 0..1.
    assert "weight >= 0 AND weight <= 100" in sql
    # A rule may be switched to 0 XP; an award is never 0.
    assert "'amount >= 0'" in sql and "'amount > 0'" in sql
    assert "last_rating BETWEEN 1 AND 3" in sql


def test_not_null_is_set_only_after_its_check_validated():
    sql = _sql(CONSTRAINTS)
    assert sql.count("ALTER COLUMN") == 1
    helper = "CHECK (enrollment_id IS NOT NULL) NOT VALID"
    validate = "VALIDATE CONSTRAINT assignments_enrollment_id_not_null"
    set_not_null = "ALTER COLUMN enrollment_id SET NOT NULL"
    drop_helper = "DROP CONSTRAINT assignments_enrollment_id_not_null"
    order = [sql.index(s) for s in (helper, validate, set_not_null, drop_helper)]
    assert order == sorted(order)
    # A failed validation leaves the column nullable: it RETURNs first.
    failed = sql[sql.index(validate):sql.index(set_not_null)]
    assert "EXCEPTION WHEN check_violation THEN" in failed and "RETURN;" in failed


def test_a_mixed_case_username_skips_the_rule_instead_of_locking_the_profile():
    """Postgres re-checks a row's CHECKs on ANY update, so a NOT VALID rule on
    a handle with a capital would stop that student editing their profile."""
    sql = _sql(CONSTRAINTS)
    assert "CHECK (username = lower(username)) NOT VALID" in sql
    validate = sql.index("VALIDATE CONSTRAINT user_profiles_username_lowercase")
    handler = sql[validate:sql.index("END $$;", validate)]
    assert "EXCEPTION WHEN check_violation THEN" in handler
    assert "DROP CONSTRAINT user_profiles_username_lowercase" in handler
    assert "RAISE WARNING" in handler
    # The CHECK replaces a second index: the existing UNIQUE already covers
    # lowercase-only data.
    assert "CREATE UNIQUE INDEX" not in sql and "CREATE INDEX" not in sql


def test_user_settings_keys_are_replaced_by_definition_not_by_name():
    sql = _sql(CONSTRAINTS)
    assert "fk_user_settings" not in sql
    for column in ("equipped_avatar_frame_id", "equipped_banner_id",
                   "equipped_name_color_id", "equipped_title_id", "featured_role_id"):
        assert f"'{column}'" in sql, column
    assert "k.confdeltype <> 'n'" in sql and "k.conkey = ARRAY[col_num]" in sql
    assert "k.confrelid = parent" in sql
    assert ("FOREIGN KEY (%I) REFERENCES public.%I (id) ON DELETE SET NULL NOT VALID") in sql
    assert "format('user_settings_%s_fkey', f.col)" in sql


def test_orphan_cosmetic_links_go_before_the_key_is_validated():
    sql = _sql(CONSTRAINTS)
    add = sql.index("ADD CONSTRAINT achievement_cosmetics_cosmetic_id_fkey")
    delete = sql.index("DELETE FROM public.achievement_cosmetics")
    validate = sql.index("VALIDATE CONSTRAINT", delete)
    assert add < delete < validate
    assert "REFERENCES public.cosmetics (id) ON DELETE CASCADE NOT VALID" in sql
    # The only rows this file deletes, and it says how many.
    assert sql.count("DELETE FROM") == 1
    assert "GET DIAGNOSTICS removed = ROW_COUNT" in sql


def test_legacy_checks_are_validated_and_deduplicated_by_definition():
    sql = _sql(CONSTRAINTS)
    # 20260828172725: production's source CHECK is not called what a replay calls it.
    assert "VALIDATE CONSTRAINT assignments_source_check" not in sql
    assert "ILIKE '%gradescope%'" in sql and "ILIKE '%image_width%'" in sql
    assert "NOT c.convalidated" in sql
    # The duplicate curve_mode CHECK: same definition, keep one.
    assert "PARTITION BY pg_get_constraintdef(c.oid)" in sql
    assert "WHERE d.n > 1" in sql
    assert "DROP CONSTRAINT user_courses_curve_mode" not in sql


def test_the_preflight_covers_every_data_dependent_rule():
    """The header tells the operator what to run first; a rule added without
    its query would be a rule nobody checks before promoting."""
    raw = _path(CONSTRAINTS).read_text(encoding="utf-8")
    preflight = [line for line in raw.splitlines() if line.startswith("--   SELECT count(*)")]
    text = "\n".join(preflight)
    for table in sorted({table for table, _ in CHECKS} | {
        "user_profiles", "assignments", "achievement_cosmetics", "rooms", "room_messages",
    }):
        assert re.search(rf"FROM {table}\b", text), table
