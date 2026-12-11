"""The 30-day purge of a self-deleted account: `services/account_purge.py`.

Driven against the same in-memory PostgREST as tests/test_account_wipe.py
(it honours the filters the module sends and models the FK cascades), with
the room cascades added. The REAL admin wipe, chunk withdrawal and
`rooms.leave_room` run against it; only the storage calls and the Google
revoke are recorders.
"""
import re
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

import pytest

from services import account_credentials as ac
from services import account_purge as ap
from services import account_wipe as aw
from services import check_item_service as cis
from services import chunk_visibility as cv
from services import events_service, storage_service
from services import social_cache_service
from services.encryption import bind, encrypt, encrypt_if_present
from services.social import rooms as social_rooms
from tests.test_account_wipe import (
    _MIGRATIONS, _STATEMENT, CASCADES, KEPT, WIPED, FakeDB, _seed_user, schema_user_id_columns,
)

U, OTHER = "user_purge", "user_stays"
NOW = datetime(2026, 11, 14, 12, 0, tzinfo=timezone.utc)
LONG_AGO = (NOW - timedelta(days=31)).isoformat()

ROOM_CASCADES = {
    "room_members": ("room_id", "rooms", "id"),
    "room_messages": ("room_id", "rooms", "id"),
    "room_activity": ("room_id", "rooms", "id"),
    "room_summaries": ("room_id", "rooms", "id"),
    "room_reactions": ("message_id", "room_messages", "id"),
}


class PurgeDB(FakeDB):
    def _cascade(self, name, gone):
        super()._cascade(name, gone)
        for child, (col, parent, pcol) in ROOM_CASCADES.items():
            if parent != name:
                continue
            keys = {r[pcol] for r in gone}
            dead = [r for r in self.rows.get(child, []) if r.get(col) in keys]
            if dead:
                self.rows[child] = [r for r in self.rows[child] if r not in dead]
                self._cascade(child, dead)


@pytest.fixture
def db(monkeypatch):
    fake = PurgeDB()
    for module in (aw, cv, cis, ap, ac, social_rooms, social_cache_service):
        monkeypatch.setattr(module, "table", fake.table)
    monkeypatch.setattr(aw, "rpc", fake.rpc)  # the wipe's learning_account_erase
    return fake


@pytest.fixture
def storage(monkeypatch):
    deleted: list[tuple[str, list[str]]] = []
    monkeypatch.setattr(storage_service, "delete_objects",
                        lambda bucket, paths: deleted.append((bucket, list(paths))))
    return deleted


@pytest.fixture
def revoked(monkeypatch):
    calls: list[list[str]] = []
    monkeypatch.setattr(ac, "revoke_google_tokens", lambda tokens: calls.append(list(tokens)))
    return calls


@pytest.fixture
def events(monkeypatch):
    logged: list[tuple[str, dict]] = []
    monkeypatch.setattr(events_service, "log_event", lambda t, **kw: logged.append((t, kw)))
    return logged


def _chat_url(path):
    return f"https://proj.supabase.co/storage/v1/object/public/{ap.CHAT_IMAGES_BUCKET}/{path}"


def _seed_account(db, uid, *, deleted_at=None):
    """Study data (the wipe's seed) plus everything the purge adds."""
    _seed_user(db, uid)
    (user,) = db.of("users", id=uid)
    user.update(email="enc-email", google_id=f"g-{uid}", is_approved=True,
                onboarding_completed=True, deleted_at=deleted_at, purged_at=None,
                last_sign_in_at="2026-10-01T00:00:00+00:00", welcomed_at="2026-09-01")
    # _seed_user added one row per KEPT table keyed by user_id; make the ones
    # the purge reads look real.
    db.of("oauth_tokens", user_id=uid)[0].update(
        access_token=encrypt(f"access-{uid}"), refresh_token=encrypt(f"refresh-{uid}"))
    db.of("issue_reports", user_id=uid)[0]["screenshot_urls"] = [f"{uid}/shot.png"]
    db.of("room_members", user_id=uid)[0].update(room_id=f"{uid}-room", joined_at="2026-01-01")
    db.add("rooms", id=f"{uid}-room", owner_id=uid, created_by=uid, updated_at=None)
    db.add("friend_requests", id=f"{uid}-fr", from_user_id=uid, to_user_id="someone")
    db.add("room_bans", room_id="elsewhere", user_id=uid, banned_by="mod")
    db.add("newsletter_emails", id=f"{uid}-nl", email=f"{uid}@bu.edu", joined_user_id=uid)
    _seed_audit(db, uid, f"{uid}@bu.edu")
    # Admin-set overrides that name the account through a polymorphic column.
    db.add("feature_flag_targets", flag_key="study_guides", target_type="user", target_id=uid, variant="on")
    db.add("llm_budgets", scope="user", subject=uid, daily_token_limit=5_000_000)


