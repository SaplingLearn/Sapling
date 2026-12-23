"""Export one account's data as a plaintext bundle, and import it elsewhere.

The cross-environment copy (admin account tools, spec
docs/superpowers/specs/2026-11-08-admin-account-tools-design.md) moves an
account's academic/study data between staging and prod. The two projects
differ in exactly the ways that make a row-for-row copy wrong:

- **Different ENCRYPTION_KEYs.** Every 🔒 column is decrypted STRICTLY on the
  source and re-encrypted on the target. "Strict" is the point: the read
  helpers in `services/encryption.py` fail SOFT (a wrong-key ciphertext comes
  back unchanged), and a soft failure here would ship ciphertext labelled as
  plaintext, which the target would then encrypt a second time — unreadable
  forever under either key. `_decrypt_text`/`_decrypt_json` raise instead.
- **Different catalog UUIDs.** Rows keep their source `offering_id` /
  `course_id`, and the bundle carries a `catalog` section mapping each of those
  ids to its natural key: offerings by `(course_code, term_id, section)`,
  courses by `course_code` (+ the school slug as a tie-break). Import resolves
  them on the target by the EXACT triple (creating that offering when it is
  missing, never a course or a term). Achievements move by `slug` — and so do
  the `achievement_unlocked` XP rows that name them. Term ids are stable
  strings (`fall-2026`).
- **No chunks.** `course_chunks` never moves: documents import as
  `index_status='pending'` so the target re-indexes them under its own key and
  its own visibility rules (`shareability` travels, so the decision does too).
- **No check items.** The learning loop's course assets (`check_items` and
  their review/audit/draft records) are the course's, generated per
  environment, and never move. The student's own loop rows do (learner state,
  misconceptions and their attempts, evidence voids, post-tests, the help
  ledger, teach-prompt records); a `check_item_id` they carry is the
  source's id, as on `node_mastery_events`, and items are matched by
  `(course_id, question_hash)` wherever the loop needs one. Their abstract
  `course_id` is remapped like `graph_nodes.course_id`.
- **Ciphertext inside JSON.** `sessions.loop_state` holds two encrypted values
  inside its JSON (a goal's `text_encrypted`, a pending `grade_checkpoint`);
  they are decrypted and re-encrypted like a 🔒 column (`NESTED_ENCRYPTED`),
  and the sweep below looks inside every JSON value, not only at the top.

Rows are exported with `select=*` rather than a column allowlist, so a new
plaintext column travels without a code change. The risk of that is a NEW 🔒
column nobody added to `ENCRYPTED` — it would ship as ciphertext. Every
exported string is therefore swept: one that decrypts under this environment's
key but sits in an unlisted column fails the export (`_assert_no_unlisted_ciphertext`).
The mirror risk on import — a column the source has and the target's schema
does not (staging is usually migrations ahead of prod) — is caught by a
per-table probe BEFORE the wipe, so a schema mismatch never leaves the target
account emptied. The one exception is `RETIRED_COLUMNS`: dead columns that
a migration drops. They never move in either direction, so a bundle from an
environment that still has one imports cleanly into one that has dropped it.

Import is not atomic (PostgREST has no transactions): everything that can be
checked or computed is done before `wipe_account_data`, and a failure after it
converges on re-run, because every import starts with that wipe. Row ids are
preserved — the target's copies of them were just wiped.

Never copied: OAuth tokens, Sapling MCP grants (`mcp_connections`, `mcp_auth_codes`;
the copied rows keep their provenance but not `mcp_connection_id`), uploaded
originals (`documents.blob_sha256` is dropped: the object lives in the source
environment's bucket; `document_blobs` / `document_blob_blocks` are per-school
and global, never per-user), roles, social (rooms/friendships), telemetry
(events/llm_usage), feedback/issue reports, gradescope links (credentials do not
move), cosmetics (`equipped_*`/`featured_*` ids), `avatar_url` (storage buckets
differ), `course_chunks`, `check_items`, in-flight staging
(`tutor_pending_sessions`: wiped, never bundled),
`legal_acceptances` (kept by the wipe and never bundled: a consent record
belongs to the account in the environment where it was given, never to another
environment's account), the loop's per-environment bookkeeping
(`learning_evidence_operations`, wiped, never bundled: idempotency receipts of
evidence commits whose fingerprints bind the source's course id, so they could
never replay on the target — the evidence itself travels in
`node_mastery_events` and `learner_state`), `check_item_reports` (wiped,
never bundled: a report is feedback on a course item of THIS environment —
items are matched by `(course_id, question_hash)` and never move — and a
quarantine it helped reach is recorded on the item, not in the report),
`ai_tutor_daily_calls` (wiped, never bundled: a per-day count the daily cap
of THIS environment reads), the checklist budget ledger (kept by the wipe,
never bundled: spend records), and every privacy/consent/notification choice in
`user_settings` (see `_SETTINGS_COPIED`): consent is the person's, given on
each environment, and is never carried from one to the other — the Terms and
Privacy Policy accepted on one environment included. The imported
documents therefore index under the TARGET's stored `share_class_context`.
`users.total_xp`/`level` are not copied either: they are recomputed from the
imported XP ledger, which is what `xp_service` treats them as (a cache of it).
"""

from __future__ import annotations

import json
import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Iterable, Iterator

import httpx

import config
from db.connection import page_all, pg_quote_value, table
from services import encryption
from services.account_bundle_values import (  # the value walkers, pure
    _looks_like_ciphertext,
    _map_nested,
    _strings,
)
from services.custom_courses import ensure_owned_course, set_owned_details, valid_credits
from services.analytics_consent import clear_analytics_consent_cache
from services.growth import level_for_xp
from services.xp_service import idempotency_key as xp_idempotency_key

logger = logging.getLogger(__name__)

#: 2: the learning loop's tables. A version-1 bundle carries none of them, and
#: importing it would wipe the target's loop rows without replacing them.
#: 3: owned courses (a student's typed courses, `catalog.courses[*].owned`). An
#: older target would resolve one against its catalog by code, filing a
#: private course's documents under a catalog course of the same code.
BUNDLE_VERSION = 3


class BundleError(ValueError):
    """The bundle cannot be produced or applied as asked (routes → 400).

    Messages name tables, columns, row ids and catalog codes — never a value
    from an encrypted column."""


class AccountNotFound(LookupError):
    """No live `users` row for this id in THIS environment (routes → 404)."""

    def __init__(self, user_id: str):
        super().__init__(f"account {user_id} does not exist in {config.APP_ENV}")
        self.user_id = user_id


# ── Encrypted-column map ─────────────────────────────────────────────────────
#
# Derived from `encryption.ENCRYPTED_COLUMNS` (the one 🔒 inventory) for every
# table this bundle moves, so a column added there travels without a second
# list to keep in step. TEXT columns are written with `encrypt_if_present`
# (assignments' points are numbers kept as their string form); JSON columns
# with `encrypt_json`. Every value is opened with its SOURCE row's binding and
# re-sealed with its TARGET row's binding (row ids are preserved; user ids are
# remapped first), so the AAD always names the cell the value lands in.

