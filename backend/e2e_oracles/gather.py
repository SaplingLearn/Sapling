"""IO gatherers for the #400 E2E Chapter 2 oracle CLI.

Wires the pure judges (`judges.py`) to the live LOCAL stack: one shared
psycopg connection (opened lazily, on the first check that needs it) and
plain `httpx` calls authenticated via a minted `sapling_session` cookie
(`services.session_tokens.mint_session`) — never a hand-rolled token.

Hermetic-safety contract: this module must be importable with no DB, no
network, and no service imports at module scope. `psycopg`, `httpx`, and
every `services.*` import are function-local, mirroring
`tests/integration/conftest.py`'s deferred-import pattern (so the
`load_dotenv()` call in `__main__.main()` always wins the ordering race
against `config`/`services` freezing env vars at import time). `gather`
itself carries no top-level side effects, so importing it eagerly from
`__main__.py` (to build the `CHECKS` registry) never trips this contract.

Both DB and HTTP entry points refuse anything but the local stack
(`require_local`, copied semantics from
`tests/integration/conftest.py:48-84`'s `_db_url_is_local`/
`_require_local_db_url`): exact-hostname loopback matching so a URL that
merely *contains* "127.0.0.1" (e.g. `127.0.0.1.evil.com`) is rejected, not
waved through by a substring check. This CLI runs against a developer's own
local Supabase stack ONLY — never staging or production.

Decisions baked into the checks below (Task 3, #400):

- `counts` covers BOTH `documents` (`GET /api/documents/user/{id}`) and
  `notes` (`GET /api/notes/user/{id}`) — `routes/notes.py::list_user_notes`
  DOES expose a plain per-user list (`{"notes": [...]}`, soft-deleted via
  `deleted_at`), a shape directly comparable to the documents list, so the
  brief's documents-only fallback wasn't needed.
- `orphans` ships all six FK-shaped checks the brief specifies verbatim; every
  table/column name was verified against `db/migrations/0001_baseline_schema.sql`,
  `0021_gradebook.sql`, `0023_graph_integrity.sql`, `0025_study_integrity.sql`
  and `db/seed_local_rich.py` — no renames or drops were needed. Every one of
  these FKs is DB-enforced today, so a live run should always find zero rows;
  the checks exist as a defense-in-depth oracle against pre-FK data, partial
  migrations, or a future schema drift that removes the constraint.
"""

from __future__ import annotations

import argparse
from urllib.parse import urlparse

from e2e_oracles import judges
from e2e_oracles.findings import Finding
from e2e_oracles.logscan import scan_file

_LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})

# One shared psycopg connection per CLI run (module-global; a fresh process
# per invocation, so this never leaks across runs). Opened lazily by the
# first DB-backed check; closed by `close_conn()` in `__main__.main()`'s
# `finally`.
_conn = None


def require_local(url: str, label: str) -> None:
    """Raise `RuntimeError` unless `url`'s hostname is an EXACT loopback match.

    Guards both `SUPABASE_DB_URL` (before any psycopg connect) and
    `--base-url` (before any HTTP call) — this CLI only ever talks to a
    developer's own local stack. `label` names the offending setting in the
    error so a misconfigured env var or flag is easy to trace.
    """
    try:
        host = (urlparse(url).hostname or "").strip().lower()
    except ValueError:
        host = ""
    if host not in _LOCAL_HOSTS:
        raise RuntimeError(
            f"REFUSING to use non-local {label} ({url!r}): host {host!r} is not "
            "one of 127.0.0.1 / localhost / ::1. This CLI only targets a local "
            "stack, never staging or production."
        )


def _db_conn():
    """Return the shared psycopg connection, opening it on first use."""
    global _conn
    if _conn is None:
        import os

        import psycopg
        from psycopg.rows import dict_row

        url = (os.environ.get("SUPABASE_DB_URL") or "").strip()
        require_local(url, "SUPABASE_DB_URL")
        _conn = psycopg.connect(url, autocommit=True, row_factory=dict_row)
    return _conn


def close_conn() -> None:
    """Close the shared connection if one was opened. Safe to call unconditionally."""
    global _conn
    if _conn is not None:
        _conn.close()
        _conn = None


