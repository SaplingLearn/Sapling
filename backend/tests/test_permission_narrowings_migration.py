"""20261203211919_schema_hardening_permission_narrowings.sql, read as text.

The behaviour is pinned against a real database in
tests/integration/test_permission_narrowings_db.py. This file holds what can
be checked without one, and what ties the migration to the code that must
agree with it: the house rules for a migration, the deploy-order guard around
the revokes the previous release cannot survive under `db_user_scope=enforce`,
and the two column lists that exist both in SQL and in Python.
"""
from __future__ import annotations

import re
from pathlib import Path

from promotion import preflight
from services.quiz.attempts import ATTEMPT_INSERT_COLUMNS

BACKEND = Path(__file__).resolve().parents[1]
MIG_DIR = BACKEND / "db" / "migrations"
NAME = "20261203211919_schema_hardening_permission_narrowings.sql"
PATH = MIG_DIR / NAME
SQL = PATH.read_text(encoding="utf-8")
CODE = preflight._strip_comments(SQL)       # statements only: the header names many things

GUARD_OPEN = "IF v_enforce_configured THEN"
BODY_BEGIN = "BEGIN section 5 body"
BODY_END = "END section 5 body"


def test_it_sorts_after_the_other_hardening_files_it_builds_on():
    files = sorted(p.name for p in MIG_DIR.glob("*.sql"))
    assert NAME in files
    for earlier in ("20261203101453_schema_hardening_security.sql",
                    "20261203101852_schema_hardening_owned_references.sql"):
        assert files.index(earlier) < files.index(NAME)


def test_it_follows_the_house_rules_for_a_migration():
    first = next(line for line in SQL.splitlines() if line.strip() and not line.startswith("--"))
    assert first == "SET LOCAL lock_timeout = '5s';"
    assert not re.search(r"\bCONCURRENTLY\b", CODE, re.I)
    assert not re.search(r"^\s*(BEGIN|COMMIT)\s*;", CODE, re.I | re.M)   # the runner's one transaction
    # Nothing the promotion preflight calls destructive (it would need --allow-destructive).
    assert preflight.scan_destructive([PATH]) == []


def test_every_function_pins_its_search_path():
    # CREATE OR REPLACE clears function settings, so each definition restates its own.
    heads = re.findall(r"CREATE OR REPLACE FUNCTION\s+([\w.]+)\s*\((.*?)\bAS \$\$", CODE, re.S)
    assert len(heads) == 8, [h[0] for h in heads]
    for name, head in heads:
        if name == "public.match_course_chunks":
            continue                                # pinned by ALTER: the test below
        assert re.search(r"\bSET search_path\s*=", head), f"{name} does not pin search_path"
    definer = {name for name, head in heads if "SECURITY DEFINER" in head}
    assert definer == {
        "public.match_course_chunks",              # reads columns the token cannot
        "public.apply_mastery_delta",              # writes columns the token cannot
        "app_auth.retire_friend_request",          # writes the request whoever unfriended
        "app_auth.clear_revoked_role_display",     # writes user_settings on a service-role delete
        "app_auth.clear_removed_cosmetic_display",
    }
    # The two triggers that ask WHO is writing must run as the caller.
    for invoker in ("app_auth.check_friend_request_status", "app_auth.guard_graph_node_server_columns"):
        assert invoker not in definer
        body = SQL[SQL.index(f"FUNCTION {invoker}"):]
        assert "current_user" in body[:body.index("END $$;")]


