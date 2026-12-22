"""Hard-delete a self-deleted account's personal data after 30 days.

Owner decision 2026-11-14. A student's own "delete account"
(services/profile/deletion.py::delete_account) hides the account (`users.deleted_at`)
and removes its Google tokens and Gradescope login at once
(services/account_credentials.py). `GRACE_DAYS` after `deleted_at`,
services/account_purge_sweeper.py claims the account and runs
:func:`purge_account`, which:

1. runs the admin wipe (`account_wipe.wipe_account_data`: every study table
   and learning-loop row, the student's check-item reports and tutor-call
   counts included (#879), documents with their chunks withdrawn the
   #629/#630 way — a shared chunk a classmate still holds survives for them —
   and every check item drafted from them retired, A23);
2. removes the credentials again (and revokes the Google grant, best effort);
3. TOMBSTONES the student's room messages instead of deleting them: text,
   image and author name are cleared (`is_deleted`, `user_name` =
   `TOMBSTONE_NAME`), exactly what "delete message" already does, so
   classmates' transcripts keep their order and their replies keep a
   "deleted message" to point at rather than losing rows mid-thread; the
   attached chat images are deleted from storage, and the rooms' cached AI
   summaries (which may quote the student) are dropped. This comes BEFORE
   step 4: a room the student was the last member of is deleted there, and
   its messages (with the image URLs naming the files) cascade with it;
4. leaves every study room (ownership passes to the earliest member; a room
   left empty is deleted, `services/social/rooms.py::leave_room`);
5. deletes reactions, the room activity feed, friendships and friend
   requests, feedback and issue reports (+ their screenshots), cosmetics,
   roles, settings, the legal acceptances, the profile (+ the avatar files),
   the waitlist/newsletter row the account was joined from, and any
   chunk-contributor row a failed withdrawal left behind. BEFORE those
   deletes it replaces the student's email address in `admin_audit_log`
   (`PURGED_ADDRESS`): an allowlist approve or revoke logs the address in
   `target_id` and `payload`. The entry itself stays (who did what, when), and
   so does an account id it names, exactly as the stub below keeps its id;
6. deletes the admin-set overrides that name the account
   (`PURGE_SCOPED_DELETES`: feature-flag targets, the model token budget);
7. turns the `users` row into an anonymised STUB (no email, no google_id,
   unapproved, `purged_at` set). The row stays because shared rows point at
   it: `rooms.created_by` (NOT NULL), the tombstoned messages, a former
   admin's `admin_audit_log` rows (ON DELETE RESTRICT), and `llm_usage`'s
   billing key. Its id is the opaque `user_<google id>`; a later Google
   sign-in by the same person starts a fresh account on it
   (services/auth/signin.py).

Uploaded originals (#1087) are not deleted here: `document_blobs` and their
R2 objects are per school and hash, shared by every document with the same
bytes, never one student's rows. Step 1 deletes the student's documents, which
releases their links, and the originals GC
(`services/documents/blob_gc.py`, run after the purge in the same daily pass)
removes each object no document links any more. A takedown record
(`document_blob_blocks.created_by`) names an admin, never the student.

`KEPT_AFTER_PURGE` names what even the purge keeps, with the reason;
tests/test_account_purge.py requires every table the admin wipe keeps
(`account_wipe.KEPT_PER_USER`) to be purged, anonymised or listed there.

Not atomic (PostgREST has no transactions). Every step is idempotent and
owner-scoped, `purged_at` is written LAST, and a failed step raises
`AccountPurgeIncomplete` so the sweeper retries the whole purge on a later
pass; a re-run over a purged account changes nothing.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from urllib.parse import unquote

from db.connection import page_all, table
from models import LeaveRoomBody
from services import (
    account_credentials, account_wipe, events_service, feature_flags, llm_budget, storage_service,
)
from services.account_wipe import _delete_keys, _in_list
from services.analytics_consent import clear_analytics_consent_cache
from services.encryption import bind, decrypt_if_present
from services.social import rooms
from services.social.errors import Forbidden, NotFound
from services.social_cache_service import invalidate as invalidate_summary

logger = logging.getLogger(__name__)

#: Days between the student's delete and the purge. The claim SQL floors it
#: at 30 too (20261114192918_account_purge.sql), so no caller can go lower.
GRACE_DAYS = 30

#: The author name a purged student's room messages carry.
TOMBSTONE_NAME = "Deleted user"

#: Storage buckets holding the student's own files (besides avatars, which
#: live in config.STORAGE_BUCKET): chat images (frontend Social.tsx) and
#: issue-report screenshots (services/storage_service.py::ISSUE_BUCKET).
CHAT_IMAGES_BUCKET = "chat-images"
ISSUE_BUCKET = storage_service.ISSUE_BUCKET

#: Deleted outright after the wipe: (table, column naming the student).
PURGE_DELETES: tuple[tuple[str, str], ...] = (
    ("room_reactions", "user_id"),
    ("room_activity", "user_id"),
    ("friendships", "user_id"),
    ("friendships", "friend_id"),
    ("friend_requests", "from_user_id"),
    ("friend_requests", "to_user_id"),
    ("feedback", "user_id"),
    ("issue_reports", "user_id"),
    ("user_cosmetics", "user_id"),
    ("user_roles", "user_id"),
    # Admin passkeys and their open ceremonies: credentials the wipe keeps; a
    # reopened stub must register its own.
    ("admin_passkeys", "user_id"),
    ("admin_passkey_challenges", "user_id"),
    # Sapling MCP grants (their tokens go by cascade) and open authorization
    # requests: credentials the wipe keeps. What Claude saved stays as the
    # student's own rows until the wipe above; mcp_connection_id on them is
    # nulled by the foreign key.
    ("mcp_auth_codes", "user_id"),
    ("mcp_connections", "user_id"),
    # The AI plan (tier + limit override): admin-set account configuration
    # the wipe keeps; a reopened stub starts on Free like any new account.
    ("user_ai_plans", "user_id"),
    # Launch promo card claims (/card). Deleting one never reopens a premium
    # slot: promo_cards.premium_claimed only counts up.
    ("promo_card_claims", "user_id"),
    ("user_settings", "user_id"),
    ("user_profiles", "user_id"),
    # The Terms / Privacy versions accepted at onboarding. The admin wipe keeps
    # them (account state); the purge does not, because the Privacy Policy does
    # not say consent records outlive the account, and a reopened stub
    # (services/auth/signin.py) must start without the old account's answers.
    ("legal_acceptances", "user_id"),
    ("newsletter_emails", "joined_user_id"),
)

#: Rows that name the account through a polymorphic column: (table,
#: discriminator column, id column), deleted where the discriminator is
#: `USER_KIND` and the id is the student's. They have no `user_id` column and
#: no foreign key, so the schema scans in the tests cannot see them; a CHECK
#: list admitting 'user' is how tests/test_account_purge.py finds each one.
#: The admin wipe keeps them (admin-set account configuration, like
#: user_roles). The purge does not: the stub is reopened as a FRESH account
#: by a later sign-in (services/auth/signin.py), which must not inherit the
#: old one's flag variants or token budget.
PURGE_SCOPED_DELETES: tuple[tuple[str, str, str], ...] = (
    ("feature_flag_targets", "target_type", "target_id"),
    ("llm_budgets", "scope", "subject"),
)
USER_KIND = "user"

#: Removed by dedicated steps: table -> how.
PURGED_BY_STEP: dict[str, str] = {
    "oauth_tokens": "account_credentials.remove_credentials (+ Google revoke)",
    "gradescope_credentials": "account_credentials.remove_credentials",
    "room_members": "rooms.leave_room per room (ownership handed on)",
    "course_chunk_contributors": "leftover rows of failed withdrawals",
}

#: What stands in for the student's email address in `admin_audit_log`.
PURGED_ADDRESS = "[purged]"

#: Rows the purge keeps but strips of personal content: table -> how.
PURGE_ANONYMIZES: dict[str, str] = {
    "room_messages": "tombstoned: text, image and author name cleared",
    "users": "stub: email, google_id cleared; purged_at set",
    "admin_audit_log": (
        "the student's email address in target_id / payload replaced by "
        "PURGED_ADDRESS; the action, its actor and its time stay"
    ),
}

#: Per-user tables whose rows the purge leaves as they are, with the reason.
KEPT_AFTER_PURGE: dict[str, str] = {
    "llm_usage": (
        "the billing record of model spend: ids, model, token counts and cost, "
        "never content"
    ),
    "events": (
        "telemetry without content (ids, counts, enums; free text only as a "
        "fingerprint); PostHog's copy was deleted at the student's own delete"
    ),
    "room_bans": "moderation record: a (room, user id) pair, no content",
    "checklist_budget_accounts": (
        "AI budget: the spend account and its over-budget trip; amounts only, never content"
    ),
    "checklist_budget_reservations": "AI budget: spend reserved against the account; amounts only",
}


class PurgeRefused(RuntimeError):
    """The account is not a self-deleted account past its grace period."""


class AccountPurgeIncomplete(RuntimeError):
    """A step failed; the sweeper retries the whole (idempotent) purge later."""


def purged_tables() -> frozenset[str]:
    """Every per-user table the purge empties of the student's rows."""
    return (account_wipe.wiped_tables() | frozenset(PURGED_BY_STEP)
            | frozenset(name for name, _ in PURGE_DELETES)
            | frozenset(name for name, _, _ in PURGE_SCOPED_DELETES))