TEXT = "text"
JSON = "json"

#: The bundled tables that hold 🔒 columns (each must be in ENCRYPTED_COLUMNS).
_ENCRYPTED_TABLES = (
    "user_profiles", "assignments", "topic_checklists", "documents", "notes", "flashcards",
    "sessions", "messages", "study_guides", "quiz_attempts", "quiz_responses", "quiz_context",
    "document_notes",
    "misconceptions", "learning_prequestions", "learning_self_explanations",
    "tutor_artifacts", "plans",
    # Quiz v2 (docs/design/quiz-v2.md §3).
    "quiz_v2_sessions", "quiz_v2_items", "quiz_v2_item_responses", "quiz_v2_blueprints",
)

ENCRYPTED: dict[str, dict[str, str]] = {
    name: {
        spec.column: (JSON if spec.kind == encryption.JSON else TEXT)
        for spec in encryption.ENCRYPTED_COLUMNS if spec.table == name
    }
    for name in _ENCRYPTED_TABLES
}

#: Encrypted values INSIDE a JSON column: table -> column -> object key -> the
#: path its binding names (`encryption.NESTED_CIPHERTEXTS`). Each is a TEXT
#: ciphertext wherever the key sits in the document. `sessions.loop_state`: a
#: goal's prose (learning/goals.py), a pending grade checkpoint
#: (learning/grade_checkpoint.py, its JSON sealed whole), and a free/teachback
#: reason-before-submit (learning/check_reason.py; never evidence), all bound
#: to the session; session ids are preserved, so source and target bind alike.
NESTED_ENCRYPTED: dict[str, dict[str, dict[str, str]]] = {
    "sessions": {"loop_state": {
        "text_encrypted": "goal.text_encrypted",
        "grade_checkpoint": "grade_checkpoint",
        "reasoning_encrypted": "reasoning_encrypted",
    }},
}

def _binding(table_name: str, column: str, row: dict, where: str) -> encryption.Binding:
    try:
        return encryption.bind(table_name, column, row)
    except (encryption.UnknownColumn, encryption.MissingRowKey) as exc:
        raise BundleError(f"{where}: {exc}") from exc


def _strict_decrypt(value: str, where: str, binding: encryption.Binding) -> str:
    """Decrypt under THIS environment's key in THIS cell, or raise. Never
    returns its input."""
    try:
        return encryption.decrypt(value, bind=binding)
    except Exception as exc:  # InvalidTag, bad padding, bad utf-8, a moved v2 value
        raise BundleError(
            f"{where}: ciphertext does not decrypt under this environment's "
            "ENCRYPTION_KEY; refusing to export it"
        ) from exc


def _refuse_legacy(where: str, binding: encryption.Binding) -> None:
    """Legacy plaintext is exported only while the app itself still reads it."""
    if not encryption.legacy_reads_allowed(binding.table):
        raise BundleError(f"{where}: legacy plaintext refused (legacy reads are off)")


def _decrypt_text(value: Any, where: str, binding: encryption.Binding) -> Any:
    """Strict read of a TEXT 🔒 column.

    A value that has the SHAPE of ciphertext must decrypt, or the export
    fails. A value that cannot be ciphertext (not base64, or too short) is a
    legacy plaintext row the encryption backfill never reached: it travels as
    the plaintext it is, and the target encrypts it. The one consequence of the
    shape test is fail-closed: a legacy plaintext that happens to be valid
    base64 of 28+ bytes is refused rather than guessed at.
    """
    if value is None:
        return value
    if not isinstance(value, str) or not _looks_like_ciphertext(value):
        _refuse_legacy(where, binding)
        if isinstance(value, str):
            logger.warning("account bundle: legacy plaintext in %s", where)
        return value
    return _strict_decrypt(value, where, binding)


def _decrypt_json(value: Any, where: str, binding: encryption.Binding) -> Any:
    """Strict read of a JSON 🔒 column (`encrypt_json` on write).

    A dict/list is a legacy plaintext JSONB row (the same case
    `decrypt_json_column` lets through). A string is ciphertext — decrypted
    strictly — or legacy JSON text, which must parse.
    """
    if value is None:
        return value
    if not isinstance(value, str):
        _refuse_legacy(where, binding)
        return value
    if _looks_like_ciphertext(value):
        text = _strict_decrypt(value, where, binding)
    else:
        _refuse_legacy(where, binding)
        logger.warning("account bundle: legacy plaintext JSON in %s", where)
        text = value
    try:
        return json.loads(text)
    except ValueError as exc:
        raise BundleError(f"{where}: encrypted JSON column does not hold JSON") from exc


def _encrypt(kind: str, value: Any, binding: encryption.Binding) -> Any:
    if value is None:
        return None
    if kind == JSON:
        return encryption.encrypt_json(value, bind=binding)
    return encryption.encrypt_if_present(value, bind=binding)


def _assert_no_unlisted_ciphertext(table_name: str, row: dict, listed: Iterable[str]) -> None:
    """Refuse our ciphertext anywhere ENCRYPTED and NESTED_ENCRYPTED do not
    name — a top-level column, or a value inside a JSON column.

    AES-GCM authenticates, so a successful decrypt is proof the value is our
    ciphertext — this has no false positives. It is what keeps `select=*` safe
    when a new 🔒 column (or a new encrypted field inside a JSON document)
    lands without an entry. A v2 value (`enc2:` envelope) is ciphertext by its
    prefix alone: opening it would need the binding of a cell nobody listed,
    so it is not attempted.
    """
    skip = set(listed)
    nested = NESTED_ENCRYPTED.get(table_name, {})
    for column, value in row.items():
        if column in skip:
            continue
        for path, text in _strings(value, column, nested.get(column, {})):
            if not _looks_like_ciphertext(text):
                continue
            if not encryption.is_v2(text):
                try:
                    # The legacy v1 shape: unbound, so the v1 path (no AAD).
                    encryption.decrypt(text)
                except Exception:
                    continue
            raise BundleError(
                f"{table_name}.{path} holds ciphertext but is not in account_bundle.ENCRYPTED "
                "or NESTED_ENCRYPTED; add it there before copying accounts"
            )


def _nested_binding(table_name: str, column: str, path: str, row: dict,
                    where: str) -> encryption.Binding:
    try:
        return encryption.nested_bind(table_name, column, path, row.get("id"))
    except (encryption.UnknownColumn, encryption.MissingRowKey) as exc:
        raise BundleError(f"{where}: {exc}") from exc


# ── What moves ───────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class _Spec:
    """One user-scoped table: how to find the account's rows in it.

    `key` is the column filtered on; with `parent` set, its values are the
    ids already exported for that parent table (e.g. messages by session_id).
    Specs are listed in INSERT order (parents first).
    """

    name: str
    key: str = "user_id"
    parent: str | None = None
    order: str = "id"


