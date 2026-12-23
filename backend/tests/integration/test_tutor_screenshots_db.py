"""A tutor screenshot's whole life, as the student, against real Supabase.

Every request runs under the student's own database role (db/scope.py), while
`tutor_screenshots` and `messages.image_ids` are server-only. A read or write
that is not marked service answers 404 here and nowhere else: the unit suite
fakes `table()`, so it stays green while the feature is dead.

Rows are read back with raw SQL and the object straight from Storage, never
through the code under test.
"""
import io
import json

import httpx
import pytest
from PIL import Image

from tests.integration.conftest import COURSE_CS, USER_ACTIVE

pytestmark = pytest.mark.integration

BUCKET = "tutor-screenshots"
LOOP = "/api/learn/loop"


@pytest.fixture
def bucket(db_conn):
    db_conn.execute(
        "INSERT INTO storage.buckets (id, name, public) VALUES (%s, %s, false) "
        "ON CONFLICT (id) DO NOTHING",
        (BUCKET, BUCKET),
    )


def _png() -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (40, 30), "white").save(out, format="PNG")
    return out.getvalue()


def _upload(client) -> str:
    r = client.post(
        f"{LOOP}/screenshot", data={"user_id": USER_ACTIVE},
        files={"file": ("shot.png", _png(), "image/png")},
    )
    assert r.status_code == 200, r.text
    return r.json()["id"]


def _row(db_conn, image_id: str) -> dict:
    return db_conn.execute(
        "SELECT storage_path, note, used_at, deleted_at FROM tutor_screenshots WHERE id = %s",
        (image_id,),
    ).fetchone()


def _stored(path: str) -> int:
    from db.connection import SUPABASE_KEY, SUPABASE_URL

    return httpx.get(
        f"{SUPABASE_URL}/storage/v1/object/{BUCKET}/{path}",
        headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"}, timeout=30.0,
    ).status_code


def _chat_with(client, image_id: str) -> str:
    """Open a just-ask chat on a message that carries the screenshot."""
    r = client.post(f"{LOOP}/start-session/stream", json={
        "user_id": USER_ACTIVE, "topic": "Recursion", "course_id": COURSE_CS,
        "origin": "just_ask", "message": "What did I get wrong?", "image_ids": [image_id],
    })
    assert r.status_code == 200, r.text
    events = [json.loads(ln[5:]) for ln in r.text.splitlines() if ln.startswith("data:")]
    assert not [e for e in events if e.get("type") == "error"], r.text
    found = [e.get("session_id") or (e.get("data") or {}).get("session_id") for e in events]
    session_id = next((s for s in found if s), None)
    assert session_id, r.text
    return session_id


def test_a_sent_screenshot_is_kept_read_back_and_gone_with_its_session(
    authed_client, other_user_client, db_conn, bucket,
):
    image_id = _upload(authed_client)
    path = _row(db_conn, image_id)["storage_path"]
    assert _stored(path) == 200

    mine = authed_client.get(f"{LOOP}/screenshot/{image_id}", params={"user_id": USER_ACTIVE})
    assert mine.status_code == 200 and mine.headers["content-type"] == "image/webp"

    session_id = _chat_with(authed_client, image_id)
    carried = db_conn.execute(
        "SELECT image_ids FROM messages WHERE session_id = %s AND role = 'user'", (session_id,),
    ).fetchall()
    assert [m["image_ids"] for m in carried] == [[image_id]]
    assert _row(db_conn, image_id)["used_at"] is not None

    # The next turn's history holds the record, not a silent gap.
    from services.tutor.messages import _load_message_history_sync

    assert "Deterministic screenshot record" in str(_load_message_history_sync(session_id))
    nxt = authed_client.post(f"{LOOP}/chat", json={
        "user_id": USER_ACTIVE, "session_id": session_id, "message": "And the last line?",
    })
    assert nxt.status_code == 200, nxt.text

    resumed = authed_client.get(f"/api/learn/sessions/{session_id}/resume")
    assert resumed.status_code == 200 and image_id in resumed.text

    gone = authed_client.delete(f"/api/learn/sessions/{session_id}", params={"user_id": USER_ACTIVE})
    assert gone.status_code == 200, gone.text
    assert _row(db_conn, image_id)["deleted_at"] is not None
    assert _stored(path) != 200, "the picture outlived the conversation it was sent in"


def test_remove_deletes_the_picture_and_only_for_its_owner(
    authed_client, other_user_client, db_conn, bucket,
):
    from tests.integration.conftest import USER_SECOND

    image_id = _upload(authed_client)
    path = _row(db_conn, image_id)["storage_path"]
    for method in ("GET", "DELETE"):
        r = other_user_client.request(
            method, f"{LOOP}/screenshot/{image_id}", params={"user_id": USER_SECOND})
        assert r.status_code == 404, f"{method}: {r.text}"
    assert _stored(path) == 200

    r = authed_client.delete(f"{LOOP}/screenshot/{image_id}", params={"user_id": USER_ACTIVE})
    assert r.status_code == 200, r.text
    assert _row(db_conn, image_id)["deleted_at"] is not None
    assert _stored(path) != 200


def test_the_storage_aggregate_counts_what_is_held(authed_client, db_conn, bucket):
    from db.connection import rpc

    before = rpc("tutor_screenshot_storage", {"p_top": 5})[0]
    _upload(authed_client)
    after = rpc("tutor_screenshot_storage", {"p_top": 5})[0]
    assert after["unsent_rows"] == before["unsent_rows"] + 1
    assert after["live_bytes"] > before["live_bytes"]
    assert after["top_users"][0]["user_id"] == USER_ACTIVE