def _authed_get(args: argparse.Namespace, path: str) -> dict:
    """GET `path` off `args.base_url`, authenticated as `args.user`."""
    import httpx

    from services.session_tokens import SESSION_COOKIE_NAME, mint_session

    require_local(args.base_url, "--base-url")
    resp = httpx.get(
        f"{args.base_url}{path}",
        cookies={SESSION_COOKIE_NAME: mint_session(args.user)},
        timeout=15.0,
    )
    resp.raise_for_status()
    return resp.json()


def run_graph(args: argparse.Namespace) -> tuple[list[Finding], int]:
    """`graph`: `GET /api/graph/{user}` payload vs the DB (#355 oracle)."""
    payload = _authed_get(args, f"/api/graph/{args.user}")
    conn = _db_conn()

    db_nodes = conn.execute(
        "SELECT id, course_id FROM graph_nodes WHERE user_id = %s", (args.user,)
    ).fetchall()
    db_edges = conn.execute(
        "SELECT id, source_node_id, target_node_id, relationship_type "
        "FROM graph_edges WHERE user_id = %s",
        (args.user,),
    ).fetchall()
    enrolled_rows = conn.execute(
        "SELECT DISTINCT co.course_id FROM enrollments e "
        "JOIN course_offerings co ON co.id = e.offering_id "
        "WHERE e.user_id = %s",
        (args.user,),
    ).fetchall()
    enrolled_course_ids = {r["course_id"] for r in enrolled_rows}

    findings = judges.graph_findings(payload, db_nodes, db_edges, enrolled_course_ids)
    return findings, 0


def run_counts(args: argparse.Namespace) -> tuple[list[Finding], int]:
    """`counts`: API-reported list lengths vs the DB's own counts.

    Covers `documents` (`routes/documents.py:370` filters `deleted_at IS
    NULL`) and `notes` (`routes/notes.py::list_user_notes`, same soft-delete
    shape) — see the module docstring for why notes wasn't dropped.
    """
    conn = _db_conn()
    findings: list[Finding] = []

    docs_payload = _authed_get(args, f"/api/documents/user/{args.user}")
    api_doc_count = len(docs_payload.get("documents", []))
    db_doc_count = conn.execute(
        "SELECT count(*) AS n FROM documents WHERE user_id = %s AND deleted_at IS NULL",
        (args.user,),
    ).fetchone()["n"]
    findings.extend(judges.count_findings("documents", api_doc_count, db_doc_count))

    notes_payload = _authed_get(args, f"/api/notes/user/{args.user}")
    api_notes_count = len(notes_payload.get("notes", []))
    db_notes_count = conn.execute(
        "SELECT count(*) AS n FROM notes WHERE user_id = %s AND deleted_at IS NULL",
        (args.user,),
    ).fetchone()["n"]
    findings.extend(judges.count_findings("notes", api_notes_count, db_notes_count))

    return findings, 0


