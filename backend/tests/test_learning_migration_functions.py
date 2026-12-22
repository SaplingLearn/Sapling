"""A SQL function re-created by a later migration keeps every earlier change
(learning-loop spec §13 A123 × A127).

`CREATE OR REPLACE FUNCTION` replaces the whole body. Migrations apply in
filename order, so the LAST definition of a function is what the database
runs. A migration written on an older base drops what a branch merged in
between added: A127's 20261108092032 re-created learning_evidence_commit from
the pre-A123 body, which, applied after A123's 20261108072715, removed A123's
shared item lock and its refusal of a retired item's grade, and refused
A123's journaled replay keys outright. 20261108103333 reconciles the two.

REGISTRY lists, for every function (name and arity) that a migration from the
wave-2 day on (2026-11-08) defines and that is defined more than once, the
change EACH defining migration made: substrings its body must keep (`requires`)
and, for a change that removed something, substrings it must not bring back
(`forbids`). The tests below fail when:
  - a function in scope is missing from the registry, or a migration defines
    it without an entry (a new re-definition must declare its change here);
  - an entry's markers are not what that migration's definition says (so no
    entry is vacuous);
  - the last definition drops a required marker or brings back a forbidden one.
Markers are matched in the body with SQL line comments removed, so a comment
can never satisfy one.
"""

from __future__ import annotations

from db.migration_units import MIGRATION_UNITS
import re
from typing import NamedTuple

MIGRATIONS = MIGRATION_UNITS
#: Definitions from this day on are in scope (the wave-2 migrations, and the
#: base's checklist-budget fix of the same day).
WAVE2_START = "20261108000000"


class Change(NamedTuple):
    requires: tuple[str, ...] = ()
    forbids: tuple[str, ...] = ()


#: 20261125074254's narrowing of the checklist budget's unknown-price guard.
_FUNCTION_SEAM_FREE = (
    "(cost_usd IS NULL AND (provider IS DISTINCT FROM 'function'\n"
    "                                         OR model IS NULL OR model NOT LIKE 'function:%'))"
)

#: 20261208030110's dollar caps: the student's AI plan, monthly 10x daily.
_PLAN_DAILY_CAP = "cap_daily := (public.ai_plan_resolve(p_user_id)->>'limit_usd')::numeric;"
_PLAN_MONTHLY_CAP = "cap_monthly := cap_daily * 10;"