def test_match_course_chunks_is_created_where_pgvector_is_not_in_public():
    # Postgres checks a LANGUAGE sql body at CREATE time under the function's
    # OWN SET clauses. A hosted project may hold pgvector in `extensions`, and
    # with `SET search_path = public, pg_temp` in the CREATE the body's `<=>`
    # does not resolve there: "operator does not exist", and the whole file
    # rolls back. So the CREATE carries no SET clause (the body is checked
    # under the migration session's path, which also resolved VECTOR(768) in
    # the signature), and the very next statement pins the path whatever the
    # settings block after it does.
    start = CODE.index("CREATE OR REPLACE FUNCTION public.match_course_chunks")
    head = CODE[start:CODE.index("AS $$", start)]
    assert "LANGUAGE sql" in head and "SECURITY DEFINER" in head
    assert not re.search(r"\bSET\b", head), "a SET clause in the CREATE is applied to the body check"
    after = CODE[CODE.index("$$;", start) + len("$$;"):].lstrip()
    pin = "ALTER FUNCTION public.match_course_chunks(vector, integer, text, text) SET search_path = public, pg_temp;"
    assert after.startswith(pin), after[:200]
    # The settings block widens that path to pgvector's schema. Its one early
    # exit comes after the pin above, and its path ALTER is outside the inner
    # exception block, so a failure there fails the file rather than passing.
    block = after[len(pin):after.index("END $$;")]
    assert "format('public, %I, pg_temp', v_schema)" in block
    assert block.index("SET search_path = %s") < block.index("hnsw.ef_search")
    assert block.index("SET search_path = %s") < block.rindex("EXCEPTION WHEN OTHERS")
    # Everything the body names is schema-qualified but pgvector's operator.
    body = CODE[CODE.index("AS $$", start):CODE.index("$$;", start)]
    relations = re.findall(r"\b(?:FROM|JOIN)\s+([\w.]+)", body)
    assert {r for r in relations if "." not in r} <= {"reader", "nearest"}, relations
    for call in re.findall(r"\b(effective_reader|is_token_session|chunk_in_reader_school|chunk_has_live_source)\(", body):
        assert f"app_auth.{call}(" in body
    assert not re.search(r"(?<!app_auth\.)\b(effective_reader|is_token_session|chunk_in_reader_school|chunk_has_live_source)\(", body)
    # The only other LANGUAGE sql function names nothing outside pg_catalog,
    # so its empty path cannot fail the same way. A third one draws a look.
    sql_fns = re.findall(r"CREATE OR REPLACE FUNCTION\s+([\w.]+)\s*\((?:(?!AS \$\$).)*?LANGUAGE sql\b", CODE, re.S)
    assert sql_fns == ["app_auth.is_token_session", "public.match_course_chunks"], sql_fns


def test_a_definer_function_takes_its_subject_from_the_token_not_the_argument():
    match = SQL[SQL.index("CREATE OR REPLACE FUNCTION public.match_course_chunks"):]
    match = match[:match.index("$$;")]
    assert "app_auth.effective_reader(filter_user_id)" in match
    assert "app_auth.is_token_session()" in match          # no minted user under a token: no rows
    assert not re.search(r"=\s*filter_user_id\b", match)   # never compared directly
    delta = SQL[SQL.index("CREATE OR REPLACE FUNCTION public.apply_mastery_delta"):]
    delta = delta[:delta.index("$$;")]
    assert "app_auth.effective_reader(p_user_id)" in delta
    assert not re.search(r"user_id\s*=\s*p_user_id\b", delta)


def test_match_course_chunks_gets_its_scan_settings_back():
    # CREATE OR REPLACE cleared what 20261203101453 stored on the function.
    after = CODE[CODE.index("CREATE OR REPLACE FUNCTION public.match_course_chunks"):]
    for setting in ("SET search_path = %s", "SET hnsw.ef_search = %L", "SET hnsw.iterative_scan = %L"):
        assert setting in after, setting


def _column_list(pattern: str) -> set[str]:
    m = re.search(pattern, CODE, re.S)
    assert m, pattern
    return set(re.findall(r"'(\w+)'", m.group(1)))