def _seed_audit(db, uid, email):
    """What services/admin/allowlist.py logs about one address, plus an
    account-tools row that names the account by id."""
    def entry(n, action, target_type, target_id, payload):
        db.add("admin_audit_log", id=f"{uid}-au{n}", actor_id="admin", action=action,
               target_type=target_type, target_id=target_id, payload=payload,
               created_at=f"2026-10-0{n}T00:00:00+00:00")

    entry(1, "allowlist.approve", "allowlist", email, {"email": email})
    entry(2, "allowlist.approve_bulk", "allowlist", None,
          {"count": 2, "emails": [email, "someone.else@bu.edu"]})
    entry(3, "allowlist.revoke", "allowlist", email, {"email": email, "user_ids": [uid]})
    entry(4, "account.wipe", "user", uid, {"outcome": "ok", "wiped": {"notes": 1}})


def _audit(db, uid):
    return sorted((r for r in db.rows["admin_audit_log"] if str(r.get("id", "")).startswith(f"{uid}-au")),
                  key=lambda r: r["id"])


def _seed_room(db):
    """A room U owns and OTHER is in; U's messages, one OTHER replied to."""
    db.add("rooms", id="r1", owner_id=U, created_by=U, updated_at=None)
    db.add("room_members", room_id="r1", user_id=U, joined_at="2026-01-01")
    db.add("room_members", room_id="r1", user_id=OTHER, joined_at="2026-01-02")
    db.add("room_messages", id="m1", room_id="r1", user_id=U, user_name="Ada Lovelace",
           text="enc-hello", image_url=_chat_url(f"r1/{U}-1-pic.png"), is_deleted=False)
    db.add("room_messages", id="m2", room_id="r1", user_id=OTHER, user_name="Grace",
           text="enc-reply", image_url=None, is_deleted=False, reply_to_id="m1")
    db.add("room_reactions", id="x1", message_id="m2", user_id=U, emoji="+1")
    db.add("room_reactions", id="x2", message_id="m1", user_id=OTHER, emoji="+1")
    db.add("room_activity", id="a1", room_id="r1", user_id=U)
    db.add("room_activity", id="a2", room_id="r1", user_id=OTHER)
    db.add("room_summaries", room_id="r1", summary="enc-sum", member_hash="h")
    # A room only U is in: deleted when U leaves.
    db.add("rooms", id="r2", owner_id=U, created_by=U, updated_at=None)
    db.add("room_members", room_id="r2", user_id=U, joined_at="2026-01-01")


# ── who may be purged ───────────────────────────────────────────────────────


@pytest.mark.parametrize("deleted_at", [None, (NOW - timedelta(days=29)).isoformat(),
                                        (NOW - timedelta(days=30, seconds=-60)).isoformat()])
def test_refuses_an_account_not_deleted_more_than_30_days_ago(db, storage, deleted_at):
    _seed_account(db, U, deleted_at=deleted_at)

    with pytest.raises(ap.PurgeRefused):
        ap.purge_account(U, now=NOW)

    assert db.ops("delete") == [] and db.ops("update") == []
    assert storage == []


def test_refuses_a_missing_account_and_a_blank_id(db):
    with pytest.raises(ap.PurgeRefused):
        ap.purge_account("user_nobody", now=NOW)
    with pytest.raises(ValueError):
        ap.purge_account("  ", now=NOW)


# ── what goes, what stays ───────────────────────────────────────────────────