SPECS: tuple[_Spec, ...] = (
    _Spec("graph_nodes"),
    _Spec("graph_edges"),
    _Spec("node_mastery_events", key="node_id", parent="graph_nodes"),
    # The learning loop's per-node rows: after the nodes and the evidence
    # journal they reference (learning_evidence_voids.event_id is a FK to
    # node_mastery_events).
    _Spec("learner_state", order="node_id"),
    _Spec("misconceptions"),
    _Spec("misconception_attempts", key="misconception_id", parent="misconceptions"),
    _Spec("learning_evidence_voids", key="event_id", parent="node_mastery_events",
          order="event_id"),
    # Before documents: documents.folder_id references document_folders.
    # No 🔒 column (`name` is a plaintext label, like flashcard_sets.name);
    # `course_id` is remapped (_COURSE_TABLES).
    _Spec("document_folders"),
    # Before enrollments: enrollments.syllabus_doc_id references documents.
    _Spec("documents"),
    # The editable notes page for a document; keyed BY the document, so it
    # follows it. Row ids are preserved, so document_id travels unchanged.
    _Spec("document_notes", order="document_id"),
    _Spec("enrollments"),
    _Spec("gradebook_categories", key="enrollment_id", parent="enrollments"),
    _Spec("assignments", key="enrollment_id", parent="enrollments"),
    _Spec("topic_checklists", key="enrollment_id", parent="enrollments", order="enrollment_id"),
    _Spec("topic_checklist_progress", key="enrollment_id", parent="enrollments",
          order="enrollment_id,topic_key"),
    _Spec("notes"),
    _Spec("note_concepts", key="note_id", parent="notes", order="note_id,concept_node_id"),
    _Spec("flashcards"),
    # No 🔒 column (name/concepts are plaintext labels). `course_id` is remapped
    # (_COURSE_TABLES); `exam_id` names an assignment and travels unchanged,
    # like study_guides.exam_id, because row ids are preserved.
    _Spec("flashcard_sets"),
    # The Tutor's course setup: concepts the student removed from a course.
    # No 🔒 column (concept_key is a plaintext normalized name, like
    # graph_nodes.concept_name); `course_id` is remapped (_COURSE_TABLES).
    _Spec("course_concept_exclusions"),
    # The Tutor's plans: before the sessions, whose `plan_id` names them; 🔒
    # note re-sealed per row; `course_id` remapped. The concept ids (graph
    # node ids) and readiness keys travel unchanged, because row ids are
    # preserved.
    _Spec("plans"),
    _Spec("sessions"),
    _Spec("messages", key="session_id", parent="sessions"),
    # A plan's sessions: after the tutor sessions their `session_id` names
    # (row ids are preserved, so a started plan session keeps its session).
    _Spec("plan_sessions", key="plan_id", parent="plans", order="plan_id,idx"),
    # The Tutor's lesson artifacts (§13 A154): after the sessions their
    # session_id names (row ids are preserved); 🔒 title/topic/content
    # re-sealed per row; `course_id` remapped.
    _Spec("tutor_artifacts"),
    # `exam_id` (an assignment), `material_ids` (documents) and the
    # `document:<id>` source ids inside the content travel unchanged, because
    # row ids are preserved.
    _Spec("study_guides"),
    _Spec("quiz_attempts"),
    _Spec("quiz_responses", key="attempt_id", parent="quiz_attempts"),
    _Spec("quiz_context"),
    # Quiz v2 (docs/design/quiz-v2.md §3): a student's quizzes are study data
    # and travel with the account. Parents first — a session's items, their
    # responses and their events hang off it, and a blueprint off its source
    # set. Row ids are preserved, so quiz_v2_items.blueprint_id and the
    # document ids inside a source set travel unchanged.
    _Spec("quiz_v2_source_sets"),
    _Spec("quiz_v2_blueprints", key="set_id", parent="quiz_v2_source_sets"),
    _Spec("quiz_v2_sessions"),
    _Spec("quiz_v2_items", key="session_id", parent="quiz_v2_sessions"),
    _Spec("quiz_v2_item_responses", key="item_id", parent="quiz_v2_items"),
    _Spec("quiz_v2_item_events", key="session_id", parent="quiz_v2_sessions"),
    _Spec("xp_events"),
    _Spec("user_achievements", order="achievement_id"),
    # The rest of the learning loop: post-tests, the help ledger, quiz
    # evidence claims, item reports and the teach-prompt records.
    _Spec("posttest_poses", order="node_id,window_days"),
    _Spec("posttest_skips", order="node_id,window_days"),
    _Spec("quiz_evidence_claims", order="question_hash"),
    _Spec("learning_reveals"),
    _Spec("learning_prequestions"),
    _Spec("learning_self_explanations"),
)

#: Dead columns the copy never moves: nothing reads them, and a migration
#: drops each one where no row holds a value (20261203 "drop dead schema").
#: Export is `select=*` and import inserts the row as it came, and the two
#: environments can be on different schema versions, so without this a bundle
#: from the side that still has the column names it on the side that does not
#: and the copy is refused. Export leaves these keys out; import drops them
#: from a bundle an older peer produced. Add a column here in the release
#: BEFORE the migration that drops it. Never an encrypted column.
RETIRED_COLUMNS: dict[str, frozenset[str]] = {
    "documents": frozenset({"flashcards"}),
    "sessions": frozenset({"name"}),
}


def _without_retired(table_name: str, row: dict) -> dict:
    retired = RETIRED_COLUMNS.get(table_name)
    if not retired:
        return dict(row)
    return {k: v for k, v in row.items() if k not in retired}


# Tables whose rows carry an `offering_id` to remap.
_OFFERING_TABLES = ("documents", "enrollments", "notes", "flashcards", "sessions", "study_guides")

# Tables whose rows carry an abstract `course_id` to remap (by course_code).
_COURSE_TABLES = (
    "quiz_v2_sessions", "quiz_v2_source_sets",
    "graph_nodes", "flashcard_sets", "document_folders", "learning_evidence_voids", "misconception_attempts",
    "posttest_poses", "posttest_skips", "learning_prequestions",
    "learning_self_explanations", "document_folders",
    "course_concept_exclusions", "tutor_artifacts", "plans",
)

# Foreign keys between bundled tables that are not covered by a parent spec
# (child, column, parent, parent column). Import checks them BEFORE the wipe: a
# row naming a parent the bundle does not carry would fail its insert after it.
_BUNDLE_FKS = (
    ("learner_state", "node_id", "graph_nodes", "id"),
    ("misconceptions", "node_id", "graph_nodes", "id"),
    ("learning_evidence_voids", "event_id", "node_mastery_events", "id"),
)

# The same check for NULLABLE foreign keys: a null names no parent.
_BUNDLE_NULLABLE_FKS = (
    ("sessions", "plan_id", "plans", "id"),
    ("plan_sessions", "session_id", "sessions", "id"),
)

# Columns the database generates and refuses on insert (GENERATED ALWAYS AS
# IDENTITY): dropped on import, the target numbers the rows itself.
_GENERATED_ON_INSERT = {"misconception_attempts": ("id",)}

USER_COUNTERS = (
    "total_xp", "level", "streak_count", "longest_streak", "onboarding_completed",
    # Not in the spec's list, but the streak is meaningless without it: the
    # next activity compares against the last active day to extend or reset.
    "last_active_date", "daily_goal_xp",
)