def _parse_ts(value) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        ts = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)


def _due_account(user_id: str, now: datetime) -> dict:
    """The `users` row, if this account may be purged; else PurgeRefused."""
    rows = table("users").select("id,deleted_at,purged_at", filters={"id": f"eq.{user_id}"})
    if not rows:
        raise PurgeRefused(f"no account {user_id}")
    deleted_at = _parse_ts(rows[0].get("deleted_at"))
    if deleted_at is None or now - deleted_at < timedelta(days=GRACE_DAYS):
        raise PurgeRefused(f"{user_id} was not deleted more than {GRACE_DAYS} days ago")
    return rows[0]


def _delete_where(name: str, column: str, user_id: str) -> int:
    return len(table(name).delete(filters={column: f"eq.{user_id}"}) or [])


def _delete_overrides(user_id: str) -> dict[str, int]:
    """`PURGE_SCOPED_DELETES`, then both per-process caches (each admin write
    of these tables clears its own the same way)."""
    removed = {
        name: len(table(name).delete(
            filters={kind: f"eq.{USER_KIND}", column: f"eq.{user_id}"}) or [])
        for name, kind, column in PURGE_SCOPED_DELETES
    }
    if any(removed.values()):
        feature_flags.clear_feature_flags_cache()
        llm_budget.clear_llm_budget_cache(user_id)
    return removed