def test_purges_the_account_and_leaves_another_users_data(db, storage, revoked, events):
    _seed_account(db, U, deleted_at=LONG_AGO)
    _seed_account(db, OTHER)
    _seed_room(db)

    counts = ap.purge_account(U, now=NOW)

    # Study data (the wipe) and every purged table hold nothing of U's.
    for name in WIPED:
        assert db.of(name, user_id=U) == [], name
    for name, column in ap.PURGE_DELETES:
        assert not [r for r in db.rows.get(name, []) if r.get(column) == U], name
    for name in ("oauth_tokens", "gradescope_credentials", "room_members",
                 "course_chunk_contributors"):
        assert db.of(name, user_id=U) == [], name
    # The neighbour is untouched, everywhere.
    for name in (*WIPED, *KEPT):
        assert db.of(name, user_id=OTHER) or db.of(name, id=OTHER), name
    assert db.of("newsletter_emails", joined_user_id=OTHER)
    assert db.of("friend_requests", from_user_id=OTHER)
    # Kept on purpose: billing, telemetry, moderation.
    for name in ap.KEPT_AFTER_PURGE:
        assert db.of(name, user_id=U), name
    assert counts["user_profiles"] == 1 and counts["newsletter_emails"] == 1
    # Owner decision (#879): the reports and the tutor-call counts are erased,
    # and A23: no check item drafted from the student's uploads stays in the
    # class pool; a classmate's does.
    for name in ("check_item_reports", "ai_tutor_daily_calls"):
        assert db.of(name, user_id=U) == [] and db.of(name, user_id=OTHER), name
    assert counts["check_item_reports"] == 1 and counts["ai_tutor_daily_calls"] == 1
    assert counts["check_items"] == 1
    assert [r["id"] for r in db.rows["check_items"]] == [f"{OTHER}-ci0"]


def test_the_purge_drops_the_cached_analytics_consent(db, storage, revoked, events, monkeypatch):
    """The purge deletes user_settings (the opt-out the consent check reads),
    so like every mutator of it, it drops the cached answer (CLAUDE.md)."""
    _seed_account(db, U, deleted_at=LONG_AGO)
    cleared: list[str] = []
    monkeypatch.setattr(ap, "clear_analytics_consent_cache", cleared.append)

    ap.purge_account(U, now=NOW)

    assert cleared == [U]
    assert not db.of("user_settings", user_id=U)


def test_the_users_row_becomes_an_anonymised_stub(db, storage, revoked, events):
    _seed_account(db, U, deleted_at=LONG_AGO)

    ap.purge_account(U, now=NOW)

    (stub,) = db.of("users", id=U)
    assert stub["email"] is None and stub["google_id"] is None
    assert stub["is_approved"] is False and stub["onboarding_completed"] is False
    assert stub["last_sign_in_at"] is None and stub["welcomed_at"] is None
    assert stub["purged_at"] == NOW.isoformat()
    assert stub["deleted_at"] == LONG_AGO
    assert stub["total_xp"] == 0  # the wipe's counter reset


def test_room_messages_are_tombstoned_and_rooms_stay_coherent(db, storage, revoked, events):
    _seed_account(db, U, deleted_at=LONG_AGO)
    _seed_account(db, OTHER)
    _seed_room(db)

    counts = ap.purge_account(U, now=NOW)

    (mine,) = db.of("room_messages", id="m1")
    assert mine["is_deleted"] is True and mine["text"] is None and mine["image_url"] is None
    assert mine["user_name"] == ap.TOMBSTONE_NAME and mine["user_id"] == U
    (theirs,) = db.of("room_messages", id="m2")
    assert theirs["text"] == "enc-reply" and theirs["reply_to_id"] == "m1"  # thread intact
    assert db.of("room_reactions", id="x2") and not db.of("room_reactions", user_id=U)
    assert db.of("room_activity", id="a2") and not db.of("room_activity", user_id=U)
    # U left: ownership passed to the remaining member; the empty room is gone.
    (room,) = db.of("rooms", id="r1")
    assert room["owner_id"] == OTHER and room["created_by"] == U
    assert db.of("rooms", id="r2") == []
    assert db.of("room_summaries", room_id="r1") == []  # may have quoted U
    assert counts["room_members"] == 3 and counts["room_messages"] == 1
    assert (ap.CHAT_IMAGES_BUCKET, [f"r1/{U}-1-pic.png"]) in storage


def test_photos_in_a_room_the_student_was_last_in_are_deleted(db, storage, revoked, events):
    """Leaving deletes a room whose last member the student was, and its
    messages cascade with it: the image paths must be collected first, or the
    photos stay in the public bucket with nothing left naming them."""
    _seed_account(db, U, deleted_at=LONG_AGO)
    db.add("rooms", id="solo", owner_id=U, created_by=U, updated_at=None)
    db.add("room_members", room_id="solo", user_id=U, joined_at="2026-01-01")
    db.add("room_messages", id="ms", room_id="solo", user_id=U, user_name="Ada",
           text="enc", image_url=_chat_url(f"solo/{U}-7-pic.png"), is_deleted=False)

    ap.purge_account(U, now=NOW)

    assert db.of("rooms", id="solo") == []  # the room went with the student
    sent = [p for bucket, paths in storage if bucket == ap.CHAT_IMAGES_BUCKET for p in paths]
    assert f"solo/{U}-7-pic.png" in sent