def test_the_chunk_columns_a_token_may_read_cover_what_student_scoped_code_reads():
    granted = _column_list(r"table_name = 'course_chunks'\s+AND c\.column_name IN \((.*?)\)")
    assert granted == {"id", "course_id", "chunk_text", "category", "created_at"}
    # Never who uploaded it, which document it came from, or the vector.
    assert not granted & {"uploader_id", "doc_id", "embedding", "visibility", "chunk_hash"}
    # The two student-scoped readers (the tutor's catalog read and the topic
    # checklist): what they select, filter and order on is inside the grant.
    for rel in ("services/tutor/course.py", "services/topic_checklist_service.py"):
        src = (BACKEND / rel).read_text(encoding="utf-8")
        assert src.count('table("course_chunks")') == 1, rel
        call = src[src.index('table("course_chunks")'):]
        call = call[:call.index("limit=5")]             # the end of that one call
        named = set(re.findall(r'"(\w+)":\s*f?"(?:eq|in|is|not)\.', call))
        named |= {c for cols in re.findall(r'"((?:\w+,)*\w+)"(?= if evidence|,\n)', call)
                  for c in cols.split(",")}
        named |= {c.split(".")[0] for o in re.findall(r'order="([\w.,]+)"', call) for c in o.split(",")}
        assert named, rel
        assert named <= granted, f"{rel} names {sorted(named - granted)} outside the SELECT grant"


def test_the_attempt_insert_grant_is_the_list_the_code_checks():
    granted = _column_list(r"table_name = 'quiz_attempts'\s+AND c\.column_name IN \((.*?)\)")
    # The learning system's Exam Twin column is granted by its own hardening
    # unit, which runs after this file (the learning system's tables and
    # columns are newer than this hardening).
    from db.migration_units import unit_sql

    hardening = unit_sql("20261206180000_learning_system_hardening.sql")
    assert "GRANT INSERT (session_mode) ON public.quiz_attempts TO authenticated" in hardening
    # Graph Mode's lasso quiz (spec 8.7) stores its concepts on the attempt;
    # its own migration grants that column, after the column exists.
    lasso = unit_sql("20261207062112_quiz_attempts_concept_node_ids_insert_grant.sql")
    assert "GRANT INSERT (concept_node_ids) ON public.quiz_attempts TO authenticated" in lasso
    assert granted | {"session_mode", "concept_node_ids"} == set(ATTEMPT_INSERT_COLUMNS)


def test_column_grants_are_built_from_the_catalog():
    # A column another migration drops must not fail a GRANT here.
    assert not re.search(r"GRANT\s+(SELECT|INSERT|UPDATE)\s*\(\s*[a-z_]+\s*,", CODE)
    assert CODE.count("FROM information_schema.columns c") == 2


SECTION_5_STATEMENTS = (
    "REVOKE ALL ON public.gradescope_credentials FROM authenticated",
    "DROP POLICY IF EXISTS gradescope_credentials_select_own",
    "DROP POLICY IF EXISTS gradescope_credentials_insert_own",
    "DROP POLICY IF EXISTS gradescope_credentials_update_own",
    "DROP POLICY IF EXISTS gradescope_credentials_delete_own",
    "REVOKE ALL ON FUNCTION public.apply_mastery_delta(",
    "REVOKE INSERT ON public.node_mastery_events FROM authenticated",
    "DROP POLICY IF EXISTS node_mastery_events_insert_own",
    "REVOKE UPDATE ON public.quiz_attempts FROM authenticated",
    "DROP POLICY IF EXISTS quiz_attempts_update_own",
    "REVOKE INSERT ON public.quiz_attempts FROM authenticated",
)


def test_what_the_previous_release_cannot_survive_is_behind_the_guard():
    # Each of these refuses a statement the previous release makes under a
    # student's token. They run only past the `db_user_scope` guard, and
    # between the markers the operator's follow-up migration copies.
    # The header quotes the two markers; the block's own are the last ones.
    guard, begin, end = SQL.index(GUARD_OPEN), SQL.rindex(BODY_BEGIN), SQL.rindex(BODY_END)
    assert guard < begin < end
    skipped = SQL[guard:begin]
    assert "RAISE WARNING 'section 5 skipped" in skipped and "RETURN;" in skipped
    for stmt in SECTION_5_STATEMENTS:
        assert SQL.count(stmt) == 1, stmt
        assert begin < SQL.index(stmt) < end, f"{stmt} is outside the guarded body"
    # Nothing else in the body: it must stay a block that is safe to repeat.
    body = preflight._strip_comments(SQL[begin:end])
    verbs = re.findall(r"^\s*(REVOKE|DROP|GRANT|EXECUTE|SELECT|ALTER|CREATE|UPDATE|DELETE|INSERT)\b", body, re.M)
    assert sorted(set(verbs)) == ["DROP", "EXECUTE", "REVOKE", "SELECT"]