REGISTRY: dict[tuple[str, int], dict[str, Change]] = {
    # main's Canopy metrics (not a loop function): in scope because main's
    # wave 2 re-created it on 2026-11-08 (#116/#119). Each definition is the
    # previous one plus its own change, copied verbatim.
    ("canopy_metrics", 0): {
        "20260921055024_canopy_metrics.sql": Change(
            requires=("'active_users'", "'counts'", "'totals'", "'llm_cost_cents'"),
        ),
        # #760: completed quizzes count only scored attempts
        "20261106055333_state_machines_audit.sql": Change(
            requires=("WHERE completed_at >= now() - interval '30 days' AND score IS NOT NULL",),
        ),
        # #116/#119: the job-queue and weekly LLM-cost numbers (the queue's
        # two keys were taken out again by 20261221050013, below)
        "20261108213623_jobs_upkeep.sql": Change(
            requires=(
                "public.llm_cost_per_active_user_weekly()",
                "jsonb_strip_nulls(jsonb_build_object(",
            ),
        ),
        # Trov 199: the job queue dropped, and its two keys with it
        "20261221050013_drop_job_queue.sql": Change(
            forbids=("'jobs_dead_lettered'", "'jobs_queue_depth'", "public.jobs"),
        ),
    },
    # main's dormant mastery move (not a loop function; no backend code calls
    # it): in scope because main's schema hardening re-created it on
    # 2026-12-03 (#989, L6).
    ("apply_mastery_delta", 6): {
        "20261106055333_state_machines_audit.sql": Change(
            requires=("FOR UPDATE", "GREATEST(0.0, LEAST(1.0, v_before + COALESCE(p_delta, 0.0)))"),
        ),
        # L6: owner resolved from the session, SECURITY DEFINER, empty path
        "20261203211919_schema_hardening_permission_narrowings.sql": Change(
            requires=("SECURITY DEFINER", "app_auth.effective_reader(p_user_id)", "g.user_id = v_owner"),
            forbids=("g.user_id = p_user_id",),
        ),
    },
    # main's RAG search (not a loop function): re-created by main on
    # 2026-12-03 (school scope, the hardening's reader and definer rights).
    ("match_course_chunks", 4): {
        "20260920072705_course_chunk_visibility.sql": Change(
            requires=("c.visibility = 'shared'", "course_chunk_contributors k"),
        ),
        # #760: a chunk with only trashed sources is not served; the inline
        # check became app_auth.chunk_has_live_source (20261203060408)
        "20261106055333_state_machines_audit.sql": Change(
            requires=("c.embedding IS NOT NULL",),
        ),
        # shared rows only within the reader's school; the live-source helper
        "20261203060408_course_chunks_school_scope.sql": Change(
            requires=("app_auth.chunk_in_reader_school(", "app_auth.chunk_has_live_source(c.id)"),
            forbids=("FROM course_chunk_sources s",),
        ),
        # the reader resolved once; a stable order (H2)
        "20261203101453_schema_hardening_security.sql": Change(
            requires=("app_auth.effective_reader(filter_user_id)", "ORDER BY n.distance + 0, n.id"),
        ),
        # definer rights, and a token session must name its reader
        "20261203211919_schema_hardening_permission_narrowings.sql": Change(
            requires=("SECURITY DEFINER", "app_auth.is_token_session()"),
        ),
        # Trov #172: each row's provenance (DROP + CREATE: a RETURNS TABLE change)
        "20261212234119_match_course_chunks_provenance.sql": Change(
            requires=("is_course_material  BOOLEAN", "source_shareability TEXT",
                      "d.shareability_confidence >= 0.6"),
        ),
    },
    ("learning_evidence_commit", 5): {
        "20261019131339_learning_evidence_transaction.sql": Change(
            requires=(
                "INSERT INTO learning_evidence_operations",
                "RETURN learning_evidence_receipt(p_user_id,p_operation_id)",
                "'Invalid transaction evidence'",
            )
        ),
        "20261019141950_learning_evidence_forward_repair.sql": Change(
            requires=(
                "'observations'",
                "'Invalid exposure snapshot'",
                "evidence_touch_at=greatest(learner_state.evidence_touch_at,EXCLUDED.evidence_touch_at)",
            )
        ),
        # A123: the shared item lock, the retired refusal, the replay keys
        "20261108072715_learning_evidence_void.sql": Change(
            requires=(
                "pg_advisory_xact_lock_shared(",
                "hashtextextended('check-item-review:'",
                "cr.status='retired'",
                "jsonb_build_object('status','retired','items',retired_items)",
                "'retention','same_session_recheck','propagated_to'",
                "ev.retention,ev.same_session_recheck,ev.propagated_to",
            )
        ),
        # A127: the student's stated confidence, admitted, checked, journaled
        "20261108092032_learning_student_confidence.sql": Change(
            requires=(
                "'student_confidence'",
                "ev.student_confidence BETWEEN 0 AND 1",
                "ev.student_confidence)",
            )
        ),
        # A123 × A127: the union of the two above; it adds nothing of its own
        "20261108103333_learning_evidence_commit_reconcile.sql": Change(),
        # A141: a multi-concept item's row says so, admitted, checked, journaled
        "20261108205812_learning_varied_practice_review.sql": Change(
            requires=(
                "'multi_concept'))",
                "jsonb_typeof(x->'multi_concept') NOT IN ('boolean','null')",
                "ev.multi_concept,",
            )
        ),
        # A162: which of the 26 quiz v2 types an observation came from, and
        # which part of a multi-part item — admitted, checked, journaled.
        # 20261215094918 added the COLUMNS and stopped there, so the
        # allowlist here refused every quiz v2 answer's envelope.
        "20261215095018_evidence_commit_accepts_quiz_surface.sql": Change(
            requires=(
                "'surface_type','part_index',",
                "jsonb_typeof(x->'surface_type') NOT IN ('string','null')",
                "jsonb_typeof(x->'part_index') NOT IN ('number','null')",
                "ev.surface_type,ev.part_index,",
            )
        ),
        # A150: a node's starting score, admitted, checked, journaled
        "20261120070405_learning_evidence_seeds.sql": Change(
            requires=(
                "'student_confidence',\n                'seeds',",
                "jsonb_typeof(x->'seeds') NOT IN ('object','null')",
                "EXISTS(SELECT 1 FROM learner_state l WHERE l.user_id=p_user_id AND l.node_id=t.key)",
                "ev.seeds,",
            )
        ),
    },
    ("learning_evidence_void_snapshot", 3): {
        # A123: the course's journal with each row's replay inputs and void flag
        "20261108072715_learning_evidence_void.sql": Change(
            requires=(
                "'propagated_to',e.propagated_to",
                "'void',(v.event_id IS NOT NULL)",
                "'planning_recheck',e.planning_observation->'same_session_recheck'",
            )
        ),
        # A150: each row's journaled starting scores
        "20261120070405_learning_evidence_seeds.sql": Change(
            requires=("'seeds',e.seeds", "SET extra_float_digits=3")
        ),
    },
    ("check_item_report", 6): {
        # A113 — its signature, kept for a backend deployed before A123. Its
        # auto-retire at the reporters' threshold was superseded by A123 (a
        # report quarantines, never retires), so it is not required.
        "20261108041639_learning_item_quality.sql": Change(
            requires=("RETURNS TABLE (first_report boolean, reporters integer, retire boolean)",)
        ),
        "20261108072715_learning_evidence_void.sql": Change(
            requires=("check_item_report_quarantine(",),
            forbids=("'retired', 'reports'",),  # reports never retire an item
        ),
    },
    ("check_item_report_quarantine", 6): {
        # A123: the report that reaches the threshold quarantines (the hold)
        "20261108072715_learning_evidence_void.sql": Change(
            requires=(
                "pg_advisory_xact_lock(",
                "hashtextextended('check-item-review:'",
                "'Invalid check item report'",
                "check_item_hold_flags(c.lint_flags, 'quarantined')",
                "AND v_status IS DISTINCT FROM 'retired'",
            )
        ),
        # A142: one report per (student, course item), not per hash
        "20261108193927_learning_report_course_key.sql": Change(
            requires=("ON CONFLICT (user_id, course_id, question_hash) DO NOTHING",),
            forbids=("ON CONFLICT (user_id, question_hash)",),
        ),
    },
    ("check_item_review_decide", 4): {
        "20261108041639_learning_item_quality.sql": Change(
            requires=(
                "pg_advisory_xact_lock(",
                "hashtextextended('check-item-review:'",
                "'Invalid check item review'",
                "applied := NOT (v_prev IS NOT DISTINCT FROM 'retired' AND p_status = 'approved')",
            )
        ),
        # A123: approved_at, and the staff hold derived on the decision
        "20261108072715_learning_evidence_void.sql": Change(
            requires=("approved_at", "check_item_hold_flags(c.lint_flags, p_status)")
        ),
    },
    ("misconception_record", 6): {
        "20260929143810_learning_misconceptions_atomic.sql": Change(
            requires=("RETURNS TABLE (id text, count int)",)
        ),
        # A123: the six-argument form looks the item's hash up and goes through
        # the seven-argument one (the retired refusal, the recorded attempt)
        "20261108072715_learning_evidence_void.sql": Change(
            requires=("(SELECT ci.question_hash FROM check_items ci WHERE ci.id = p_check_item_id)",)
        ),
    },
    ("misconception_record", 7): {
        # A123: the retired-item refusal under the shared item lock, and the
        # supporting attempt row the void closure reads
        "20261108072715_learning_evidence_void.sql": Change(
            requires=(
                "pg_advisory_xact_lock_shared(",
                "AND r.status = 'retired'",
                "INSERT INTO misconception_attempts",
                "ON CONFLICT (user_id, node_id, wrong_key) WHERE resolved_at IS NULL",
            )
        ),
        # A142: nothing is recorded on a node the student does not own
        "20261108193927_learning_report_course_key.sql": Change(
            requires=("WHERE g.id = p_node_id AND g.user_id = p_user_id", "IF v_owned IS NOT TRUE THEN")
        ),
    },
    ("checklist_budget_admit", 12): {
        # PR #866 B1: the hold and its models are the caller's, checked
        "20261118194745_checklist_budget_any_model.sql": Change(
            requires=("p_held_usd,p_held_tokens,p_models", "'checklist-50k-3x8192-v2'"),
            forbids=("c.deleted_at IS NULL",),
        ),
        # a function-seam usage row's NULL cost is not an unknown price
        "20261125074254_checklist_budget_function_usage.sql": Change(
            requires=(_FUNCTION_SEAM_FREE,),
            forbids=("AND (cost_usd IS NULL OR",),
        ),
        # the dollar caps are the student's AI plan (10x monthly), never the
        # stored account row a worker could only tighten
        "20261208030110_checklist_budget_follows_plan.sql": Change(
            requires=(_PLAN_DAILY_CAP, _PLAN_MONTHLY_CAP, "> cap_daily", "> cap_monthly"),
            forbids=("daily_usd=least(", "> a.daily_usd", "> a.monthly_usd"),
        ),
    },
    ("checklist_budget_start", 3): {
        "20261019125459_checklist_budget.sql": Change(
            requires=("WHERE e.id=r.enrollment_id AND e.user_id=p_user_id",)
        ),
        "20261108033310_checklist_budget_no_course_soft_delete.sql": Change(
            forbids=("c.deleted_at IS NULL",)
        ),
        # a function-seam usage row's NULL cost is not an unknown price
        "20261125074254_checklist_budget_function_usage.sql": Change(
            requires=(_FUNCTION_SEAM_FREE,),
            forbids=("AND (cost_usd IS NULL OR",),
        ),
        # the dollar caps are the student's AI plan (10x monthly)
        "20261208030110_checklist_budget_follows_plan.sql": Change(
            requires=(_PLAN_DAILY_CAP, _PLAN_MONTHLY_CAP, "ds+dh>cap_daily OR ms+mh>cap_monthly"),
            forbids=("> a.daily_usd", ">a.daily_usd", ">a.monthly_usd"),
        ),
    },
    ("posttest_anchors", 5): {
        # A126: each concept's first evidence time, one row per node, keyset-paged
        "20261108093359_learning_posttest_outcomes.sql": Change(
            requires=(
                "min(e.created_at)",
                "e.event_type = 'evidence'",
                "g.course_id IS NOT NULL",
                "LEAST(GREATEST(coalesce(p_limit, 1000), 1), 1000)",
            )
        ),
        # A123 × A126: a void row never anchors (evidence_spans' rule)
        "20261108105254_learning_posttest_anchors_void.sql": Change(
            requires=("AND NOT EXISTS (SELECT 1 FROM learning_evidence_voids v WHERE v.event_id = e.id)",)
        ),
    },
    # #117 stateless_tutor_sessions (main's, not a loop function): in scope
    # because the learning loop's pending sessions carry their loop document
    # (20261111030007). Each definition is the previous one plus its change.
    ("materialize_tutor_session", 5): {
        # the atomic first turn: row lock, sessions row + greeting, pending row gone
        "20261109024225_tutor_pending_sessions.sql": Change(
            requires=(
                "FOR UPDATE",
                "ON CONFLICT (id) DO NOTHING",
                "INSERT INTO public.messages (session_id, role, content, graph_update_json, created_at)",
                "DELETE FROM public.tutor_pending_sessions t WHERE t.session_id = p_session_id",
                "outcome := 'foreign'",
            )
        ),
        # a loop session's row keeps the document it started with
        "20261111030007_tutor_pending_loop_state.sql": Change(
            requires=("COALESCE(r.loop_state, '{}'::jsonb)",)
        ),
        # Tutor hierarchy: a just-ask chat starts with no greeting row
        "20261206010106_tutor_pending_no_greeting.sql": Change(
            requires=("IF r.assistant_reply IS NOT NULL THEN",)
        ),
    },
    ("discard_tutor_session", 5): {
        # a tombstone keeps no content
        "20261109024225_tutor_pending_sessions.sql": Change(
            requires=("assistant_reply = NULL, graph_update = NULL", "FOR UPDATE")
        ),
        # ... and no loop document
        "20261111030007_tutor_pending_loop_state.sql": Change(requires=("loop_state = NULL",)),
    },
    ("checklist_budget_reconcile", None): {},  # arity filled below
}