def test_files_and_the_google_grant_go(db, storage, revoked, events):
    _seed_account(db, U, deleted_at=LONG_AGO)

    ap.purge_account(U, now=NOW)

    assert (storage_service.STORAGE_BUCKET, storage_service.avatar_paths(U)) in storage
    assert (ap.ISSUE_BUCKET, [f"{U}/shot.png"]) in storage
    assert revoked == [[f"refresh-{U}", f"access-{U}"]]


def test_client_supplied_references_to_someone_elses_files_are_left_alone(
    db, storage, revoked, events,
):
    """image_url and screenshot_urls come from the request body: a student who
    pointed them at a classmate's file must not get it deleted by the purge."""
    _seed_account(db, U, deleted_at=LONG_AGO)
    db.of("issue_reports", user_id=U)[0]["screenshot_urls"] = [
        f"{OTHER}/theirs.png", f"{U}/../{OTHER}/x.png", f"{U}/mine.png"]
    db.add("rooms", id="r9", owner_id=OTHER, created_by=OTHER, updated_at=None)
    db.add("room_messages", id="m9", room_id="r9", user_id=U, user_name="Ada",
           text="enc", image_url=_chat_url(f"r9/{OTHER}-5-pic.png"), is_deleted=False)

    ap.purge_account(U, now=NOW)

    assert (ap.ISSUE_BUCKET, [f"{U}/mine.png"]) in storage
    assert (ap.CHAT_IMAGES_BUCKET, []) in storage
    assert db.of("room_messages", id="m9")[0]["image_url"] is None  # the reference goes


def test_a_screenshot_whose_name_merely_contains_dots_is_deleted(db, storage, revoked, events):
    """Only a `..` SEGMENT escapes the student's folder (`_object_path`
    refuses it); `a..b.png` is an ordinary file name and must go."""
    _seed_account(db, U, deleted_at=LONG_AGO)
    db.of("issue_reports", user_id=U)[0]["screenshot_urls"] = [
        f"{U}/a..b.png", f"{U}/../{OTHER}/x.png", f"{U}/..", f"{U}/sub/../x.png"]

    ap.purge_account(U, now=NOW)

    assert (ap.ISSUE_BUCKET, [f"{U}/a..b.png"]) in storage


def _encode_uri(path):
    """What supabase-js getPublicUrl does to the object path (encodeURI)."""
    return quote(path, safe=";,/?:@&=+$-_.!~*'()#")


@pytest.mark.parametrize("name", [
    "Screenshot 2026-11-14 at 3.04.12 PM.png",
    "naïve café 写真.png",
    "100% done+final.png",
])
def test_a_public_url_names_the_decoded_object(name):
    path = f"r1/{U}-1-{name}"
    url = _chat_url(_encode_uri(path))
    assert url != _chat_url(path)  # the stored URL really is encoded

    assert ap._storage_path(url, ap.CHAT_IMAGES_BUCKET) == path


@pytest.mark.parametrize("ref", [
    _chat_url(f"r1/%2E%2E/{OTHER}-1-pic.png"),
    _chat_url(f"r1/..%2F{OTHER}-1-pic.png"),
    _chat_url(f"%2Fr1/{U}-1-pic.png"),
    _chat_url(f"r1//{U}-1-pic.png"),
    _chat_url(f"r1/{U}-1-pic%00.png"),
    _chat_url(f"r1/{U}-1-%FF.png"),  # not UTF-8
])
def test_a_url_that_decodes_out_of_its_folder_names_nothing(ref):
    assert ap._storage_path(ref, ap.CHAT_IMAGES_BUCKET) is None


def test_an_encoded_chat_image_is_deleted_by_its_real_name(db, storage, revoked, events):
    _seed_account(db, U, deleted_at=LONG_AGO)
    path = f"r9/{U}-3-Screenshot 2026-11-14 at 3.04.12 PM.png"
    db.add("rooms", id="r9", owner_id=OTHER, created_by=OTHER, updated_at=None)
    db.add("room_messages", id="m9", room_id="r9", user_id=U, user_name="Ada",
           text="enc", image_url=_chat_url(_encode_uri(path)), is_deleted=False)

    ap.purge_account(U, now=NOW)

    assert (ap.CHAT_IMAGES_BUCKET, [path]) in storage