# Recomputed on import from the imported xp_events ledger, never copied.
_DERIVED_COUNTERS = ("total_xp", "level")

# Never copied off the profile row.
_PROFILE_DROP = {"user_id", "avatar_url", "created_at", "updated_at"}

# The ONLY user_settings columns that move: display preferences. An allowlist,
# not a drop list, so a consent column added later stays put by default.
# Everything else stays the TARGET's own:
#   - consent/privacy: share_class_context (class-pool RAG sharing, #629),
#     analytics_opt_out (PostHog, #677), profile_visibility,
#     activity_status_visible;
#   - notification preferences: notification_email, notification_push,
#     notification_in_app;
#   - cosmetics: equipped_*_id, featured_role_id, featured_achievement_ids
#     (catalog UUIDs differ per environment);
#   - bookkeeping: user_id, created_at, updated_at.
_SETTINGS_COPIED = ("theme", "font_size", "accent_color")

# xp_events rows that pay out an achievement name it by catalog UUID (in
# source_id AND inside idempotency_key), so they are remapped by slug.
_ACH_XP_RULE = "achievement_unlocked"
_ACH_XP_SOURCE = "achievement"

# Documents re-index on the target; none of the source's indexing state applies.
_DOCUMENT_INDEX_RESET = {
    "index_attempts": 0, "index_leased_at": None, "index_chunk_count": None, "index_error": None,
}

# A generation run holding a guide on the source holds nothing here.
_GUIDE_CLAIM_RESET = {"generating_at": None}

# Sapling MCP provenance (20261212223706_mcp_connect.sql): which connection
# made a row. Connections never travel (they are credentials of the source
# environment, like oauth_tokens), so the copy keeps that the row came from
# Claude (`source` / `origin`, `review_state`) and drops which grant made it;
# the target's foreign key to mcp_connections would refuse it otherwise.
_MCP_CONNECTION_TABLES = ("notes", "documents", "assignments")


def _drop_mcp_connection(name: str, out: dict) -> None:
    if name in _MCP_CONNECTION_TABLES and out.get("mcp_connection_id") is not None:
        out["mcp_connection_id"] = None

_IN_CHUNK = 50  # ids per `in.(…)` filter — keeps the query string bounded
_INSERT_CHUNK = 200
_DANGLING_SHOWN = 5  # dangling FK values quoted in a BundleError message


def _chunks(items: list, size: int) -> Iterator[list]:
    for i in range(0, len(items), size):
        yield items[i:i + size]


def _in(ids: Iterable[str]) -> str:
    return f"in.({','.join(ids)})"


def _select_in(name: str, column: str, ids: Iterable[str], columns: str = "*") -> list[dict]:
    """Every row of `name` whose `column` is in `ids` (chunked; small tables)."""
    unique = sorted({i for i in ids if i})
    rows: list[dict] = []
    for chunk in _chunks(unique, _IN_CHUNK):
        rows.extend(table(name).select(columns, filters={column: _in(chunk)}) or [])
    return rows


def _user_row(user_id: str) -> dict:
    rows = table("users").select(
        ",".join(("id", *USER_COUNTERS)),
        filters={"id": f"eq.{user_id}", "deleted_at": "is.null"},
        limit=1,
    ) or []
    if not rows:
        raise AccountNotFound(user_id)
    return rows[0]


def account_exists(user_id: str) -> bool:
    """Whether a live (not soft-deleted) account with this id exists here."""
    try:
        _user_row(user_id)
    except AccountNotFound:
        return False
    return True


# ── Export ───────────────────────────────────────────────────────────────────


def _export_rows(spec: _Spec, user_id: str, exported: dict[str, list[dict]]) -> list[dict]:
    if spec.parent is None:
        handle = table(spec.name)
        return list(page_all(handle, filters={spec.key: f"eq.{user_id}"}, order=spec.order))
    parent_ids = sorted({r["id"] for r in exported.get(spec.parent, []) if r.get("id")})
    rows: list[dict] = []
    for chunk in _chunks(parent_ids, _IN_CHUNK):
        handle = table(spec.name)
        rows.extend(page_all(handle, filters={spec.key: _in(chunk)}, order=spec.order))
    return rows


def _is_achievement_xp(row: Any) -> bool:
    return (isinstance(row, dict) and row.get("rule_key") == _ACH_XP_RULE
            and row.get("source_type") == _ACH_XP_SOURCE)


def _plain(table_name: str, row: dict) -> dict:
    """`row` with every 🔒 column, and every encrypted value inside a JSON
    column, strictly decrypted (and swept for strays)."""
    cols = ENCRYPTED.get(table_name, {})
    _assert_no_unlisted_ciphertext(table_name, row, cols)
    out = _without_retired(table_name, row)
    rid = row.get("id") or row.get("enrollment_id") or row.get("user_id") or "?"
    for column, kind in cols.items():
        if column in out:
            where = f"{table_name}.{column} (row {rid})"
            binding = _binding(table_name, column, row, where)
            out[column] = (_decrypt_json if kind == JSON else _decrypt_text)(
                out[column], where, binding)
    for column, paths in NESTED_ENCRYPTED.get(table_name, {}).items():
        if out.get(column) is not None:
            def _open(key, v, column=column, paths=paths):
                where = f"{table_name}.{column}…{key} (row {rid})"
                return _decrypt_text(
                    v, where, _nested_binding(table_name, column, paths[key], row, where))
            out[column] = _map_nested(out[column], paths, _open)
    return out


def _export_catalog(exported: dict[str, list[dict]]) -> dict:
    offering_ids = {
        r.get("offering_id") for t in _OFFERING_TABLES for r in exported.get(t, [])
    } - {None}
    offerings = _select_in(
        "course_offerings", "id", offering_ids,
        "id,course_id,term_id,section,instructor_name,meeting_times,location",
    )
    missing = offering_ids - {o["id"] for o in offerings}
    if missing:
        raise BundleError(f"offerings referenced but not found: {sorted(missing)}")

    course_ids = {o["course_id"] for o in offerings} | (
        {r.get("course_id") for t in _COURSE_TABLES for r in exported.get(t, [])} - {None}
    )
    courses = _select_in(
        "courses", "id", course_ids,
        "id,course_code,course_name,school_id,owner_user_id,credits,description",
    )
    missing = course_ids - {c["id"] for c in courses}
    if missing:
        raise BundleError(f"courses referenced but not found: {sorted(missing)}")
    schools = {
        s["id"]: s.get("slug")
        for s in _select_in("schools", "id", {c.get("school_id") for c in courses}, "id,slug")
    }

    return {
        "courses": {
            c["id"]: {
                "course_code": c["course_code"],
                "course_name": c.get("course_name"),
                "school_slug": schools.get(c.get("school_id")),
                # A course the student typed: recreated on the target as
                # theirs, never resolved against its catalog.
                "owned": bool(c.get("owner_user_id")),
                # what the student typed for their own course (the GPA weight)
                **({"credits": c.get("credits"), "description": c.get("description")}
                   if c.get("owner_user_id") else {}),
            }
            for c in courses
        },
        "offerings": {
            o["id"]: {
                "course": o["course_id"],
                "term_id": o["term_id"],
                "section": o.get("section") or "",
                "instructor_name": o.get("instructor_name"),
                "meeting_times": o.get("meeting_times"),
                "location": o.get("location"),
            }
            for o in offerings
        },
    }


