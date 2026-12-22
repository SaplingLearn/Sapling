"""Wipe one account's study data, keeping the account itself (admin tools).

`wipe_account_data(user_id)` deletes the "account data" set named in
docs/superpowers/specs/2026-11-08-admin-account-tools-design.md ("Wipe scope")
and resets the gamification counters. It never deletes the `users` row.

Deleted (directly, or through the FK cascades noted):

* enrollments → gradebook_categories, assignments, gradescope_course_links,
  topic_checklists (→ topic_checklist_progress)
* documents — chunks withdrawn FIRST via `chunk_visibility.withdraw_document_chunks`,
  and the check items drafted from them retired
  (`check_item_service.retire_items_for_documents`, A23: a classmate is never
  served an item drafted from a withdrawn upload), then any private
  `course_chunks` still carrying `uploader_id = user`. A document's kept
  original (#1087: `documents.blob_sha256` → `document_blobs`, one object
  per school and hash, shared by every document with the same bytes) is not
  the student's row: deleting the documents unlinks it, and the originals GC
  (`services/documents/blob_gc.py`, a step of the daily account purge pass)
  removes an object once no document, live or in the Trash, links it.
* notes → note_concepts
* flashcards
* flashcard_sets (saved selections; they own no cards)
* document_folders (library folders; their documents survive, unfiled)
* plans → plan_sessions (the Tutor's plans; sessions.plan_id is SET NULL)
* sessions → messages (feedback.session_id is SET NULL; feedback is kept)
* study_guides
* quiz_attempts → quiz_responses
* quiz_v2_sessions → quiz_v2_items → quiz_v2_item_responses, and
  quiz_v2_sessions → quiz_v2_item_events
* quiz_v2_source_sets → quiz_v2_blueprints
* quiz_context
* graph_nodes → graph_edges, node_mastery_events, note_concepts
* xp_events, user_achievements
* tutor_pending_sessions (in-flight work, never bundled)
* tutor_screenshots (environment-local bytes, never bundled)
* the learning loop, every row the student owns (owner decision: erase):
  learner_state, misconceptions (→ misconception_attempts), posttest_poses,
  posttest_skips, quiz_evidence_claims, learning_reveals, check_item_reports,
  learning_evidence_operations, ai_tutor_daily_calls, and, through the
  `learning_account_erase` RPC (service_role holds no DELETE on these two
  append-only records), learning_prequestions and learning_self_explanations.
  learning_evidence_voids goes by cascade from node_mastery_events.
* last, the courses the student typed (`courses.owner_user_id`,
  services/custom_courses.py) → their course_offerings, after their
  course-keyed loop rows (check_items, check_item_reviews, check_item_audits,
  check_item_draft_failures; A172); no `user_id` column, so not in
  `WIPED_DIRECTLY`. The account copy keeps the courses it resolved.

Kept: users row, user_profiles, user_settings (its `featured_achievement_ids`
is emptied, since every achievement it named is gone), user_roles,
oauth_tokens, legal_acceptances (the Terms / Privacy versions the person
accepted: account state, not study data; a consent record belongs to the
account in the environment where it was given, so it is kept here and the
account bundle never copies it to another environment), gradescope_credentials,
user_cosmetics, social (rooms, friendships, …), feedback, issue_reports,
events, llm_usage, admin_audit_log, the checklist budget ledger
(checklist_budget_accounts/_reservations: spend records, see `KEPT_PER_USER`),
the admin-set overrides that name the account without a `user_id` column
(feature_flag_targets, llm_budgets: account configuration like user_roles;
only the purge removes them, its `PURGE_SCOPED_DELETES`), and class-wide or
course-shared rows (offering_concept_stats; check_items drafted from other
students' uploads, and the review/audit/draft records). `KEPT_PER_USER` names
every kept table that has a `user_id` column, with its reason
(tests/test_account_wipe.py fails on a `user_id` table in neither list); the
30-day purge of a self-deleted account
(services/account_purge.py) runs this wipe first and then removes most of them.

Not atomic — PostgREST has no transactions. Each step selects the ids it is
about to delete and deletes exactly those, in bounded batches, so the counts
are exact and the URLs stay short. Re-running after a mid-way failure
converges; a second run on a wiped account deletes nothing and returns zeros.

No per-process cache keys on any of this data (the academics/course-context/
growth caches hold immutable or class-wide mappings; the consent/account-state/
roles caches read tables the wipe keeps), so there is nothing to invalidate.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable
from datetime import datetime, timezone

import httpx

from db.connection import page_all, pg_quote_value, rpc, table
from services import check_item_service, chunk_visibility

logger = logging.getLogger(__name__)

#: Ids per `in.(…)` delete. Ids are short (uuid text / sha256 hex), so 100
#: quoted ids keep a DELETE URL around 4–7 KB.
_BATCH = 100

#: Tables wiped by `user_id` AFTER enrollments and documents, in order, with
#: the column that identifies one row of the user's. Order is for FK safety and
#: readability: nothing here blocks another (every cross-reference among them
#: is CASCADE or SET NULL), but children go before the parents they point at
#: so no cascade is relied on where a direct delete is cheap (quiz rows before
#: the graph nodes they reference; notes before graph nodes, both of which
#: cascade note_concepts).
_USER_TABLES: tuple[tuple[str, str], ...] = (
    ("notes", "id"),
    ("flashcards", "id"),
    # Saved flashcard selections (a name, a course, concept names). Account
    # data like the cards themselves: wiped here AND copied by the bundle.
    ("flashcard_sets", "id"),
    # Library folders. documents.folder_id is ON DELETE SET NULL, so these can
    # go before or after documents; they go here with the other owned labels.
    ("document_folders", "id"),
    # Concepts the student took out of a course in the Tutor's course setup
    # (plaintext normalized names): account data, wiped here AND copied by
    # the bundle.
    ("course_concept_exclusions", "id"),
    # The Tutor's lesson artifacts (§13 A154): study data, wiped and bundled.
    ("tutor_artifacts", "id"),
    # Screenshots attached to tutor messages. Wiped, never copied: the bytes
    # live in this environment's bucket, so a copied row would name an object
    # the target has no way to read. A transcript that travels keeps its text
    # and simply shows no pictures (services/tutor_screenshots.py's live-row
    # check makes a dangling id read as "no screenshot", never as an error).
    # Before `sessions`, whose messages name these ids.
    ("tutor_screenshots", "id"),
    # The Tutor's plans (plan_sessions cascade): study data, wiped and
    # bundled. Before the sessions their plan sessions name (that FK is SET
    # NULL, so either order works; this one leaves nothing to null).
    ("plans", "id"),
    ("sessions", "id"),
    ("study_guides", "id"),
    ("quiz_attempts", "id"),
    ("quiz_context", "id"),
    # Quiz v2 (docs/design/quiz-v2.md §3). A session cascades its items, their
    # responses and their events; a source set cascades its blueprints. Both
    # parents are listed, and both go before graph_nodes, which
    # quiz_v2_items.concept_node_id references.
    ("quiz_v2_sessions", "id"),
    ("quiz_v2_source_sets", "id"),
    # The learning loop's per-student rows, before the graph nodes two of them
    # reference (learner_state and misconceptions also cascade from
    # graph_nodes; misconceptions cascades misconception_attempts). Keys are
    # one column of a composite primary key where the table has no id; the
    # delete is owner-scoped, so a key shared with another student is safe.
    ("learner_state", "node_id"),
    ("misconceptions", "id"),
    ("posttest_poses", "node_id"),
    ("posttest_skips", "node_id"),
    ("quiz_evidence_claims", "question_hash"),
    ("learning_reveals", "id"),
    # The student's reports on course items (owner decision, #879: erase). A
    # quarantine the reports already reached is recorded in check_item_reviews
    # and holds without them; an unfinished count simply loses this reporter.
    ("check_item_reports", "question_hash"),
    ("learning_evidence_operations", "operation_id"),
    # Today's (and past days') tutor-call counts (owner decision, #879: erase).
    ("ai_tutor_daily_calls", "day"),
    ("graph_nodes", "id"),
    ("xp_events", "id"),
    ("user_achievements", "achievement_id"),
    # #117 tutor sessions not yet started, and end/delete tombstones.
    # Transient: wiped, never copied — a session someone chats in is a
    # `sessions` row.
    ("tutor_pending_sessions", "session_id"),
)

#: The learning loop's append-only teach-prompt records. service_role holds
#: no DELETE on them (20261108184825, 20261109032302), so the wipe erases them
#: through this SECURITY DEFINER RPC (20261111030019_learning_account_erase.sql),
#: which deletes exactly one student's rows and returns a count per table.
_ERASE_RPC = "learning_account_erase"
_ERASED_BY_RPC: tuple[str, ...] = ("learning_self_explanations", "learning_prequestions")

#: Every table the wipe deletes from directly.
WIPED_DIRECTLY: frozenset[str] = frozenset(
    ("enrollments", "documents", *(name for name, _ in _USER_TABLES), *_ERASED_BY_RPC),
)

#: Tables the wipe empties through an ON DELETE CASCADE, child -> parent (the
#: parent is itself wiped directly or by cascade). The FKs are pinned against
#: the migrations by tests/test_account_wipe.py.
WIPED_BY_CASCADE: dict[str, str] = {
    "gradebook_categories": "enrollments",
    "assignments": "enrollments",
    "gradescope_course_links": "enrollments",
    "topic_checklists": "enrollments",
    "topic_checklist_progress": "topic_checklists",
    "graph_edges": "graph_nodes",
    "node_mastery_events": "graph_nodes",
    "note_concepts": "notes",
    "messages": "sessions",
    "plan_sessions": "plans",
    "quiz_responses": "quiz_attempts",
    # Quiz v2 (§3.2-§3.5): everything below a session or a source set.
    "quiz_v2_items": "quiz_v2_sessions",
    "quiz_v2_item_responses": "quiz_v2_items",
    "quiz_v2_item_events": "quiz_v2_sessions",
    "quiz_v2_blueprints": "quiz_v2_source_sets",
    "misconception_attempts": "misconceptions",
    # Append-only (service_role: SELECT + INSERT); "a delete happens only by
    # cascade, when its journal row goes with the student's node or account".
    "learning_evidence_voids": "node_mastery_events",
}

#: Every table with a `user_id` column that the wipe deliberately keeps, with
#: the reason. tests/test_account_wipe.py fails on a `user_id` table (replayed
#: from the migrations) that is neither wiped nor named here. The 30-day
#: account purge (services/account_purge.py) starts from this wipe and then
#: removes or anonymises most of these; its own `KEPT_AFTER_PURGE` names what
#: even the purge keeps.
KEPT_PER_USER: dict[str, str] = {
    "user_profiles": "the account's identity, not study data",
    "user_settings": "the account's preferences and consent choices",
    "user_roles": "access control, managed by admins",
    "user_ai_plans": (
        "the account's AI plan (tier and limit override), set by admins: account "
        "configuration like user_roles, not study data; never bundled (an "
        "environment's admin decision)"
    ),
    "promo_card_claims": (
        "which launch promo card (/card) the account claimed and whether it gave "
        "premium: account configuration like user_ai_plans, not study data; "
        "never bundled (an environment's own grant)"
    ),
    "oauth_tokens": "sign-in credentials",
    "admin_passkeys": (
        "sign-in credentials (the admin console's passkeys); never bundled: a "
        "passkey is bound to its environment's relying-party id"
    ),
    "admin_passkey_challenges": (
        "open passkey ceremonies, minutes-long sign-in state; never bundled"
    ),
    "legal_acceptances": (
        "the Terms / Privacy versions the account accepted at onboarding: a "
        "consent record belongs to the account in the environment where it was "
        "given, so it is kept, and never bundled into another environment's account"
    ),
    "gradescope_credentials": "credentials, managed by the student",
    "mcp_connections": (
        "the student's grants to Claude (Sapling MCP): credentials like oauth_tokens, "
        "managed by the student in Settings; their mcp_tokens go with them by cascade. "
        "Never bundled: a grant and its tokens belong to the environment that issued them"
    ),
    "mcp_auth_codes": (
        "MCP OAuth authorization requests, minutes-long sign-in state like "
        "admin_passkey_challenges; never bundled"
    ),
    "user_cosmetics": "purchased/unlocked cosmetics belong to the account",
    "friendships": "social graph, shared with another student",
    "room_members": "social: study-room membership",
    "room_messages": "social: messages other members read",
    "room_reactions": "social: reactions on shared messages",
    "room_activity": "social: study-room activity feed",
    "room_bans": "moderation record, kept by design",
    "feedback": "product feedback the student sent us",
    "issue_reports": "bug reports the student sent us",
    "events": "telemetry",
    # AI budget state (owner decision 2026-11-11): deleting a student's data
    # must not erase a possible bill or reset a cap they have already hit.
    "checklist_budget_accounts": (
        "AI budget: spend control, not study data. Its own migration gives it no "
        "cascade so removing a user cannot erase a possible bill, and `blocked` is "
        "the trip an over-budget bill sets, which a wipe must not quietly reset"
    ),
    "checklist_budget_reservations": (
        "AI budget: spend holds against checklist_budget_accounts; an unsettled "
        "one is a possibly billed call that no timer or wipe refunds"
    ),
    "llm_usage": "telemetry and the billing record of model spend",
    "course_chunk_contributors": (
        "removed per document by chunk_visibility.withdraw_document_chunks; a "
        "row stays only while a chunk is still produced by another live document"
    ),
}


def wiped_tables() -> frozenset[str]:
    """Every per-user table `wipe_account_data` empties, directly or by cascade."""
    return WIPED_DIRECTLY | frozenset(WIPED_BY_CASCADE)


#: The `users` gamification counters and their column defaults
#: (20260731193214_gamification.sql; streak_count from the baseline).
#: `last_active_date` goes too: `touch_streak` treats "last active today" as
#: already counted, so a zeroed streak beside today's date would stay 0 for
#: the rest of the day.
_COUNTER_RESET = {
    "total_xp": 0,
    "level": 1,
    "streak_count": 0,
    "longest_streak": 0,
    "last_active_date": None,
}


class AccountWipeIncomplete(RuntimeError):
    """A step could not finish; re-running the wipe resumes from where it stopped."""


def _in_list(values: list[str]) -> str:
    return f"in.({','.join(pg_quote_value(str(v)) for v in values)})"


def _owned_keys(name: str, user_id: str, key: str = "id", extra: dict | None = None) -> list[str]:
    filters = {"user_id": f"eq.{user_id}", **(extra or {})}
    return [r[key] for r in page_all(table(name), key, filters=filters, order=key)
            if r.get(key) is not None]


def _delete_keys(name: str, keys: list[str], *, key: str = "id",
                 owner_col: str | None = "user_id", owner: str | None = None) -> int:
    """Delete exactly `keys` from `name` in batches. With `owner_col`, the
    delete is also scoped to that owner, so a stale id can never reach another
    account's row."""
    for i in range(0, len(keys), _BATCH):
        filters = {key: _in_list(keys[i : i + _BATCH])}
        if owner_col and owner is not None:
            filters[owner_col] = f"eq.{owner}"
        table(name).delete(filters=filters)
    return len(keys)