_HEAD = re.compile(
    r"CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([A-Za-z_][A-Za-z0-9_]*)\s*\(", re.I
)
_DOLLAR = re.compile(r"\$([A-Za-z_]*)\$")
#: A drop of one overload by its argument types (20261206180000 drops the dead
#: 9-argument checklist_budget_admit): its definitions leave the history.
_DROP = re.compile(
    r"DROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?(?:public\.)?([A-Za-z_][A-Za-z0-9_]*)\s*\(", re.I
)


def _strip_comments(sql: str) -> str:
    return re.sub(r"--[^\n]*", "", sql)


def _arity(sql: str, open_paren: int) -> tuple[int, int]:
    """(number of parameters, index after the closing paren)."""
    depth, i, params, current = 0, open_paren, 0, ""
    while True:
        ch = sql[i]
        if ch == "(":
            depth += 1
            if depth > 1:
                current += ch
        elif ch == ")":
            depth -= 1
            if depth == 0:
                if current.strip():
                    params += 1
                return params, i + 1
            current += ch
        elif ch == "," and depth == 1:
            params += 1
            current = ""
        else:
            current += ch
        i += 1


def definitions() -> dict[tuple[str, int], list[tuple[str, str]]]:
    """(name, arity) -> [(migration, definition text)] in apply order. A
    function a later migration drops is not in it (nothing runs it). A DROP
    that the SAME migration follows with a CREATE of the same signature is a
    re-definition (the only way to change a RETURNS TABLE, as
    20261212234119 does for match_course_chunks): the history is kept, so the
    new body is still held to every earlier change."""
    out: dict[tuple[str, int], list[tuple[str, str]]] = {}
    for path in sorted(MIGRATIONS.glob("*.sql")):
        sql = _strip_comments(path.read_text())
        events = sorted([*_HEAD.finditer(sql), *_DROP.finditer(sql)], key=lambda m: m.start())
        for index, m in enumerate(events):
            arity, after = _arity(sql, m.end() - 1)
            if m.re is _DROP:
                key = (m.group(1).lower(), arity)
                recreated = any(
                    later.re is _HEAD and (later.group(1).lower(), _arity(sql, later.end() - 1)[0]) == key
                    for later in events[index + 1:]
                )
                if not recreated:
                    out.pop(key, None)
                continue
            opener = _DOLLAR.search(sql, after)
            close = sql.index(opener.group(0), opener.end())
            text = sql[m.start() : close + len(opener.group(0))]
            out.setdefault((m.group(1).lower(), arity), []).append((path.name, text))
    return out