# (table, pk_col, column) manifest — hardcoded, so identifiers never come from
# user input; every value is read via a parameterized `%s`, never interpolated.
#
# This lists the ENCRYPTED columns only. Absences are therefore claims. On
# `quiz_responses` (#541 C2) only `answer_text` is listed: it carries the
# student's written answer (short-answer/numeric/algebra formats,
# 20261018010000_quiz_written_responses.sql), so it is encrypted like
# `quiz_attempts.answers_json`. Every other column on that table —
# `selected_index`, `is_correct`, `time_ms`, `confidence`, `question_index` —
# is a plaintext behavioural scalar, the same category as `quiz_attempts.score`
# and `.total`, which #521 also left plaintext on purpose so analytics can
# aggregate without a decrypt. Full rationale in the migration header:
# db/migrations/20260812214402_quiz_responses.sql.
_CIPHERTEXT_MANIFEST: tuple[tuple[str, str, str], ...] = (
    ("topic_checklists", "enrollment_id", "content"),
    ("users", "id", "email"),
    ("user_profiles", "user_id", "name"),
    ("user_profiles", "user_id", "first_name"),
    ("user_profiles", "user_id", "last_name"),
    ("messages", "id", "content"),
    ("room_messages", "id", "text"),
    ("sessions", "id", "summary_json"),
    ("documents", "id", "summary"),
    ("documents", "id", "concept_notes"),
    ("documents", "id", "extracted_text"),
    ("notes", "id", "title"),
    ("notes", "id", "body"),
    ("notes", "id", "last_summary"),
    ("assignments", "id", "notes"),
    ("assignments", "id", "points_possible"),
    ("assignments", "id", "points_earned"),
    ("feedback", "id", "comment"),
    ("feedback", "id", "topic"),
    ("issue_reports", "id", "topic"),
    ("issue_reports", "id", "description"),
    ("quiz_attempts", "id", "questions_json"),
    ("quiz_attempts", "id", "answers_json"),
    ("quiz_responses", "id", "answer_text"),
    ("quiz_context", "id", "context_json"),
    ("flashcards", "id", "front"),
    ("flashcards", "id", "back"),
    ("study_guides", "id", "content"),
    # NULL until a guide is updated/regenerated or a check is answered; the
    # sample below skips NULLs.
    ("study_guides", "id", "previous_content"),
    ("study_guides", "id", "answers"),
    ("room_summaries", "room_id", "summary"),
    # ADR 0025 / #484. UNIFORM across the table — document and catalog rows
    # alike — which is exactly what makes it assertable here: "chunk_text is
    # always ciphertext" is one invariant, while "ciphertext unless
    # category='catalog'" is a rule this oracle could not express.
    ("course_chunks", "id", "chunk_text"),
    # Learning loop PKG-04 (owner decision A38, low-severity 3): every check
    # item column services/check_item_service._build_row encrypts. question_hash
    # is the plaintext lookup key and stays off this list.
    ("check_items", "id", "prompt"),
    ("check_items", "id", "reference_answer"),
    ("check_items", "id", "final_answer"),
    ("check_items", "id", "rubric_json"),
    ("check_items", "id", "common_wrong_json"),
    ("check_items", "id", "options_json"),
    ("check_items", "id", "correct_option"),
    ("check_items", "id", "canonical_answer"),
    # spec §13 A140: the varied drafter's surface context label names the
    # item's scenario (item content); its representation is a plaintext enum
    ("check_items", "id", "surface_context"),
    # Learning loop PKG-09: the session close (encrypted JSON) and the learner
    # brief (encrypted text; "" is still a ciphertext, so null = not built yet).
    ("sessions", "id", "close_json"),
    ("sessions", "id", "loop_brief"),
    # Learning loop PKG-10: the student's answer that a misconception was
    # recorded from (learning/misconceptions.record encrypts it at the write).
    ("misconceptions", "id", "evidence_text"),
    # Learning loop spec §13 A138 / A139: a prequestion guess (encrypted JSON;
    # NULL for "no idea") and a self-explanation reply.
    ("learning_prequestions", "id", "guess_json"),
    ("learning_self_explanations", "id", "reply_text"),
    # #116 queued uploads. `file_data` (raw file bytes, encrypt_bytes) is not
    # listed: it is binary, so the text decrypt-and-compare judge cannot read
    # it, and it is NULL once an upload finishes.
    ("document_uploads", "id", "result"),
    # #117 a pending tutor session's greeting (the messages.content format);
    # NULL on a tombstone.
    ("tutor_pending_sessions", "session_id", "assistant_reply"),
    # The Tutor's saved items and lesson artifacts (spec §13 A154).
    ("tutor_saved_items", "id", "title"),
    ("tutor_saved_items", "id", "content"),
    ("tutor_artifacts", "id", "title"),
    ("tutor_artifacts", "id", "topic"),
    ("tutor_artifacts", "id", "content"),
)