def _enrollment_assignments(user_id: str) -> int:
    """The assignments the enrollments' delete cascades to, counted before it
    so the wipe's answer matches the review's (`account_summary`)."""
    ids = _owned_keys("enrollments", user_id)
    return sum(
        sum(1 for _ in page_all(table("assignments"), "id",
                                filters={"enrollment_id": _in_list(ids[i:i + _BATCH])},
                                order="id"))
        for i in range(0, len(ids), _BATCH)
    )


def _delete_owned(name: str, user_id: str, key: str = "id") -> int:
    """Delete every row `user_id` owns in `name`; returns the rows deleted.

    `key` need not be unique (one column of a composite key): the delete runs
    over the distinct keys, owner-scoped, and the count is of rows."""
    keys = _owned_keys(name, user_id, key)
    _delete_keys(name, list(dict.fromkeys(keys)), key=key, owner=user_id)
    return len(keys)


def _erase_loop_records(user_id: str) -> dict[str, int]:
    """The append-only teach-prompt records, through `_ERASE_RPC`."""
    out = rpc(_ERASE_RPC, {"p_user_id": user_id})
    if not isinstance(out, dict) or set(out) != set(_ERASED_BY_RPC):
        raise AccountWipeIncomplete(
            f"{_ERASE_RPC} returned an unexpected result for {user_id}; re-run the wipe"
        )
    return {name: int(out[name] or 0) for name in _ERASED_BY_RPC}