def _in_scope(defs) -> set[tuple[str, int]]:
    return {
        key
        for key, where in defs.items()
        if len(where) > 1 and any(name >= WAVE2_START for name, _ in where)
    }


def _registry(defs) -> dict[tuple[str, int], dict[str, Change]]:
    """REGISTRY with checklist_budget_reconcile's arity read from its definition
    (one signature; its parameter list spans several lines)."""
    reg = {key: value for key, value in REGISTRY.items() if key[1] is not None}
    [(name, arity)] = [key for key in defs if key[0] == "checklist_budget_reconcile"]
    reg[(name, arity)] = {
        "20261019125459_checklist_budget.sql": Change(requires=("FOR SHARE OF e,o,c",)),
        "20261108033310_checklist_budget_no_course_soft_delete.sql": Change(
            forbids=("c.deleted_at IS NULL",)
        ),
        # PR #866 B1: a bill from one of the reservation's own models, priced
        # by the backend; no fixed model, provider or rate
        "20261118194745_checklist_budget_any_model.sql": Change(
            requires=("= ANY(r.models)", "bill.cost_usd > r.held_usd"),
            forbids=("'gemini-2.5-flash'", "'gemini'", ".0025"),
        ),
    }
    return reg


def test_every_function_redefined_from_the_wave2_day_is_registered():
    defs = definitions()
    assert _in_scope(defs) == set(_registry(defs)), (
        "a function re-created by a migration from 2026-11-08 on is not in REGISTRY "
        "(or one in REGISTRY no longer is): list each defining migration's change"
    )