def test_storage_bulk_delete_sends_the_paths_and_raises_on_failure(monkeypatch):
    from unittest.mock import MagicMock

    sent = []
    answers = [MagicMock(status_code=200), MagicMock(status_code=500)]

    def request(method, url, json=None, **kw):
        sent.append((method, url.rsplit("/", 1)[1], json))
        return answers.pop(0)

    monkeypatch.setattr(storage_service.httpx, "request", request)
    storage_service.delete_objects("chat-images", ["r1/a.png"])
    with pytest.raises(RuntimeError, match="status 500"):
        storage_service.delete_objects("chat-images", ["r1/b.png"])
    storage_service.delete_objects("chat-images", [])  # nothing to do: no call

    assert sent == [("DELETE", "chat-images", {"prefixes": ["r1/a.png"]}),
                    ("DELETE", "chat-images", {"prefixes": ["r1/b.png"]})]
    assert storage_service.avatar_paths("u1") == [
        "avatars/u1/avatar.jpg", "avatars/u1/avatar.png",
        "avatars/u1/avatar.webp", "avatars/u1/avatar.gif"]


def test_the_issue_bucket_is_the_one_screenshots_upload_to(monkeypatch):
    """Purge deletes from ap.ISSUE_BUCKET; the upload must PUT into that same
    bucket, or a purged account's screenshots stay behind in Storage. Read off
    the URL the upload really sends, not off a shared constant."""
    import asyncio
    import httpx

    sent: list[str] = []

    class _Client:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def put(self, url, **kw):
            sent.append(url)
            return httpx.Response(200, request=httpx.Request("PUT", url))

    monkeypatch.setattr(storage_service.httpx, "AsyncClient", _Client)
    path = asyncio.run(storage_service.upload_issue_screenshot("user_1", b"x", "image/png"))
    assert len(sent) == 1
    assert sent[0].endswith(f"/storage/v1/object/{ap.ISSUE_BUCKET}/{path}")


def test_a_classmates_shared_chunk_survives(db, storage, revoked, events):
    _seed_account(db, U, deleted_at=LONG_AGO)
    db.add("user_settings", user_id=OTHER, share_class_context=True)
    db.add("documents", id="mine", user_id=U, deleted_at=None)
    db.add("documents", id="theirs", user_id=OTHER, deleted_at=None)
    db.add("course_chunks", id="joint", doc_id="mine", uploader_id=U,
           visibility="shared", category="lecture_notes")
    for d in ("mine", "theirs"):
        db.add("course_chunk_sources", chunk_id="joint", doc_id=d)
    for u in (U, OTHER):
        db.add("course_chunk_contributors", chunk_id="joint", user_id=u)
    # A failed withdrawal's leftovers: a chunk only U held (its document long
    # gone), and a co-owned one still produced by OTHER's live document.
    db.add("course_chunks", id="solo", doc_id="gone", uploader_id=U,
           visibility="shared", category="lecture_notes")
    db.add("course_chunk_contributors", chunk_id="solo", user_id=U)
    db.add("course_chunks", id="held", doc_id="gone2", uploader_id=OTHER,
           visibility="shared", category="lecture_notes")
    db.add("course_chunk_sources", chunk_id="held", doc_id="theirs")
    db.add("course_chunk_contributors", chunk_id="held", user_id=U)

    ap.purge_account(U, now=NOW)

    ids = sorted(r["id"] for r in db.rows["course_chunks"])
    assert "joint" in ids and "held" in ids and "solo" not in ids
    assert db.of("course_chunk_contributors", user_id=U) == []
    assert db.of("course_chunk_contributors", chunk_id="joint", user_id=OTHER)
    assert db.of("documents", id="theirs")


# ── the admin audit log: the entry stays, the address goes ─────────────────


def test_the_students_address_leaves_the_admin_audit_log_and_the_entries_stay(
    db, storage, revoked, events,
):
    """services/admin/allowlist.py logs the address an admin approved or
    revoked in `target_id` and `payload`: columns no `user_id` scan sees."""
    _seed_account(db, U, deleted_at=LONG_AGO)
    _seed_account(db, OTHER)
    before = [dict(r) for r in _audit(db, U)]
    others = [dict(r) for r in _audit(db, OTHER)]

    counts = ap.purge_account(U, now=NOW)

    approve, bulk, revoke, wipe = _audit(db, U)
    assert (approve["target_id"], approve["payload"]) == (ap.PURGED_ADDRESS, {"email": ap.PURGED_ADDRESS})
    # A bulk approval keeps its size and everyone else's address.
    assert bulk["payload"] == {"count": 2, "emails": [ap.PURGED_ADDRESS, "someone.else@bu.edu"]}
    assert (revoke["target_id"], revoke["payload"]) == (
        ap.PURGED_ADDRESS, {"email": ap.PURGED_ADDRESS, "user_ids": [U]})
    # Who did what, and when, is the audit record: untouched. So is a row that
    # names the account by id only (the stub keeps the id).
    for was, now in zip(before, _audit(db, U), strict=True):
        assert {k: now[k] for k in ("id", "actor_id", "action", "target_type", "created_at")} == \
               {k: was[k] for k in ("id", "actor_id", "action", "target_type", "created_at")}
    assert wipe == before[3]
    assert _audit(db, OTHER) == others
    assert counts["admin_audit_log"] == 3