def _object_path(path: str) -> str | None:
    """`path` if it names an object inside the bucket, else None: no empty,
    `.` or `..` segment (so no leading or doubled slash) and no NUL."""
    if not path or "\x00" in path:
        return None
    return None if any(seg in ("", ".", "..") for seg in path.split("/")) else path


def _storage_path(ref: str | None, bucket: str) -> str | None:
    """The object path `ref` names in `bucket`: a Storage URL (public or not)
    of that bucket, or a bare object path. None for anything else.

    A URL's path is percent-decoded: supabase-js `getPublicUrl` runs it
    through `encodeURI`, so `a b.png` is stored as `a%20b.png` and only the
    decoded name is the object Storage holds. Validation runs AFTER decoding,
    so an encoded `..` or `/` cannot reach outside the folder it names."""
    if not isinstance(ref, str) or not ref.strip():
        return None
    for marker in (f"/storage/v1/object/public/{bucket}/", f"/storage/v1/object/{bucket}/"):
        if marker in ref:
            raw = ref.split(marker, 1)[1].split("?", 1)[0]
            try:
                return _object_path(unquote(raw, errors="strict"))
            except UnicodeDecodeError:
                return None
    return None if "://" in ref else _object_path(ref.strip().lstrip("/"))


def _leave_rooms(user_id: str) -> int:
    room_ids = [r["room_id"] for r in page_all(
        table("room_members"), "room_id", filters={"user_id": f"eq.{user_id}"}, order="room_id",
    )]
    for room_id in room_ids:
        try:
            rooms.leave_room(room_id, LeaveRoomBody(user_id=user_id))
        except (Forbidden, NotFound):
            pass  # already left (a concurrent leave, or an earlier pass)
    return len(room_ids)