def run_ciphertext(args: argparse.Namespace) -> tuple[list[Finding], int]:
    """`ciphertext`: sample rows off `_CIPHERTEXT_MANIFEST`, decrypt-and-compare.

    Each value is opened under its OWN row's binding (finding M13), so a v2
    value moved in from another row is a finding. When this process writes v2
    (`ENCRYPTION_WRITE_V2`, which the stack shares), legacy v1 is one too."""
    from services import encryption

    conn = _db_conn()
    require_v2 = encryption.write_v2_enabled()
    findings: list[Finding] = []
    for table, pk_col, column in _CIPHERTEXT_MANIFEST:
        key_cols = encryption.column_spec(table, column).key
        cols = ", ".join(f'"{c}"' for c in dict.fromkeys([pk_col, *key_cols, column]))
        # Identifiers come only from the hardcoded manifest above and the
        # registry in services/encryption.py, never from user input — safe to
        # interpolate directly into SQL text.
        rows = conn.execute(
            f'SELECT {cols} FROM "{table}" '
            f'WHERE "{column}" IS NOT NULL LIMIT 50'
        ).fetchall()

        def _open(value, row, _t=table, _c=column):
            return encryption.decrypt(value, bind=encryption.bind(_t, _c, row))

        triples = [(r[pk_col], r[column], r) for r in rows]
        findings.extend(judges.ciphertext_findings(
            table, column, triples, _open, require_v2=require_v2))
    return findings, 0


# (check_name, SQL) — each a LEFT JOIN selecting up to 20 orphaned parent-row
# ids whose referenced row is missing. Verified against
# db/migrations/{0001_baseline_schema,0021_gradebook,0023_graph_integrity,
# 0025_study_integrity}.sql and db/seed_local_rich.py's _SUMMARY_ORDER.
_ORPHAN_CHECKS: tuple[tuple[str, str], ...] = (
    (
        "topic_checklists->enrollments",
        "SELECT tc.enrollment_id AS id FROM topic_checklists tc "
        "LEFT JOIN enrollments e ON e.id = tc.enrollment_id "
        "WHERE e.id IS NULL LIMIT 20",
    ),
    (
        "topic_checklist_progress->topic_checklists",
        "SELECT p.enrollment_id || ':' || p.topic_key AS id FROM topic_checklist_progress p "
        "LEFT JOIN topic_checklists tc ON tc.enrollment_id = p.enrollment_id "
        "WHERE tc.enrollment_id IS NULL LIMIT 20",
    ),
    (
        "graph_edges->graph_nodes",
        "SELECT ge.id AS id FROM graph_edges ge "
        "LEFT JOIN graph_nodes gs ON gs.id = ge.source_node_id "
        "LEFT JOIN graph_nodes gt ON gt.id = ge.target_node_id "
        "WHERE gs.id IS NULL OR gt.id IS NULL LIMIT 20",
    ),
    (
        "node_mastery_events->graph_nodes",
        "SELECT nme.id AS id FROM node_mastery_events nme "
        "LEFT JOIN graph_nodes n ON n.id = nme.node_id "
        "WHERE n.id IS NULL LIMIT 20",
    ),
    (
        "messages->sessions",
        "SELECT m.id AS id FROM messages m "
        "LEFT JOIN sessions s ON s.id = m.session_id "
        "WHERE s.id IS NULL LIMIT 20",
    ),
    (
        "enrollments->course_offerings",
        "SELECT e.id AS id FROM enrollments e "
        "LEFT JOIN course_offerings co ON co.id = e.offering_id "
        "WHERE co.id IS NULL LIMIT 20",
    ),
    (
        "documents->users",
        "SELECT d.id AS id FROM documents d "
        "LEFT JOIN users u ON u.id = d.user_id "
        "WHERE u.id IS NULL LIMIT 20",
    ),
    (
        "room_messages->rooms",
        "SELECT rm.id AS id FROM room_messages rm "
        "LEFT JOIN rooms r ON r.id = rm.room_id "
        "WHERE r.id IS NULL LIMIT 20",
    ),
)


def run_orphans(args: argparse.Namespace) -> tuple[list[Finding], int]:
    """`orphans`: dangling-FK sweeps over `_ORPHAN_CHECKS`."""
    conn = _db_conn()
    findings: list[Finding] = []
    for check_name, sql in _ORPHAN_CHECKS:
        rows = conn.execute(sql).fetchall()
        orphan_ids = [r["id"] for r in rows]
        findings.extend(judges.orphan_findings(check_name, orphan_ids))
    return findings, 0