def export_account(user_id: str) -> dict:
    """The account's data as one plaintext, JSON-serialisable bundle.

    Raises `AccountNotFound` when the account does not exist here, and
    `BundleError` when a value cannot be exported honestly (a ciphertext that
    does not decrypt under this environment's key, an unlisted 🔒 column, a
    dangling catalog reference).
    """
    counters = _user_row(user_id)

    exported: dict[str, list[dict]] = {}
    for spec in SPECS:
        exported[spec.name] = _export_rows(spec, user_id, exported)

    catalog = _export_catalog(exported)

    # Achievements travel by slug: the catalog's UUIDs differ per project.
    # The XP rows that paid them out name them too, so their ids join the map.
    ach_ids = ({r["achievement_id"] for r in exported["user_achievements"]} | {
        r.get("source_id") for r in exported["xp_events"] if _is_achievement_xp(r)
    }) - {None}
    slugs = {a["id"]: a["slug"] for a in _select_in("achievements", "id", ach_ids, "id,slug")}
    catalog["achievements"] = dict(sorted(slugs.items()))
    achievements = []
    for r in exported["user_achievements"]:
        slug = slugs.get(r["achievement_id"])
        if slug:
            achievements.append({
                "achievement_slug": slug,
                "earned_at": r.get("earned_at"),
                "is_featured": r.get("is_featured"),
            })
    exported["user_achievements"] = achievements

    tables = {name: [_plain(name, row) for row in rows] for name, rows in exported.items()}

    profile_rows = table("user_profiles").select(
        "*", filters={"user_id": f"eq.{user_id}"}, limit=1,
    ) or []
    profile = (
        {k: v for k, v in _plain("user_profiles", profile_rows[0]).items() if k not in _PROFILE_DROP}
        if profile_rows else None
    )
    settings_rows = table("user_settings").select(
        "*", filters={"user_id": f"eq.{user_id}"}, limit=1,
    ) or []
    settings = (
        {k: v for k, v in _plain("user_settings", settings_rows[0]).items() if k in _SETTINGS_COPIED}
        if settings_rows else None
    )

    return {
        "version": BUNDLE_VERSION,
        "source_env": config.APP_ENV,
        "user_id": user_id,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "user": {k: counters.get(k) for k in USER_COUNTERS},
        "profile": profile,
        "settings": settings,
        "catalog": catalog,
        "tables": tables,
    }


# ── Import ───────────────────────────────────────────────────────────────────


def _validate(user_id: str, bundle: Any) -> None:
    if not isinstance(bundle, dict):
        raise BundleError("bundle is not a JSON object")
    if bundle.get("version") != BUNDLE_VERSION:
        raise BundleError(
            f"bundle version {bundle.get('version')!r:.20} is not {BUNDLE_VERSION}; "
            "deploy the same backend on both environments"
        )
    if bundle.get("user_id") != user_id:
        raise BundleError("bundle belongs to a different account")
    tables = bundle.get("tables")
    if not isinstance(tables, dict) or not all(isinstance(v, list) for v in tables.values()):
        raise BundleError("bundle has no tables object")
    unknown = set(tables) - {s.name for s in SPECS}
    if unknown:
        raise BundleError(f"bundle carries tables this backend does not import: {sorted(unknown)}")
    catalog = bundle.get("catalog")
    if not isinstance(catalog, dict) or not isinstance(catalog.get("courses"), dict) \
            or not isinstance(catalog.get("offerings"), dict):
        raise BundleError("bundle has no catalog object")
    achievements = catalog.get("achievements")
    if achievements is not None and (
        not isinstance(achievements, dict)
        or not all(isinstance(v, str) for v in achievements.values())
    ):
        raise BundleError("bundle catalog achievements is not an id → slug object")
    for key in ("user", "profile", "settings"):
        if bundle.get(key) is not None and not isinstance(bundle[key], dict):
            raise BundleError(f"bundle {key} is not an object")


def _resolve_owned_courses(refs: dict[str, dict], user_id: str) -> dict[str, str]:
    """source owned course id → the target student's owned course with the
    same code + name (any case), created when they hold none
    (`custom_courses.ensure_owned_course`, which survives a racing create).
    Created before the wipe, which keeps them (`import_account`)."""
    out: dict[str, str] = {}
    for src_id, ref in sorted(refs.items()):
        if not str(ref.get("course_name") or "").strip():
            raise BundleError(f"owned course {src_id} has no name")
        out[src_id] = ensure_owned_course(
            user_id, ref.get("course_code") or "", ref["course_name"],
        )
    return out


def _owned_course_details(catalog: dict, course_map: dict[str, str]) -> list[tuple[str, int | None, str | None]]:
    """(target course, credits, description) for each owned course whose
    bundle entry carries its details — an explicit null included, which
    clears the target's — validated now (a bad bundle fails before anything
    is changed) and written only once the copy is past its preflight
    (`_apply_owned_details`)."""
    out: list[tuple[str, int | None, str | None]] = []
    for src_id, ref in sorted(catalog["courses"].items()):
        if not (isinstance(ref, dict) and ref.get("owned")) or src_id not in course_map:
            continue
        if "credits" not in ref and "description" not in ref:
            continue  # an older bundle: leave the target's details alone
        try:
            credits = valid_credits(ref.get("credits"))
        except ValueError as exc:
            raise BundleError(f"owned course {src_id} has invalid credits") from exc
        out.append((course_map[src_id], credits, ref.get("description")))
    return out


def _apply_owned_details(user_id: str, details: list[tuple[str, int | None, str | None]]) -> None:
    for course_id, credits, description in details:
        set_owned_details(user_id, course_id, credits=credits, description=description)


def _resolve_courses(catalog: dict, user_id: str | None = None) -> dict[str, str]:
    """source course id → target course id, by course_code (school slug breaks
    ties); an owned course is the target student's own (`_resolve_owned_courses`)."""
    all_refs: dict[str, dict] = catalog["courses"]
    owned = {k: r for k, r in all_refs.items() if isinstance(r, dict) and r.get("owned")}
    owned_map: dict[str, str] = {}
    if owned:
        if not user_id:
            raise BundleError("owned courses need the target account")
        owned_map = _resolve_owned_courses(owned, user_id)
    refs = {k: r for k, r in all_refs.items() if k not in owned}
    codes = sorted({r["course_code"] for r in refs.values()})
    found: dict[str, list[dict]] = {}
    for chunk in _chunks(codes, _IN_CHUNK):
        # Codes contain spaces ("CAS CS 111"): quote each for the in.() list.
        quoted = ",".join(pg_quote_value(c) for c in chunk)
        for row in table("courses").select(
            # Catalog courses only: a code a student typed is theirs alone.
            "id,course_code,school_id",
            filters={"course_code": f"in.({quoted})", "owner_user_id": "is.null"},
        ) or []:
            found.setdefault(row["course_code"], []).append(row)
    school_ids = {r.get("school_id") for rows in found.values() for r in rows} - {None}
    slug_of = {s["id"]: s.get("slug") for s in _select_in("schools", "id", school_ids, "id,slug")}

    out: dict[str, str] = {}
    missing = []
    for src_id, ref in refs.items():
        candidates = found.get(ref["course_code"], [])
        if not candidates:
            missing.append(ref["course_code"])
            continue
        same_school = [c for c in candidates if slug_of.get(c.get("school_id")) == ref.get("school_slug")]
        out[src_id] = sorted(same_school or candidates, key=lambda c: c["id"])[0]["id"]
    if missing:
        raise BundleError(
            f"courses missing from {config.APP_ENV}'s catalog: {sorted(set(missing))}"
        )
    return {**out, **owned_map}