def test_the_guard_reads_every_way_the_flag_can_resolve_to_enforce():
    guard = SQL[SQL.index("-- THE GUARD."):SQL.index(GUARD_OPEN)]
    for needle in (
        "f.key = 'db_user_scope'",
        "f.default_variant = 'enforce'",
        "f.rollout_percent > 0 AND f.rollout_variant = 'enforce'",
        "t.flag_key = 'db_user_scope' AND t.variant = 'enforce'",
        "to_regclass('public.feature_flags')",        # a bare database has no flag tables
    ):
        assert needle in guard, needle
    # The flag itself: these are the stored shapes services/feature_flags.py reads.
    from services.feature_flags import REGISTRY

    flag = REGISTRY["db_user_scope"]
    assert tuple(flag.variants) == ("off", "shadow", "enforce")


def test_narrowings_that_are_safe_in_both_orders_are_not_guarded():
    # Sections 1-4 apply everywhere: they must come before the guarded block.
    guard = SQL.index("-- THE GUARD.")
    for stmt in (
        "REVOKE SELECT ON public.course_chunks FROM authenticated",
        "REVOKE ALL ON public.course_chunk_sources FROM authenticated",
        "CREATE TRIGGER trg_friend_requests_status",
        "CREATE TRIGGER trg_friendships_retire_request",
        "CREATE TRIGGER trg_user_roles_clear_display",
        "CREATE TRIGGER trg_user_cosmetics_clear_display",
        "CREATE TRIGGER trg_graph_nodes_server_columns",
    ):
        assert SQL.count(stmt) == 1 and SQL.index(stmt) < guard, stmt


def test_the_status_check_is_never_left_not_valid():
    block = CODE[CODE.index("ADD CONSTRAINT friend_requests_status_check"):]
    block = block[:block.index("END $$;")]
    assert "NOT VALID" in block
    # Either validated, or dropped again with a counted WARNING.
    assert "VALIDATE CONSTRAINT friend_requests_status_check" in block
    assert "DROP CONSTRAINT friend_requests_status_check" in block and "RAISE WARNING" in block


def test_the_one_time_cleanups_only_touch_what_they_say_and_report_a_count():
    relabel = CODE[CODE.index("UPDATE public.friend_requests r\n           SET status = 'unfriended'"):]
    relabel = relabel[:relabel.index("END $$;")]
    assert "r.status = 'accepted'" in relabel and "NOT EXISTS" in relabel
    assert "interval '5 minutes'" in relabel            # an accept in flight is left alone
    assert "RAISE NOTICE 'friend_requests: %" in relabel
    display = CODE[CODE.index("UPDATE public.user_settings s\n       SET featured_role_id = NULL\n     WHERE s.featured_role_id IS NOT NULL"):]
    display = display[:display.index("END $$;")]
    assigned = set(re.findall(r"^\s+(?:SET\s+)?(\w+)\s+= (?:NULL|h\.\w+),?$", display, re.M))
    assert assigned == {"featured_role_id", "equipped_avatar_frame_id", "equipped_banner_id",
                        "equipped_name_color_id", "equipped_title_id"}
    assert "RAISE NOTICE 'user_settings: featured role cleared on %" in display
    assert not re.search(r"\bDELETE\s+FROM\b", CODE, re.I)


def test_the_footer_gives_a_preflight_for_every_data_dependent_rule():
    footer = SQL[SQL.index("-- Preflight (read-only"):]
    assert not preflight._strip_comments(footer).strip()      # comments only
    for needle in (
        "AS section_5_skipped",
        "r.status = 'accepted'",
        "status NOT IN ('pending', 'accepted', 'declined', 'unfriended')",
        "s.featured_role_id IS NOT NULL",
        "public.user_cosmetics uc",
    ):
        assert needle in footer, needle
    assert footer.count("SELECT count(*)") == 4