def run_logscan(args: argparse.Namespace) -> tuple[list[Finding], int]:
    """`logscan`: scan `args.log` for 5xx responses and tracebacks.

    A missing log file is itself an `oracle-error` finding — most likely
    the local stack isn't up rather than a real logscan result.
    """
    from pathlib import Path

    log_path = Path(args.log)
    if not log_path.exists():
        return [
            Finding(
                oracle="oracle-error",
                summary=f"logscan: log file not found at {log_path} (is the stack up?)",
                evidence={"path": str(log_path)},
            )
        ], 0
    return scan_file(log_path)


def run_ragstore(args: argparse.Namespace) -> tuple[list[Finding], int]:
    """`ragstore`: the RAG vector store exists and is queryable (#481).

    The failure this exists to catch is SILENT. `course_chunks`, the
    `match_course_chunks` RPC and the `vector` extension lived only as
    dashboard DDL, in no migration — so a database replayed purely from
    `python -m db.migrate` had RAG dead end to end while every suite stayed
    green: `retrieve_chunks` swallows the RPC failure into `[]`,
    `_get_catalog_chunk` degrades to `""`, and indexing failures vanish into
    a fire-and-forget log line. The tutor just answers ungrounded.

    So this asserts the store's EXISTENCE, not its contents — an empty
    course_chunks is normal on a fresh stack; a missing one is the bug.
    """
    conn = _db_conn()
    findings: list[Finding] = []

    ext = conn.execute("SELECT 1 FROM pg_extension WHERE extname = 'vector'").fetchone()
    if not ext:
        findings.append(
            Finding(
                oracle="ragstore",
                summary="pgvector extension is not installed — RAG cannot store or query embeddings",
                evidence={"expected": "CREATE EXTENSION vector (migration 0039)"},
            )
        )

    tbl = conn.execute(
        "SELECT 1 FROM information_schema.tables "
        "WHERE table_schema = 'public' AND table_name = 'course_chunks'"
    ).fetchone()
    if not tbl:
        findings.append(
            Finding(
                oracle="ragstore",
                summary="course_chunks table is missing — retrieval degrades to [] with no error",
                evidence={"expected": "migration 0039 creates it"},
            )
        )

    fn = conn.execute(
        "SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace "
        "WHERE p.proname = 'match_course_chunks'"
    ).fetchone()
    if not fn:
        findings.append(
            Finding(
                oracle="ragstore",
                summary="match_course_chunks RPC is missing — every retrieval silently returns []",
                evidence={"expected": "migration 0039 creates it"},
            )
        )

    # Rows whose embedding never landed are retrievable by nothing: the RPC
    # orders by distance and skips NULLs, so they are dead weight that still
    # counts as "indexed" to the caller (#482).
    if tbl:
        dead = conn.execute(
            "SELECT count(*) AS n FROM course_chunks WHERE embedding IS NULL"
        ).fetchone()
        if dead and dead["n"]:
            findings.append(
                Finding(
                    oracle="ragstore",
                    summary=f"{dead['n']} course_chunks row(s) have a NULL embedding — indexed but unretrievable",
                    evidence={"null_embedding_rows": dead["n"]},
                )
            )

    return findings, 0


def run_quiz_v2(args: argparse.Namespace) -> tuple[list[Finding], int]:
    """`quiz_v2` (docs/design/quiz-v2.md §21.3): the new quiz's write
    invariants, table-wide.

    `args.user` is ignored for the same reason `run_learn_loop` ignores it:
    the invariants hold for everyone, and a journey may run as any seeded
    student. Missing tables are a clean PASS rather than an error — quiz v2
    ships behind a flag that is off, so a stack without its migrations is
    the expected state, not a broken one.
    """
    from e2e_oracles import quiz_v2

    conn = _db_conn()
    wanted = (
        "quiz_v2_sessions", "quiz_v2_items", "quiz_v2_item_responses",
        "quiz_v2_item_events", "mastery_xp_events",
    )
    present = {
        r["table_name"]
        for r in conn.execute(
            "SELECT table_name FROM information_schema.tables "
            "WHERE table_schema = 'public' AND table_name = ANY(%s)",
            (list(wanted),),
        ).fetchall()
    }
    if "quiz_v2_sessions" not in present:
        return [], 0

    def rows(table: str, columns: str) -> list[dict]:
        if table not in present:
            return []
        return [dict(r) for r in conn.execute(
            f"SELECT {columns} FROM {table}").fetchall()]

    findings = quiz_v2.quiz_v2_findings(
        sessions=rows("quiz_v2_sessions", "id, user_id, plan_json"),
        items=rows("quiz_v2_items",
                   "id, session_id, payload_json, key_json, hints_json, "
                   "generation_meta"),
        responses=rows("quiz_v2_item_responses",
                       "id, item_id, round, attempt, answer_json, feedback_json"),
        events=rows("quiz_v2_item_events", "id, meta"),
        xp_events=rows("mastery_xp_events",
                       "id, user_id, amount, total_after, created_at"),
    )
    return findings, 0