def _offering_key(ref: dict, course_map: dict[str, str], src_id: str) -> tuple[str, str, str]:
    """The exact target (course_id, term_id, section) a source offering maps to."""
    course_id = course_map.get(ref.get("course"))
    if not course_id:
        raise BundleError(f"offering {src_id} names a course the bundle does not describe")
    # NOT NULL DEFAULT '' (0033): "no section" is the empty string, never NULL.
    return course_id, ref["term_id"], ref.get("section") or ""


def _check_enrollment_collisions(
    catalog: dict, course_map: dict[str, str], enrollments: list,
) -> None:
    """Refuse (before anything is created or wiped) a bundle whose enrollments
    would land on the same target offering.

    Resolution is exact, so the target offering is a function of the
    (course, term, section) triple: two enrollments sharing a triple — two
    source courses with one course_code that the target holds once, say —
    would collapse into one enrollment (and the second insert would fail
    after the wipe)."""
    refs: dict[str, dict] = catalog["offerings"]
    seen: dict[tuple[str, str, str], str] = {}
    for row in enrollments:
        if not isinstance(row, dict) or row.get("offering_id") is None:
            continue
        src = row["offering_id"]
        if src not in refs:
            raise BundleError(f"enrollments: offering {src} is not in the bundle's catalog")
        key = _offering_key(refs[src], course_map, src)
        if key in seen:
            raise BundleError(
                f"enrollments {seen[key]} and {row.get('id')} would map onto one "
                f"{config.APP_ENV} offering ({key[1]}, section {key[2]!r}); refusing the copy"
            )
        seen[key] = row.get("id")


def _exact_offering(key: tuple[str, str, str], ref: dict) -> str | None:
    """The target offering with exactly (course_id, term_id, section), created
    when absent.

    Never `academics.resolve_offering`: it matches (course, term) with ANY
    section, so a sectionless source offering would land on, e.g., section A1
    — and two source enrollments could collapse onto one offering. The insert
    mirrors resolve_offering's (client-side uuid; a lost race against
    `course_offerings_unique` re-selects the winner), with the exact section.
    """
    course_id, term_id, section = key
    filters = {"course_id": f"eq.{course_id}", "term_id": f"eq.{term_id}",
               "section": f"eq.{section}"}

    def _select() -> str | None:
        rows = table("course_offerings").select(
            "id", filters=filters, order="created_at.asc", limit=1,
        ) or []
        return rows[0]["id"] if rows else None

    found = _select()
    if found:
        return found
    new_id = str(uuid.uuid4())
    try:
        table("course_offerings").insert({
            "id": new_id, "course_id": course_id, "term_id": term_id, "section": section,
            "instructor_name": ref.get("instructor_name"),
            "meeting_times": ref.get("meeting_times"),
            "location": ref.get("location"),
        })
    except httpx.HTTPStatusError as exc:
        if exc.response is None or exc.response.status_code != 409:
            raise
        return _select()
    return new_id


def _resolve_offerings(catalog: dict, course_map: dict[str, str]) -> dict[str, str]:
    """source offering id → target offering id, by the exact (course, term, section).

    A missing offering is created (the catalog has the course and the term, the
    section just has never been taught here yet); a missing TERM is an error —
    terms are seeded by migration and their ids are the same everywhere.
    """
    refs: dict[str, dict] = catalog["offerings"]
    term_ids = sorted({r["term_id"] for r in refs.values()})
    have = {t["id"] for t in _select_in("terms", "id", term_ids, "id")}
    if set(term_ids) - have:
        raise BundleError(f"terms missing from {config.APP_ENV}: {sorted(set(term_ids) - have)}")

    out: dict[str, str] = {}
    for src_id, ref in refs.items():
        target = _exact_offering(_offering_key(ref, course_map, src_id), ref)
        if not target:
            raise BundleError(f"could not resolve an offering for {src_id} on {config.APP_ENV}")
        out[src_id] = target
    return out


def _grade_checkpoint_for_target(text: Any, course_map: dict) -> Any:
    """A pending grade checkpoint (decrypted JSON text) bound to the target's
    course: `open_checkpoint` refuses one whose course_id is not the session's,
    and the session's course is the target's after the remap. Written exactly
    as `grade_checkpoint.seal` writes it."""
    if not isinstance(text, str):
        return text
    try:
        checkpoint = json.loads(text)
    except ValueError as exc:
        raise BundleError("sessions.loop_state: a grade checkpoint is not JSON") from exc
    if not isinstance(checkpoint, dict) or checkpoint.get("course_id") is None:
        return text
    src = checkpoint["course_id"]
    if src not in course_map:
        raise BundleError(f"sessions.loop_state: course {src} is not in the bundle's catalog")
    checkpoint["course_id"] = course_map[src]
    return json.dumps(checkpoint, sort_keys=True, separators=(",", ":"), allow_nan=False)


def _target_row(name: str, row: dict, user_id: str, offering_map: dict, course_map: dict) -> dict:
    """One bundle row → the row to insert here: remapped and re-encrypted."""
    if not isinstance(row, dict):
        raise BundleError(f"{name}: row is not an object")
    out = _without_retired(name, row)
    if "user_id" in out:
        out["user_id"] = user_id
    for column in _GENERATED_ON_INSERT.get(name, ()):
        out.pop(column, None)
    if name in _OFFERING_TABLES and out.get("offering_id") is not None:
        src = out["offering_id"]
        if src not in offering_map:
            raise BundleError(f"{name}: offering {src} is not in the bundle's catalog")
        out["offering_id"] = offering_map[src]
    if name in _COURSE_TABLES and out.get("course_id") is not None:
        src = out["course_id"]
        if src not in course_map:
            raise BundleError(f"{name}: course {src} is not in the bundle's catalog")
        out["course_id"] = course_map[src]
    if name == "documents":
        out.update(_DOCUMENT_INDEX_RESET)
        # #1087: the kept original lives in THIS environment's bucket only,
        # so the copy is not linked to one (the column is left out, which
        # also imports into a target that does not have it yet).
        out.pop("blob_sha256", None)
        # A soft-deleted document is never claimed by the sweeper anyway;
        # 'skipped' keeps it out of the admin unindexed list too.
        out["index_status"] = "skipped" if out.get("deleted_at") else "pending"
    if name == "study_guides" and out.get("generating_at") is not None:
        out.update(_GUIDE_CLAIM_RESET)
    _drop_mcp_connection(name, out)
    for column, kind in ENCRYPTED.get(name, {}).items():
        if column in out:
            # Sealed AFTER the remaps: the binding names the target cell.
            where = f"{name}.{column} (row {out.get('id') or '?'})"
            out[column] = _encrypt(kind, out[column], _binding(name, column, out, where))
    for column, paths in NESTED_ENCRYPTED.get(name, {}).items():
        if out.get(column) is not None:
            def _seal(key, v, column=column, paths=paths):
                where = f"{name}.{column}…{key} (row {out.get('id') or '?'})"
                text = _grade_checkpoint_for_target(v, course_map) if key == "grade_checkpoint" else v
                return _encrypt(TEXT, text, _nested_binding(name, column, paths[key], out, where))
            out[column] = _map_nested(out[column], paths, _seal)
    return out