def test_the_address_is_matched_whatever_its_case_and_wherever_it_is_stored(
    db, storage, revoked, events,
):
    """The audit entries hold the normalised (lowercased) address; the account
    and the waitlist hold it as Google and the student typed it."""
    _seed_account(db, U, deleted_at=LONG_AGO)
    db.of("users", id=U)[0]["email"] = encrypt_if_present("Ada.L@BU.edu", bind=bind("users", "email", U))
    db.of("newsletter_emails", joined_user_id=U)[0]["email"] = " Old.Address@bu.edu "
    _seed_audit(db, "case", "ada.l@bu.edu")
    db.add("admin_audit_log", id="case-au9", actor_id="admin", action="allowlist.approve",
           target_type="allowlist", target_id="old.address@bu.edu", payload={"email": "old.address@bu.edu"})

    ap.purge_account(U, now=NOW)

    held = repr(db.rows["admin_audit_log"]).lower()
    assert "ada.l@bu.edu" not in held and "old.address@bu.edu" not in held
    assert "someone.else@bu.edu" in held


def test_a_revoke_that_names_the_account_gives_up_an_address_nothing_else_remembers(
    db, storage, revoked, events,
):
    """A revoke lists the accounts its address was linked to. That is enough to
    know the address is the student's, even when the account's own email can
    no longer be read and the waitlist row is already gone."""
    _seed_account(db, U, deleted_at=LONG_AGO)
    db.of("users", id=U)[0]["email"] = None
    db.rows["newsletter_emails"] = []

    ap.purge_account(U, now=NOW)

    assert f"{U}@bu.edu" not in repr(db.rows["admin_audit_log"])
    assert [r["target_id"] for r in _audit(db, U)[:3]] == [ap.PURGED_ADDRESS, None, ap.PURGED_ADDRESS]


def test_no_table_holds_the_students_address_after_the_purge(db, storage, revoked, events):
    """The class of leak: a personal value in a column that is not `user_id`.
    Whatever the purge keeps, it keeps without the address."""
    _seed_account(db, U, deleted_at=LONG_AGO)
    _seed_account(db, OTHER)
    _seed_room(db)
    db.of("users", id=U)[0]["email"] = encrypt_if_present(f"{U}@bu.edu", bind=bind("users", "email", U))

    ap.purge_account(U, now=NOW)

    holding = sorted(name for name, rows in db.rows.items() if f"{U}@bu.edu" in repr(rows).lower())
    assert holding == []
    assert f"{OTHER}@bu.edu" in repr(db.rows["admin_audit_log"])


# ── admin-set overrides that name the account ──────────────────────────────


def test_flag_overrides_and_the_token_budget_for_the_account_are_removed(
    db, storage, revoked, events, monkeypatch,
):
    """A reopened stub (services/auth/signin.py) is a fresh account: it must
    not come back with the old one's flag variants or model budget."""
    _seed_account(db, U, deleted_at=LONG_AGO)
    _seed_account(db, OTHER)
    # Same id text under another discriminator: not this account's.
    db.add("feature_flag_targets", flag_key="study_guides", target_type="role", target_id=U, variant="on")
    db.add("llm_budgets", scope="role", subject=U, daily_token_limit=1)
    db.add("llm_budgets", scope="default", subject="", daily_token_limit=2_000_000)
    cleared: list[str] = []
    monkeypatch.setattr(ap.feature_flags, "clear_feature_flags_cache", lambda: cleared.append("flags"))
    monkeypatch.setattr(ap.llm_budget, "clear_llm_budget_cache", lambda uid=None: cleared.append(f"budget:{uid}"))

    counts = ap.purge_account(U, now=NOW)

    assert db.of("feature_flag_targets", target_type="user", target_id=U) == []
    assert db.of("llm_budgets", scope="user", subject=U) == []
    assert (counts["feature_flag_targets"], counts["llm_budgets"]) == (1, 1)
    assert db.of("feature_flag_targets", target_type="user", target_id=OTHER)
    assert db.of("feature_flag_targets", target_type="role", target_id=U)
    assert db.of("llm_budgets", scope="user", subject=OTHER)
    assert db.of("llm_budgets", scope="role", subject=U) and db.of("llm_budgets", scope="default")
    # Both stores are cached per process; the next read must not serve the old rows.
    assert cleared == ["flags", f"budget:{U}"]