def _retire_items(user_id: str, doc_ids: list[str]) -> int:
    """The course check items drafted from these documents (A23). Run after
    the chunk withdrawal and before the hard delete: a failure keeps the
    soft-deleted documents, whose ids are what a re-run retires by."""
    try:
        return check_item_service.retire_items_for_documents(doc_ids)
    except Exception as exc:
        raise AccountWipeIncomplete(
            f"check item retirement failed for {len(doc_ids)} document(s) of {user_id} "
            f"({type(exc).__name__}); they are soft-deleted and kept so a re-run can finish"
        ) from exc


def _wipe_documents(user_id: str) -> dict[str, int]:
    """Withdraw every document's chunks, then delete the documents.

    Every live document is soft-deleted (`deleted_at`) BEFORE any withdrawal:
    `withdraw_document_chunks` keeps a chunk (and the user's contributor row)
    while another LIVE document still produces it, so withdrawing one by one
    over still-live siblings would leave the shared text this account
    contributed through two of its own uploads in the class pool. Already
    soft-deleted documents are withdrawn again too (idempotent) — their
    original withdrawal may have failed.

    Then every check item drafted from any of them is retired (A23), so the
    class pool serves none of this account's uploads.

    A failed withdrawal or retirement stops the wipe before any document is
    hard-deleted: the source ledger and the items' `source_document_ids` name
    the document, and keeping the (soft-deleted) row is what lets a re-run
    finish the job.
    """
    doc_ids = _owned_keys("documents", user_id)
    counts = {"documents": 0, "course_chunks": 0, "course_chunk_contributors": 0,
              "check_items": 0}
    if doc_ids:
        table("documents").update(
            {"deleted_at": datetime.now(timezone.utc).isoformat()},
            filters={"user_id": f"eq.{user_id}", "deleted_at": "is.null"},
            prefer_return_minimal=True,
        )
        failed: list[str] = []
        for doc_id in doc_ids:
            out = chunk_visibility.withdraw_document_chunks(doc_id, user_id) or {}
            if out.get("failed"):
                failed.append(doc_id)
                continue
            counts["course_chunks"] += int(out.get("chunks_deleted") or 0)
            counts["course_chunk_contributors"] += int(out.get("contributors_removed") or 0)
        if failed:
            raise AccountWipeIncomplete(
                f"chunk withdrawal failed for {len(failed)} document(s) of {user_id}; "
                "they are soft-deleted and kept so a re-run can finish"
            )
        counts["check_items"] = _retire_items(user_id, doc_ids)
        counts["documents"] = _delete_keys("documents", doc_ids, owner=user_id)

    # Private rows that still name this uploader: written before the source
    # ledger existed under a doc_id that no longer matches, or by a lost ledger
    # write. Private rows are never another student's, so they go. Shared rows
    # carrying this uploader_id are jointly owned (uploader_id names only the
    # last writer of a deduped row) and are the withdrawal's business, not ours.
    orphans = [
        r["id"] for r in page_all(
            table("course_chunks"), "id,category",
            filters={"uploader_id": f"eq.{user_id}", "visibility": "eq.private"},
            order="id",
        )
        if r.get("id") and r.get("category") != "catalog"
    ]
    counts["course_chunks"] += _delete_keys(
        "course_chunks", orphans, owner_col="uploader_id", owner=user_id,
    )
    return counts