def _remap_achievement_xp(
    user_id: str, rows: list[dict], slug_of: dict, ach_by_slug: dict[str, str],
) -> tuple[list[dict], int]:
    """(rows with every `achievement_unlocked` row remapped, rows dropped).

    Such a row names the SOURCE achievement UUID in `source_id` and inside
    `idempotency_key`. On the target it must look exactly like the row
    `xp_service.award_xp(user, "achievement_unlocked", source_type="achievement",
    source_id=<target id>)` writes, because `achievement_service._heal_grants`
    finds a badge's payout by (user_id, rule_key, source_type, source_id) and
    re-pays one it cannot find. A row whose achievement the target lacks (or the
    bundle cannot name) is dropped — its badge is dropped too.

    `xp_events.idempotency_key` is UNIQUE across ALL users and the canonical key
    (`achievement_unlocked:achievement:<id>`) has no user in it, so on the
    target it may already belong to another account. Inserting it again would
    fail AFTER the wipe; such a row keeps the canonical shape plus a
    `:<user_id>` suffix instead. `_heal_grants` reads `source_id`, not the
    key, so both shapes satisfy it; checked here, before the wipe.
    """
    out: list[dict] = []
    skipped = 0
    canonical: dict[str, dict] = {}
    for r in rows:
        if not _is_achievement_xp(r):
            out.append(r)
            continue
        src = r.get("source_id")
        aid = ach_by_slug.get(slug_of.get(src)) if isinstance(src, str) else None
        if not aid:
            skipped += 1
            continue
        key = xp_idempotency_key(_ACH_XP_RULE, _ACH_XP_SOURCE, aid)
        if key in canonical:  # two source rows for one badge: keep the first
            skipped += 1
            continue
        row = {**r, "source_id": aid, "idempotency_key": key}
        canonical[key] = row
        out.append(row)

    keys = sorted(canonical)
    for chunk in _chunks(keys, _IN_CHUNK):
        quoted = ",".join(pg_quote_value(k) for k in chunk)
        for held in table("xp_events").select(
            "idempotency_key",
            filters={"idempotency_key": f"in.({quoted})", "user_id": f"neq.{user_id}"},
        ) or []:
            row = canonical.get(held.get("idempotency_key"))
            if row is not None:
                row["idempotency_key"] = f"{row['idempotency_key']}:{user_id}"
    return out, skipped


def _probe_columns(name: str, columns: Iterable[str]) -> None:
    """Fail BEFORE the wipe when this schema lacks a column the bundle carries.

    PostgREST answers 400 for an unknown column in `select=` exactly as it
    would for the insert, so a one-row read proves the insert's shape.
    """
    cols = sorted(set(columns))
    if not cols:
        return
    try:
        table(name).select(",".join(cols), limit=1)
    except httpx.HTTPStatusError as exc:
        detail = (exc.response.text or "")[:300] if exc.response is not None else ""
        raise BundleError(
            f"{config.APP_ENV}'s {name} table cannot take this bundle's columns "
            f"(migrate it first): {detail}"
        ) from exc


def _wipe(user_id: str, keep_courses: frozenset[str] = frozenset()) -> dict[str, int]:
    # Imported here, not at module level: the wipe pulls in the RAG/visibility
    # stack, which export (and this module's tests) do not need.
    from services.account_wipe import wipe_account_data

    return wipe_account_data(user_id, keep_courses=keep_courses)


def _achievements_by_slug(ach_rows: list, ach_slug_of: dict) -> dict[str, str]:
    """Target achievement id by slug, for every slug the bundle names (badges
    and the achievement XP rows' source ids)."""
    slugs = sorted(
        ({r.get("achievement_slug") for r in ach_rows if isinstance(r, dict)}
         | {v for v in ach_slug_of.values() if isinstance(v, str)}) - {None}
    )
    ach_by_slug: dict[str, str] = {}
    for chunk in _chunks(slugs, _IN_CHUNK):
        for a in table("achievements").select("id,slug", filters={"slug": _in(chunk)}) or []:
            ach_by_slug[a["slug"]] = a["id"]
    return ach_by_slug


def _target_user_achievements(
    rows: list, user_id: str, ach_by_slug: dict[str, str],
) -> tuple[list[dict], int]:
    """(badge rows for the target, rows dropped because the target lacks the slug)."""
    out = []
    skipped = 0
    for r in rows:
        aid = ach_by_slug.get(r.get("achievement_slug")) if isinstance(r, dict) else None
        if not aid:
            skipped += 1
            continue
        out.append({"user_id": user_id, "achievement_id": aid,
                    "earned_at": r.get("earned_at"), "is_featured": r.get("is_featured")})
    return out, skipped


def _prepare_tables(
    tables: dict[str, list], user_id: str, offering_map: dict, course_map: dict,
    ach_slug_of: dict, ach_by_slug: dict[str, str],
) -> tuple[dict[str, list[dict]], int, int]:
    """(every SPECS table's rows remapped + re-encrypted for the target,
    badges dropped, achievement XP rows dropped)."""
    achievements_skipped = 0
    prepared: dict[str, list[dict]] = {}
    for spec in SPECS:
        rows = tables.get(spec.name, [])
        if spec.name == "user_achievements":
            prepared[spec.name], achievements_skipped = _target_user_achievements(
                rows, user_id, ach_by_slug,
            )
        else:
            prepared[spec.name] = [
                _target_row(spec.name, r, user_id, offering_map, course_map) for r in rows
            ]
    prepared["xp_events"], xp_skipped = _remap_achievement_xp(
        user_id, prepared["xp_events"], ach_slug_of, ach_by_slug,
    )
    return prepared, achievements_skipped, xp_skipped