def _tombstone_messages(user_id: str) -> int:
    rows = list(page_all(
        table("room_messages"), "id,room_id,user_name,image_url,is_deleted",
        filters={"user_id": f"eq.{user_id}"}, order="id",
    ))
    todo = [r for r in rows if not (r.get("is_deleted") and r.get("user_name") == TOMBSTONE_NAME
                                    and not r.get("image_url"))]
    # image_url is client-supplied, so only a file the student uploaded goes:
    # the frontend names it `<room>/<user id>-<ms>-<name>` (Social.tsx).
    images = [p for p in (_storage_path(r.get("image_url"), CHAT_IMAGES_BUCKET)
                          for r in todo if r.get("image_url"))
              if p and p.count("/") == 1 and p.split("/", 1)[1].startswith(f"{user_id}-")]
    # Files first: once image_url is cleared nothing names them any more.
    storage_service.delete_objects(CHAT_IMAGES_BUCKET, images)
    ids = [str(r["id"]) for r in todo]
    for i in range(0, len(ids), account_wipe._BATCH):
        table("room_messages").update(
            {"is_deleted": True, "text": None, "image_url": None, "user_name": TOMBSTONE_NAME},
            filters={"id": _in_list(ids[i : i + account_wipe._BATCH]), "user_id": f"eq.{user_id}"},
            prefer_return_minimal=True,
        )
    for room_id in dict.fromkeys(r["room_id"] for r in todo if r.get("room_id")):
        invalidate_summary(room_id)  # a cached summary may quote the student
    return len(ids)


def _delete_files(user_id: str) -> None:
    """The avatar and the issue-report screenshots, before the rows naming them go.

    The tutor screenshots are NOT here: the wipe this purge ran first deletes
    both their objects and their rows (account_wipe._delete_screenshot_files),
    because those rows are study data and the wipe takes them on its own.
    """
    storage_service.delete_objects(storage_service.STORAGE_BUCKET, storage_service.avatar_paths(user_id))
    # screenshot_urls is client-supplied too: only paths under the student's
    # own upload prefix (`<user id>/<uuid>.<ext>`, storage_service.upload_issue_screenshot) go.
    # `_storage_path` already refuses a `.`/`..`/empty segment, so the prefix
    # check cannot be climbed out of.
    shots = [
        p for r in page_all(table("issue_reports"), "id,screenshot_urls",
                            filters={"user_id": f"eq.{user_id}"}, order="id")
        for p in (_storage_path(u, ISSUE_BUCKET) for u in (r.get("screenshot_urls") or []))
        if p and p.startswith(f"{user_id}/")
    ]
    storage_service.delete_objects(ISSUE_BUCKET, shots)


def _drop_leftover_contributions(user_id: str) -> int:
    """Contributor rows a failed withdrawal left behind (the wipe's withdrawal
    already handled every document it deleted). The student's row goes; the
    chunk goes with it only when nobody else holds it — no other contributor
    and no live source document — so a classmate's shared chunk survives."""
    chunk_ids = [r["chunk_id"] for r in page_all(
        table("course_chunk_contributors"), "chunk_id",
        filters={"user_id": f"eq.{user_id}"}, order="chunk_id",
    )]
    if not chunk_ids:
        return 0
    _delete_keys("course_chunk_contributors", chunk_ids, key="chunk_id", owner=user_id)
    held: set[str] = set()
    for i in range(0, len(chunk_ids), account_wipe._BATCH):
        batch = _in_list(chunk_ids[i : i + account_wipe._BATCH])
        held.update(r["chunk_id"] for r in table("course_chunk_contributors").select(
            "chunk_id", filters={"chunk_id": batch}) or [])
        sources = table("course_chunk_sources").select("chunk_id,doc_id", filters={"chunk_id": batch}) or []
        docs = sorted({s["doc_id"] for s in sources if s.get("doc_id")})
        live = {d["id"] for d in (table("documents").select(
            "id", filters={"id": _in_list(docs), "deleted_at": "is.null"}) if docs else []) or []}
        held.update(s["chunk_id"] for s in sources if s.get("doc_id") in live)
    orphans = [c for c in chunk_ids if c not in held]
    for i in range(0, len(orphans), account_wipe._BATCH):
        table("course_chunks").delete(filters={
            "id": _in_list(orphans[i : i + account_wipe._BATCH]), "category": "neq.catalog",
        })
    return len(chunk_ids)


def _address(value) -> str | None:
    """`value` as the allowlist bodies normalise an address (stripped,
    lowercased), or None when it is not one."""
    if not isinstance(value, str) or "@" not in value:
        return None
    return value.strip().lower()


def _addresses(user_id: str) -> set[str]:
    """The student's email addresses: the account's own (🔒 `users.email`) and
    every waitlist spelling the account was joined from. Read before the
    purge deletes the waitlist rows and clears the account's."""
    found = [
        decrypt_if_present(r.get("email"), bind=bind("users", "email", user_id))
        for r in table("users").select("id,email", filters={"id": f"eq.{user_id}"}) or []
    ]
    found += [r.get("email") for r in page_all(
        table("newsletter_emails"), "id,email",
        filters={"joined_user_id": f"eq.{user_id}"}, order="id",
    )]
    return {a for a in map(_address, found) if a}