def test_the_admin_wipe_keeps_the_overrides(db):
    """Like roles, they are admin-set account configuration, not study data."""
    _seed_account(db, U)

    aw.wipe_account_data(U)

    assert db.of("feature_flag_targets", target_id=U) and db.of("llm_budgets", subject=U)


# ── re-runs and failures ────────────────────────────────────────────────────


def test_a_second_purge_changes_nothing(db, storage, revoked, events):
    _seed_account(db, U, deleted_at=LONG_AGO)
    _seed_account(db, OTHER)
    _seed_room(db)
    ap.purge_account(U, now=NOW)
    before = {name: [dict(r) for r in rows] for name, rows in db.rows.items()}

    again = ap.purge_account(U, now=NOW + timedelta(days=1))

    assert set(again.values()) == {0}
    assert db.rows == before  # purged_at kept its first value too


def test_a_failed_step_raises_incomplete_and_leaves_the_account_unpurged(
    db, storage, revoked, events, monkeypatch,
):
    _seed_account(db, U, deleted_at=LONG_AGO)

    def boom(bucket, paths):
        raise RuntimeError("storage down")

    monkeypatch.setattr(storage_service, "delete_objects", boom)
    with pytest.raises(ap.AccountPurgeIncomplete):
        ap.purge_account(U, now=NOW)

    assert db.of("users", id=U)[0]["purged_at"] is None  # retried on a later pass
    assert events == []


def test_the_audit_event_carries_counts_and_no_personal_content(db, storage, revoked, events):
    _seed_account(db, U, deleted_at=LONG_AGO)

    ap.purge_account(U, now=NOW)

    ((event_type, kw),) = events
    assert event_type == "account.purge" and event_type in events_service.EVENT_TAXONOMY
    assert kw["category"] == "audit" and kw.get("user_id") is None
    payload = kw["payload"]
    assert payload["outcome"] == "purged" and payload["days_since_delete"] == 31
    assert all(isinstance(v, int) for v in payload["counts"].values())
    assert U not in repr(kw)


# ── the table lists agree with the schema ───────────────────────────────────


def test_every_table_the_wipe_keeps_is_purged_anonymised_or_kept_for_a_reason():
    purged = ap.purged_tables()
    unaccounted = sorted(set(aw.KEPT_PER_USER) - purged - set(ap.PURGE_ANONYMIZES)
                         - set(ap.KEPT_AFTER_PURGE))
    assert not unaccounted, (
        f"the admin wipe keeps {unaccounted} and the purge neither removes, anonymises "
        "nor keeps them for a stated reason (services/account_purge.py)"
    )
    assert not set(ap.KEPT_AFTER_PURGE) & purged
    assert not set(ap.PURGE_ANONYMIZES) & purged
    assert all(r.strip() for r in (*ap.KEPT_AFTER_PURGE.values(), *ap.PURGE_ANONYMIZES.values()))


def test_every_user_id_table_is_covered_by_the_purge():
    user_tables = {t for t, has in schema_user_id_columns().items() if has}
    covered = ap.purged_tables() | set(ap.PURGE_ANONYMIZES) | set(ap.KEPT_AFTER_PURGE)
    assert not sorted(user_tables - covered)
    stale = sorted(set(ap.KEPT_AFTER_PURGE) - user_tables)
    assert not stale, f"KEPT_AFTER_PURGE names tables with no user_id column: {stale}"