def _undrafted_in_owned_courses(documents: list[dict], catalog: dict, offering_map: dict) -> None:
    """Spec §13 A172: check items never travel, so a copied document of one of
    the student's typed courses goes back to "never drafted"
    (`check_items_status`/`_at` NULL) and draft on enable drafts it for the
    target's copy of the course. Other documents keep their mark: a catalog
    course's items are the class's, drafted from everyone's material."""
    owned_courses = {k for k, r in catalog["courses"].items() if isinstance(r, dict) and r.get("owned")}
    owned_offerings = {
        offering_map[src] for src, ref in catalog["offerings"].items()
        if isinstance(ref, dict) and ref.get("course") in owned_courses and src in offering_map
    }
    for row in documents:
        if row.get("offering_id") in owned_offerings:
            row["check_items_status"] = None
            row["check_items_at"] = None


def _check_bundle_fks(prepared: dict[str, list[dict]]) -> None:
    """Every in-bundle FK names a parent row the bundle carries."""
    checks = [(*fk, False) for fk in _BUNDLE_FKS] + [(*fk, True) for fk in _BUNDLE_NULLABLE_FKS]
    for child, column, parent, parent_column, nullable in checks:
        have = {r.get(parent_column) for r in prepared[parent]}
        named = {r.get(column) for r in prepared[child]}
        if nullable:
            named.discard(None)
        dangling = sorted({str(v) for v in named} - {str(h) for h in have})
        if dangling:
            raise BundleError(
                f"{child}.{column} names {parent} rows the bundle does not carry: {dangling[:_DANGLING_SHOWN]}"
            )


def _target_user_update(bundle: dict, prepared: dict[str, list[dict]]) -> dict:
    """The `users` counters to write: the copied ones plus the derived XP cache."""
    user_update = {
        k: v for k, v in (bundle.get("user") or {}).items()
        if k in USER_COUNTERS and k not in _DERIVED_COUNTERS
    }
    # users.total_xp/level are a cache of the ledger (xp_service._ledger_total):
    # derive them from the rows actually imported, so dropped achievement XP
    # is not still counted and the cache agrees with /activity on day one.
    total_xp = sum(int(r.get("amount") or 0) for r in prepared["xp_events"])
    user_update.update(total_xp=total_xp, level=level_for_xp(total_xp))
    return user_update


def _target_profile(bundle: dict, user_id: str) -> dict | None:
    """The `user_profiles` row to upsert (re-encrypted), or None."""
    if not bundle.get("profile"):
        return None
    profile = {k: v for k, v in bundle["profile"].items() if k not in _PROFILE_DROP}
    username = profile.get("username")
    if username:
        # UNIQUE(username): keep the target's own username rather than
        # fail the copy over someone else already holding it here.
        taken = table("user_profiles").select(
            "user_id",
            filters={"username": f"eq.{username}", "user_id": f"neq.{user_id}"},
            limit=1,
        ) or []
        if taken:
            profile.pop("username")
    # user_id first: the profile's 🔒 columns bind to it.
    return _target_row("user_profiles", {"user_id": user_id, **profile}, user_id, {}, {})


def _target_settings(bundle: dict, user_id: str) -> dict | None:
    """The `user_settings` row to upsert (allowlisted columns only), or None."""
    copied = {k: v for k, v in (bundle.get("settings") or {}).items() if k in _SETTINGS_COPIED}
    if not copied:
        return None
    # Allowlist on the TARGET side too: whatever the peer sends, the
    # target's consent/privacy/notification columns are never written.
    return {"user_id": user_id, **copied}


def _probe_target_schema(
    prepared: dict[str, list[dict]], profile: dict | None, settings: dict | None,
    user_update: dict,
) -> None:
    """Schema probe: every column about to be written must exist here."""
    for name, rows in prepared.items():
        if rows:
            _probe_columns(name, {c for r in rows for c in r})
    if profile:
        _probe_columns("user_profiles", profile)
    if settings:
        _probe_columns("user_settings", settings)
    if user_update:
        _probe_columns("users", user_update)


def _write_account(
    user_id: str, prepared: dict[str, list[dict]], user_update: dict,
    profile: dict | None, settings: dict | None,
) -> dict[str, int]:
    """The post-wipe writes, in FK order. Returns per-table row counts."""
    counts: dict[str, int] = {}
    if user_update:
        table("users").update(user_update, filters={"id": f"eq.{user_id}"})
    counts["users"] = 1
    if profile:
        table("user_profiles").upsert(profile, on_conflict="user_id")
        counts["user_profiles"] = 1
    if settings:
        table("user_settings").upsert(settings, on_conflict="user_id")
        counts["user_settings"] = 1

    for spec in SPECS:
        rows = prepared[spec.name]
        for chunk in _chunks(rows, _INSERT_CHUNK):
            table(spec.name).insert(chunk)
        counts[spec.name] = len(rows)
    return counts


def import_account(user_id: str, bundle: dict) -> dict[str, int]:
    """Overwrite this environment's copy of the account with `bundle`.

    Validates, resolves the catalog, re-encrypts every row and probes the
    schema first; only then wipes the account (`wipe_account_data`) and
    inserts in FK order. Returns per-table row counts written.

    Raises `BundleError` (bad/mismatched bundle, catalog this environment
    cannot satisfy, schema mismatch) or `AccountNotFound` (the person never
    signed in here — copy never creates accounts).
    """
    _validate(user_id, bundle)
    _user_row(user_id)

    catalog = bundle["catalog"]
    tables: dict[str, list] = bundle["tables"]
    course_map = _resolve_courses(catalog, user_id)
    owned_details = _owned_course_details(catalog, course_map)
    # The target's owned courses this copy fills: the wipe must keep them.
    keep_courses = frozenset(
        course_map[k] for k, r in catalog["courses"].items()
        if isinstance(r, dict) and r.get("owned") and k in course_map
    )
    _check_enrollment_collisions(catalog, course_map, tables.get("enrollments", []))
    offering_map = _resolve_offerings(catalog, course_map)

    # Achievements by slug; one this environment does not have is dropped
    # (counted), not fatal — the rest of the account still moves.
    ach_slug_of: dict = catalog.get("achievements") or {}  # source achievement id → slug
    ach_by_slug = _achievements_by_slug(tables.get("user_achievements", []), ach_slug_of)

    prepared, achievements_skipped, xp_skipped = _prepare_tables(
        tables, user_id, offering_map, course_map, ach_slug_of, ach_by_slug,
    )
    _undrafted_in_owned_courses(prepared["documents"], catalog, offering_map)
    _check_bundle_fks(prepared)

    user_update = _target_user_update(bundle, prepared)
    profile = _target_profile(bundle, user_id)
    settings = _target_settings(bundle, user_id)
    _probe_target_schema(prepared, profile, settings, user_update)
    # Past every preflight: only now change an existing owned course's details.
    _apply_owned_details(user_id, owned_details)

    # ── Point of no return ──
    _wipe(user_id, keep_courses)

    counts = _write_account(user_id, prepared, user_update, profile, settings)
    if achievements_skipped:
        counts["user_achievements_skipped"] = achievements_skipped
    if xp_skipped:
        counts["xp_events_skipped"] = xp_skipped
    # Not a consent change (consent never moves), but this is a user_settings
    # mutator and CLAUDE.md asks every one of those to drop the cached answer.
    clear_analytics_consent_cache(user_id)
    return counts