def _without_addresses(value, addresses: set[str]):
    """`value` (a target id, or a JSON payload at any depth) with every string
    that IS one of `addresses` replaced. Whole values only: a substring match
    could eat part of a classmate's longer address."""
    if isinstance(value, str):
        return PURGED_ADDRESS if _address(value) in addresses else value
    if isinstance(value, list):
        return [_without_addresses(v, addresses) for v in value]
    if isinstance(value, dict):
        return {k: _without_addresses(v, addresses) for k, v in value.items()}
    return value


def _scrub_audit_log(user_id: str) -> int:
    """Replace the student's email address wherever `admin_audit_log` holds
    it; returns the entries changed. The whole log is read (admin actions are
    few, and this runs once per purged account off the request path) rather
    than only today's allowlist actions, so an entry written by a later kind
    of admin action is covered too.

    A revoke lists the accounts its address was linked to
    (`payload.user_ids`), so an entry naming this account gives up its address
    even when the account's own can no longer be read."""
    addresses = _addresses(user_id)
    entries = list(page_all(table("admin_audit_log"), "id,target_id,payload", order="id"))
    for e in entries:
        payload = e.get("payload")
        if not isinstance(payload, dict):
            continue
        linked = payload.get("user_ids")
        if isinstance(linked, list) and user_id in linked:
            addresses.update(a for a in map(_address, (e.get("target_id"), payload.get("email"))) if a)
    if not addresses:
        return 0
    changed = 0
    for e in entries:
        patch = {
            column: clean for column in ("target_id", "payload")
            if (clean := _without_addresses(e.get(column), addresses)) != e.get(column)
        }
        if patch:
            table("admin_audit_log").update(
                patch, filters={"id": f"eq.{e['id']}"}, prefer_return_minimal=True)
            changed += 1
    return changed


def _stub_user(user_id: str, now: datetime) -> None:
    table("users").update(
        {"email": None, "google_id": None, "is_approved": False, "open_access_at": None,
         "onboarding_completed": False, "last_sign_in_at": None, "welcomed_at": None,
         "purged_at": now.isoformat(), "purge_claimed_at": None},
        filters={"id": f"eq.{user_id}", "purged_at": "is.null"},
        prefer_return_minimal=True,
    )


def purge_account(user_id: str, *, now: datetime | None = None) -> dict[str, int]:
    """Hard-delete `user_id`'s personal data (module docstring). Returns rows
    removed or anonymised per table (directly issued deletes; cascades are
    not counted). Raises `PurgeRefused` for an account that is missing, not
    deleted, or inside its grace period, and `AccountPurgeIncomplete` when a
    step failed (nothing is marked purged then)."""
    if not isinstance(user_id, str) or not user_id.strip():
        raise ValueError("purge_account needs a non-empty user_id")
    now = now or datetime.now(timezone.utc)
    account = _due_account(user_id, now)
    try:
        counts = account_wipe.wipe_account_data(user_id)
        account_credentials.revoke_google_tokens(account_credentials.remove_credentials(user_id))
        # Messages BEFORE leaving: leaving deletes a room the student was the
        # last member of, its messages cascade, and their image_url (the only
        # record of which chat-images files are the student's) goes with them.
        counts["room_messages"] = _tombstone_messages(user_id)
        counts["room_members"] = _leave_rooms(user_id)
        _delete_files(user_id)
        counts["course_chunk_contributors"] += _drop_leftover_contributions(user_id)
        # BEFORE the deletes: they remove the waitlist rows that spell the
        # student's address.
        counts["admin_audit_log"] = _scrub_audit_log(user_id)
        for name, column in PURGE_DELETES:
            counts[name] = counts.get(name, 0) + _delete_where(name, column, user_id)
        counts.update(_delete_overrides(user_id))
        # user_settings (the analytics opt-out) is gone: drop the cached answer.
        clear_analytics_consent_cache(user_id)
        _stub_user(user_id, now)
    except Exception as exc:
        raise AccountPurgeIncomplete(f"purge of {user_id} stopped: {type(exc).__name__}") from exc

    deleted_at = _parse_ts(account.get("deleted_at"))
    events_service.log_event(
        "account.purge", category="audit",
        payload={"outcome": "purged", "days_since_delete": (now - deleted_at).days if deleted_at else None,
                 "counts": {k: v for k, v in counts.items() if v}},
    )
    logger.info("[account-purge] purged one account: %s row(s)", sum(counts.values()))
    return counts