def run_learn_loop(args: argparse.Namespace) -> tuple[list[Finding], int]:
    """`learn_loop` (PKG-13): the learning loop's write invariants, table-wide.

    `args.user` is ignored on purpose: the loop journeys run as the seeded loop
    users, not the CLI's default user, and the invariants hold for everyone.
    A missing `learner_state` table (the PKG-03 migration not applied) is an
    `oracle-error`, never a clean pass.
    """
    from learning.bkt import decayed_p
    from e2e_oracles import learn_loop

    conn = _db_conn()
    present = conn.execute(
        "SELECT table_name FROM information_schema.tables "
        "WHERE table_schema = 'public' AND table_name = 'learner_state'"
    ).fetchall()
    if not present:
        return [
            Finding(
                oracle="oracle-error",
                summary="learner_state table missing — PKG-03 migration not applied?",
            )
        ], 0

    pairs = [
        (r["user_id"], r["node_id"])
        for r in conn.execute(
            "SELECT DISTINCT g.user_id AS user_id, e.node_id AS node_id "
            "FROM node_mastery_events e JOIN graph_nodes g ON g.id = e.node_id "
            "WHERE e.event_type = 'evidence'"
        ).fetchall()
    ]
    states = []
    for r in conn.execute(
        "SELECT user_id, node_id, p_known, opps, fsrs_s, last_evidence_at, updated_at FROM learner_state"
    ).fetchall():
        # The belief at the row's last write (learner_state.read_states at
        # updated_at): what apply_graph_update wrote into the mirror.
        anchor, written = r.get("last_evidence_at"), r.get("updated_at")
        days = (written - anchor).total_seconds() / 86400.0 if anchor and written else 0.0
        fsrs_s = None if r.get("fsrs_s") is None else float(r["fsrs_s"])
        states.append(
            {
                "user_id": r["user_id"],
                "node_id": r["node_id"],
                "p_known": decayed_p(float(r["p_known"]), days, fsrs_s),
                "opps": r.get("opps"),
            }
        )
    leaks = conn.execute(
        "SELECT count(*) AS n FROM events WHERE event_type = 'zpd.leak'"
    ).fetchone()
    step_rows = conn.execute(
        "SELECT user_id, payload FROM events WHERE event_type = 'zpd.step'"
    ).fetchall()
    steps = [r["payload"] for r in step_rows]
    node_ids = sorted({s["node_id"] for s in states})
    scores = (
        conn.execute(
            "SELECT id, mastery_score FROM graph_nodes WHERE id = ANY(%s)", (node_ids,)
        ).fetchall()
        if node_ids
        else []
    )
    findings = learn_loop.learn_loop_findings(
        pairs, states, int((leaks or {}).get("n") or 0), steps, scores
    )
    findings.extend(_learn_loop_activity(conn, step_rows, args, learn_loop))
    return findings, 0


def _readable(row) -> dict:
    """One assistant row's plaintext, or `undecryptable` (D7): decrypt fails
    SOFT (None on a bad key or a binding mismatch), and an unreadable row read
    as "" would pass the leak check unread."""
    from services.encryption import bind, decrypt_if_present

    stored = row.get("content")
    try:
        text = decrypt_if_present(stored, bind=bind("messages", "content", row))
    except Exception:  # noqa: BLE001 - any decrypt failure is an unreadable row
        text = None
    if stored not in (None, "") and text is None:
        return {"content": "", "undecryptable": True}
    return {"content": text}