#: The learning loop's COURSE-keyed rows (spec §13 A172): a typed course's
#: check items and their staff/drafting bookkeeping. None has a foreign key to
#: `courses` (20261206174653_learning_system.sql), so no cascade removes them
#: with the course; items first, then what names them.
_COURSE_LOOP_TABLES = (
    "check_items", "check_item_reviews", "check_item_audits", "check_item_draft_failures",
)


def _delete_course_loop_rows(course_id: str) -> None:
    """Every course-keyed loop row of one of the student's typed courses
    (theirs alone: drafted from their own material, A172). Raises on a failed
    delete, so a re-run finishes it."""
    for name in _COURSE_LOOP_TABLES:
        table(name).delete(filters={"course_id": f"eq.{course_id}"})


def _delete_owned_courses(user_id: str, keep: frozenset[str]) -> int:
    """The courses the student typed (`courses.owner_user_id`,
    services/custom_courses.py): study data, so they go, after every row
    filed under them. Their offerings cascade. `keep` names owned courses the
    caller is about to fill again (the account copy resolved them before its
    wipe); their course-keyed loop rows go all the same (`_delete_course_loop_rows`:
    items never travel, so the copy drafts afresh). A course something still references (another table's FK with no
    delete action) is kept and logged, never a failed wipe: it stays private
    to the student, and the account copy reuses it by code and name."""
    owned = [
        r["id"] for r in page_all(
            table("courses"), "id", filters={"owner_user_id": f"eq.{user_id}"}, order="id",
        )
        if r.get("id")
    ]
    for course_id in owned:
        _delete_course_loop_rows(course_id)
    deleted = 0
    for course_id in (c for c in owned if c not in keep):
        try:
            table("courses").delete(
                filters={"id": f"eq.{course_id}", "owner_user_id": f"eq.{user_id}"},
            )
            deleted += 1
        except httpx.HTTPStatusError as exc:
            if exc.response is None or exc.response.status_code != 409:
                raise
            logger.warning(
                "[account-wipe] kept owned course %s of %s: still referenced", course_id, user_id,
            )
    return deleted