def schema_user_discriminators() -> set[tuple[str, str]]:
    """(table, column) of every CHECK list in the migrations that admits the
    value 'user': a discriminator beside a polymorphic id column, which names
    a student without a `user_id` column or a foreign key."""
    found: dict[str, set[str]] = {}
    in_list = re.compile(r"\b(\w+)\s+IN\s*\(([^()]*)\)", re.I)
    for path in sorted(_MIGRATIONS.glob("*.sql")):
        sql = re.sub(r"--[^\n]*", "", path.read_text(encoding="utf-8"))
        for m in _STATEMENT.finditer(sql):
            if m.group("drop") is not None:
                for name in m.group("drop").split(","):
                    found.pop(name.strip().strip('"').removeprefix("public.").lower(), None)
                continue
            name = (m.group("create") or m.group("altered")).lower()
            body = m.group("body") if m.group("create") else m.group("alter")
            columns = {c.lower() for c, values in in_list.findall(body)
                       if "'user'" in re.sub(r"\s+", "", values).split(",")}
            if m.group("create"):
                found[name] = columns
            elif columns:
                found.setdefault(name, set()).update(columns)
    return {(t, c) for t, columns in found.items() for c in columns}


def test_every_polymorphic_reference_to_a_user_is_removed_by_the_purge():
    """`feature_flag_targets (target_type, target_id)` and `llm_budgets
    (scope, subject)` name an account with no `user_id` column, so the scans
    above cannot see them. Any table that grows such a pair must be handled."""
    in_schema = schema_user_discriminators()
    assert ("feature_flag_targets", "target_type") in in_schema  # the scan works
    handled = {(name, kind) for name, kind, _id in ap.PURGE_SCOPED_DELETES}
    assert in_schema == handled, (
        "a CHECK list admitting 'user' marks a polymorphic reference to an account; "
        "services/account_purge.py::PURGE_SCOPED_DELETES must delete its rows "
        f"(schema: {sorted(in_schema)}, purge: {sorted(handled)})"
    )
    assert {name for name, _k, _i in ap.PURGE_SCOPED_DELETES} <= ap.purged_tables()


def test_cascades_the_fake_models_are_the_wipes():
    # The purge leans on the wipe's documented cascades; keep the fakes aligned.
    # A fake cascade into a table the wipe also deletes directly (the loop's
    # learner_state / misconceptions, which cascade from graph_nodes too) is
    # a belt, not a dependency.
    assert {
        c for c in CASCADES if not c.startswith("course_chunk") and c not in aw.WIPED_DIRECTLY
    } <= set(aw.WIPED_BY_CASCADE)


# ── sign-in after the purge ─────────────────────────────────────────────────


def _sign_in(monkeypatch, users_select):
    from unittest.mock import MagicMock

    from services.auth import signin
    from tests.split_patches import set_auth_table

    mocks: dict[str, MagicMock] = {}

    def factory(name):
        if name not in mocks:
            m = MagicMock()
            m.select.side_effect = users_select if name == "users" else (lambda *a, **k: [])
            mocks[name] = m
        return mocks[name]

    set_auth_table(monkeypatch, factory)
    monkeypatch.setattr(signin, "_waitlist_entry",
                        lambda email: {"id": "w1", "approved_at": "2026-01-01", "joined_at": None})
    monkeypatch.setattr(signin, "_mark_waitlist_joined", lambda *a: None)
    creds = MagicMock(token="tok", refresh_token=None, expiry=None)
    result = signin.record_google_sign_in(
        email="a@bu.edu", google_id="42", name="A B", first_name="A", last_name="B",
        avatar_url="", creds=creds, local_auto_approve=False,
    )
    return result, mocks


def test_a_purged_stub_is_reopened_as_a_fresh_account(monkeypatch):
    def users_select(columns, filters=None, **_):
        if "google_id" in (filters or {}):
            return []  # the stub's google_id was cleared
        return [{"purged_at": "2026-11-01T00:00:00+00:00"}]

    result, mocks = _sign_in(monkeypatch, users_select)

    assert (result.outcome, result.user_id) == ("approved", "user_42")
    row = mocks["users"].upsert.call_args.args[0]
    assert row["id"] == "user_42" and row["google_id"] == "42"
    assert row["deleted_at"] is None and row["purged_at"] is None


def test_a_new_account_without_a_stub_writes_no_purge_columns(monkeypatch):
    result, mocks = _sign_in(monkeypatch, lambda *a, **k: [])

    assert result.outcome == "approved"
    row = mocks["users"].upsert.call_args.args[0]
    assert "deleted_at" not in row and "purged_at" not in row


def test_an_account_pending_deletion_is_still_refused(monkeypatch):
    def users_select(columns, filters=None, **_):
        return [{"id": "user_42", "is_approved": True, "deleted_at": LONG_AGO}]

    result, mocks = _sign_in(monkeypatch, users_select)

    assert result.outcome == "account_deleted"
    assert not mocks["users"].upsert.called and not mocks["users"].update.called