def test_every_definition_has_an_entry_and_every_entry_a_definition():
    defs = definitions()
    for key, entries in _registry(defs).items():
        assert [name for name, _ in defs[key]] == sorted(entries), key


def test_each_change_is_what_its_own_migration_defines():
    defs = definitions()
    for key, entries in _registry(defs).items():
        bodies = dict(defs[key])
        for migration, change in entries.items():
            for marker in change.requires:
                assert marker in bodies[migration], (key, migration, marker)
            for marker in change.forbids:
                assert marker not in bodies[migration], (key, migration, marker)


def test_the_last_definition_keeps_every_earlier_change():
    defs = definitions()
    for key, entries in _registry(defs).items():
        last_migration, last = defs[key][-1]
        for migration, change in entries.items():
            for marker in change.requires:
                assert marker in last, (
                    f"{key[0]}: {last_migration} drops {marker!r}, added by {migration}"
                )
            for marker in change.forbids:
                assert marker not in last, (
                    f"{key[0]}: {last_migration} brings back {marker!r}, removed by {migration}"
                )


def test_a_dropped_overload_leaves_the_history():
    """20261206180000 drops the dead 9-argument checklist_budget_admit: only
    the 12-argument one the backend calls is still defined."""
    admits = {key for key in definitions() if key[0] == "checklist_budget_admit"}
    assert admits == {("checklist_budget_admit", 12)}


def test_the_parser_reads_signatures_and_bodies():
    sql = (
        "CREATE OR REPLACE FUNCTION f(a text, b numeric(10,2)) RETURNS int "
        "LANGUAGE sql AS $fn$ SELECT 1 $fn$;\n-- CREATE FUNCTION g(x int) AS $$ $$;\n"
        "CREATE FUNCTION public.g() RETURNS void AS $$ BEGIN END $$;"
    )
    stripped = _strip_comments(sql)
    found = [(m.group(1), _arity(stripped, m.end() - 1)[0]) for m in _HEAD.finditer(stripped)]
    assert found == [("f", 2), ("g", 0)]


def test_the_post_test_anchors_leave_the_void_record_out_in_both_branches():
    """A123 × A126: the student branch and the all-students branch of the
    function the database runs both skip a void row, as
    loop_state_store.evidence_spans and the trial export's anchors do."""
    (_, last) = definitions()[("posttest_anchors", 5)][-1]
    assert last.count("NOT EXISTS (SELECT 1 FROM learning_evidence_voids v WHERE v.event_id = e.id)") == 2