def _delete_screenshot_files(user_id: str) -> None:
    """The bucket objects of the student's tutor screenshots.

    Never raises: a wipe that cannot reach Storage still has account data to
    delete, and a leftover object is storage spent, not a row anyone can read
    — the row naming it is gone a moment later, and the account purge sweeps
    the prefix again.
    """
    from services import storage_service, tutor_screenshots  # lazy: Storage is not the wipe's business

    try:
        paths = tutor_screenshots.stored_paths(user_id)
        storage_service.delete_objects(storage_service.TUTOR_SCREENSHOT_BUCKET, paths)
    except Exception:  # noqa: BLE001 — see the docstring
        logger.warning("[account-wipe] could not delete %s's screenshot files", user_id, exc_info=True)


def wipe_account_data(user_id: str, *, keep_courses: Iterable[str] = ()) -> dict[str, int]:
    """Delete `user_id`'s account data and reset its counters; keep the account.

    Returns rows deleted per table (directly issued deletes, plus the
    assignments the enrollments cascade to; other FK cascades such as
    messages are not counted). Raises `ValueError` for
    a blank id and `AccountWipeIncomplete` when a chunk withdrawal failed.
    ``keep_courses``: owned courses (`courses.owner_user_id`) the wipe leaves
    standing (the account copy's import, which resolved them already).
    """
    if not isinstance(user_id, str) or not user_id.strip():
        raise ValueError("wipe_account_data needs a non-empty user_id")

    counts: dict[str, int] = {}
    # Enrollments first: enrollments.user_id has no ON DELETE, and its
    # dependants (gradebook, assignments, gradescope links, topic checklists)
    # all cascade from it. syllabus_doc_id → documents is SET NULL, so this
    # order also never leaves an enrollment pointing at a deleted document.
    counts["assignments"] = _enrollment_assignments(user_id)
    counts["enrollments"] = _delete_owned("enrollments", user_id)
    # Before the rows that name them: the paths are only readable while the
    # `tutor_screenshots` rows stand. Unlike the avatar (which the wipe keeps,
    # with the profile), these rows ARE study data and go, so their objects
    # must go with them or nothing ever reclaims them.
    _delete_screenshot_files(user_id)
    counts.update(_wipe_documents(user_id))
    counts.update(_erase_loop_records(user_id))
    for name, key in _USER_TABLES:
        counts[name] = _delete_owned(name, user_id, key)
    # Last: every row above that is filed under an owned course is gone.
    counts["courses"] = _delete_owned_courses(user_id, frozenset(keep_courses))

    table("users").update(
        dict(_COUNTER_RESET), filters={"id": f"eq.{user_id}"}, prefer_return_minimal=True,
    )
    table("user_settings").update(
        {"featured_achievement_ids": []},
        filters={"user_id": f"eq.{user_id}"}, prefer_return_minimal=True,
    )

    logger.info(
        "[account-wipe] wiped %s: %s row(s) deleted (%s)", user_id, sum(counts.values()),
        ", ".join(f"{k}={v}" for k, v in counts.items() if v) or "nothing to delete",
    )
    return counts