def _learn_loop_activity(conn, step_rows, args, learn_loop) -> list[Finding]:
    """The rows behind `learn_loop_activity_findings` (e)–(h): every loop session
    (non-empty loop_state, not a review session) with its document, the
    (session_id, question_hash) pairs that have an evidence row / a check-phase
    zpd.step event (Z47: the session that wrote each — a row without one, a
    quiz answer's or a post-test's, vouches for no loop session) and the
    DECRYPTED assistant messages of those sessions; the loop users are the
    sessions' students (Z50). The sentinel is E2E_LOOP_FINAL_ANSWER, read from the handler module's
    source (db.e2e_handler_constants) — never a second literal."""
    from db.e2e_handler_constants import read_constants

    sessions = conn.execute(
        "SELECT /* learn_loop:sessions */ id, user_id, loop_state FROM sessions "
        "WHERE loop_state <> '{}'::jsonb AND mode IS DISTINCT FROM 'review'"
    ).fetchall()
    evidence = {
        (r["session_id"], r["question_hash"])
        for r in conn.execute(
            "SELECT /* learn_loop:evidence_hashes */ DISTINCT e.session_id AS session_id, "
            "e.question_hash AS question_hash FROM node_mastery_events e "
            "WHERE e.event_type = 'evidence' AND e.question_hash IS NOT NULL "
            "AND e.session_id IS NOT NULL"
        ).fetchall()
    }
    stepped = {
        (payload.get("session_id"), payload.get("question_hash"))
        for payload in (r.get("payload") for r in step_rows)
        if isinstance(payload, dict) and payload.get("phase") == "check" and payload.get("session_id")
    }
    messages = [
        {
            "session_id": r["session_id"],
            "at": None if r.get("at") is None else float(r["at"]),
            **_readable(r),
        }
        for r in conn.execute(
            "SELECT /* learn_loop:messages */ m.session_id AS session_id, "
            "extract(epoch FROM m.created_at) AS at, m.content AS content "
            "FROM messages m JOIN sessions s ON s.id = m.session_id "
            "WHERE m.role = 'assistant' AND s.loop_state <> '{}'::jsonb "
            "AND s.mode IS DISTINCT FROM 'review'"
        ).fetchall()
    ]
    (sentinel, pq_sentinel) = read_constants("E2E_LOOP_FINAL_ANSWER", "E2E_LOOP_PREQUESTION_ANSWER")
    return learn_loop.learn_loop_activity_findings(
        [dict(s) for s in sessions],
        evidence,
        stepped,
        messages,
        sentinel,
        bool(getattr(args, "expect_loop_activity", False)),
        prequestion_sentinel=pq_sentinel,
    )

def flag_findings(flags: list[dict], targets: list[dict]) -> list[Finding]:
    """#620: every stored variant must be one of its registry flag's variants."""
    from services.feature_flags import REGISTRY

    out: list[Finding] = []
    for f in flags:
        fd = REGISTRY.get(f["key"])
        for field in ("default_variant", "rollout_variant"):
            v = f.get(field)
            if fd and v is not None and v not in fd.variants:
                out.append(Finding("flags", f"{f['key']}.{field}={v!r} is not a registered variant",
                                   {"key": f["key"], "field": field, "value": v}))
    for t in targets:
        fd = REGISTRY.get(t["flag_key"])
        if fd and t["variant"] not in fd.variants:
            out.append(Finding("flags", f"{t['flag_key']} rule {t['target_type']}:{t['target_id']} "
                                        f"has unregistered variant {t['variant']!r}",
                               {"key": t["flag_key"], "target": f"{t['target_type']}:{t['target_id']}",
                                "value": t["variant"]}))
    return out


def run_flags(args: argparse.Namespace) -> tuple[list[Finding], int]:
    """`flags`: no stored flag variant falls outside the registry (#620)."""
    conn = _db_conn()
    flags = conn.execute("select key, default_variant, rollout_variant from feature_flags").fetchall()
    targets = conn.execute(
        "select flag_key, target_type, target_id, variant from feature_flag_targets").fetchall()
    return flag_findings([dict(r) for r in flags], [dict(r) for r in targets]), 0
