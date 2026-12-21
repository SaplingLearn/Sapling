"""Email routes and triggers: the public unsubscribe page, the admin email API
(/api/admin/email/*), bulk allowlist approval, the allowlist `invite_status`
join, and the waitlist-signup / allowlist-approve triggers.

Hermetic: every `table()` is a per-module fake, and `send_email` is replaced
with a recorder wherever a route only has to ENQUEUE (TestClient runs
background tasks after the response, so the recorder sees them).
"""
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

import config
from main import app
from tests.split_patches import ADMIN_MODULES, patch_admin, setattr_in
from routes import admin_email
from services.mail import service as email_service
from services.encryption import encrypt
from tests.split_patches import set_auth_table

client = TestClient(app)

SECRET = "s" * 40


@pytest.fixture(autouse=True)
def _secret(monkeypatch):
    monkeypatch.setattr(config, "SESSION_SECRET", SECRET)
    monkeypatch.setattr(config, "FRONTEND_URL", "https://sapling.example")


def _factory():
    made: dict = {}

    def factory(name):
        if name not in made:
            m = MagicMock(name=f"table:{name}")
            m.select.return_value = []
            m.select_with_count.return_value = ([], 0)
            m.update.return_value = []
            m.upsert.return_value = []
            m.insert.return_value = []
            made[name] = m
        return made[name]

    return factory, made


def _paged(rows):
    return (rows, len(rows))


@pytest.fixture
def sent(monkeypatch):
    """Record every send_email call instead of running it."""
    rec = MagicMock(name="send_email", return_value="skipped")
    monkeypatch.setattr(email_service, "send_email", rec)
    return rec


def _h(email):
    return email_service.recipient_hash(email)


# ── Public unsubscribe ──────────────────────────────────────────────────────


@pytest.fixture
def unsub_tables(monkeypatch):
    factory, made = _factory()
    monkeypatch.setattr(email_service, "table", factory)
    factory("email_suppressions")
    factory("email_alert_suppressions")
    return made


def test_unsubscribe_get_renders_a_form_and_writes_nothing(unsub_tables):
    token = email_service.unsubscribe_token("a@bu.edu")
    r = client.get(f"/api/email/unsubscribe?t={token}")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/html")
    assert '<form method="post"' in r.text
    assert f'action="/api/email/unsubscribe?t={token}"' in r.text
    assert r.headers["cache-control"] == "no-store"
    unsub_tables["email_suppressions"].upsert.assert_not_called()


@pytest.mark.parametrize("method,query", [("get", "?t={token}"), ("post", "?t={token}"),
                                          ("get", "?t=abc")])
def test_unsubscribe_pages_cannot_be_framed(unsub_tables, method, query):
    """The confirm page is a one-button form acting on the token in its URL:
    another site must not be able to frame it and clickjack the button."""
    token = email_service.unsubscribe_token("a@bu.edu")
    r = getattr(client, method)("/api/email/unsubscribe" + query.format(token=token))
    assert r.headers["x-frame-options"] == "DENY"
    assert r.headers["x-content-type-options"] == "nosniff"
    csp = r.headers["content-security-policy"]
    assert "frame-ancestors 'none'" in csp and "default-src 'none'" in csp
    # Nothing the page needs is refused: its inline style and its own form.
    assert "style-src 'unsafe-inline'" in csp and "form-action 'self'" in csp
    assert "<script" not in r.text


def test_unsubscribe_post_suppresses_the_hash(unsub_tables):
    token = email_service.unsubscribe_token("a@bu.edu")
    r = client.post(f"/api/email/unsubscribe?t={token}")
    assert r.status_code == 200
    assert "You&#x27;re unsubscribed</h1>" in r.text
    call = unsub_tables["email_suppressions"].upsert.call_args
    assert call.args[0] == {"recipient_hash": _h("a@bu.edu"), "reason": "unsubscribe"}
    assert call.kwargs == {"on_conflict": "recipient_hash", "ignore_duplicates": True}
    unsub_tables["email_alert_suppressions"].upsert.assert_not_called()


def test_the_all_scope_pages_do_not_promise_every_email_stops(unsub_tables):
    """An `all` unsubscribe leaves admin alerts running (they have their own
    link), so neither page may say every email from Sapling stops."""
    token = email_service.unsubscribe_token("a@bu.edu")
    for r in (client.get(f"/api/email/unsubscribe?t={token}"),
              client.post(f"/api/email/unsubscribe?t={token}")):
        assert r.status_code == 200
        text = r.text.lower()
        assert "all emails" not in text and "any more emails" not in text
        assert "admin alerts" in text and "their own unsubscribe link" in text


def test_the_ops_alert_link_stops_ops_alerts_only(unsub_tables):
    token = email_service.unsubscribe_token("a@bu.edu", scope="ops_alert")
    page = client.get(f"/api/email/unsubscribe?t={token}&scope=ops_alert")
    assert page.status_code == 200 and "admin alerts" in page.text
    assert f'action="/api/email/unsubscribe?t={token}&amp;scope=ops_alert"' in page.text
    unsub_tables["email_alert_suppressions"].upsert.assert_not_called()

    r = client.post(f"/api/email/unsubscribe?t={token}&scope=ops_alert")
    assert r.status_code == 200 and "admin alerts" in r.text
    call = unsub_tables["email_alert_suppressions"].upsert.call_args
    assert call.args[0] == {"recipient_hash": _h("a@bu.edu"), "reason": "unsubscribe"}
    unsub_tables["email_suppressions"].upsert.assert_not_called()


@pytest.mark.parametrize("method", ["get", "post"])
def test_a_link_cannot_be_rescoped(unsub_tables, method):
    """The signature binds the scope: a broadcast link does not stop ops
    alerts, an ops link does not stop everything, and no other scope exists."""
    everything = email_service.unsubscribe_token("a@bu.edu")
    ops = email_service.unsubscribe_token("a@bu.edu", scope="ops_alert")
    for query in (f"t={everything}&scope=ops_alert", f"t={ops}", f"t={ops}&scope=all",
                  f"t={everything}&scope=everything"):
        r = getattr(client, method)(f"/api/email/unsubscribe?{query}")
        assert r.status_code == 400, query
    unsub_tables["email_suppressions"].upsert.assert_not_called()
    unsub_tables["email_alert_suppressions"].upsert.assert_not_called()


def test_rfc8058_one_click_post(unsub_tables):
    token = email_service.unsubscribe_token("a@bu.edu")
    r = client.post(
        f"/api/email/unsubscribe?t={token}",
        content="List-Unsubscribe=One-Click",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    assert r.status_code == 200
    unsub_tables["email_suppressions"].upsert.assert_called_once()


@pytest.mark.parametrize("method", ["get", "post"])
@pytest.mark.parametrize("query", ["", "?t=", "?t=abc", "?t=" + "0" * 64 + "." + "0" * 64])
def test_invalid_token_is_a_400_html_page(unsub_tables, method, query):
    r = getattr(client, method)(f"/api/email/unsubscribe{query}")
    assert r.status_code == 400
    assert r.headers["content-type"].startswith("text/html")
    unsub_tables["email_suppressions"].upsert.assert_not_called()


def test_unsubscribe_write_failure_is_not_reported_as_success(unsub_tables):
    unsub_tables["email_suppressions"].upsert.side_effect = RuntimeError("down")
    token = email_service.unsubscribe_token("a@bu.edu")
    r = client.post(f"/api/email/unsubscribe?t={token}")
    assert r.status_code == 500
    assert "Something went wrong" in r.text
    assert "unsubscribed</h1>" not in r.text


# ── Triggers ────────────────────────────────────────────────────────────────


def test_waitlist_signup_enqueues_confirmation(sent):
    with patch("routes.newsletter.table"):
        r = client.post("/api/newsletter/subscribe", json={"email": "new@example.com"})
    assert r.status_code == 200
    sent.assert_called_once()
    kw = sent.call_args.kwargs
    assert kw["kind"] == "waitlist_confirmation"
    assert kw["dedupe_key"] == f"waitlist_confirmation:{_h('new@example.com')}"
    assert kw["to"] == "new@example.com"


def test_waitlist_signup_db_failure_sends_nothing(sent):
    with patch("routes.newsletter.table") as t:
        t.return_value.upsert.side_effect = RuntimeError("down")
        r = client.post("/api/newsletter/subscribe", json={"email": "new@example.com"})
    assert r.status_code == 500
    sent.assert_not_called()


def test_send_failure_never_fails_the_signup(monkeypatch):
    # The real send_email, with the claim blowing up underneath it.
    factory, made = _factory()
    factory("email_sends").upsert.side_effect = RuntimeError("down")
    monkeypatch.setattr(email_service, "table", factory)
    with patch("routes.newsletter.table"):
        r = client.post("/api/newsletter/subscribe", json={"email": "new@example.com"})
    assert r.status_code == 200


def test_single_approve_enqueues_youre_in(monkeypatch, sent):
    factory, made = _factory()
    stored = {"id": "w1", "email": "A@B.co", "approved_at": None}
    made_rows = factory("newsletter_emails")
    made_rows.select.return_value = [stored]
    setattr_in(monkeypatch, ADMIN_MODULES, "table", factory)
    set_auth_table(monkeypatch, factory)
    with patch_admin("log_admin_action"):
        r = client.post("/api/admin/allowlist/approve", json={"email": "A@B.co"})
    assert r.status_code == 200
    assert r.json() == {"email": stored}
    kw = sent.call_args.kwargs
    assert kw["kind"] == "waitlist_approved"
    assert kw["dedupe_key"] == f"waitlist_approved:{_h('a@b.co')}"
    assert kw["to"] == "A@B.co"  # the stored spelling


def test_single_approve_greets_a_named_entry_and_hides_the_ciphertext(monkeypatch, sent):
    from services.encryption import encrypt
    factory, made = _factory()
    factory("newsletter_emails").select.return_value = [
        {"id": "w1", "email": "a@bu.edu", "approved_at": None, "first_name": encrypt("Ada")},
    ]
    setattr_in(monkeypatch, ADMIN_MODULES, "table", factory)
    set_auth_table(monkeypatch, factory)
    with patch_admin("log_admin_action"):
        r = client.post("/api/admin/allowlist/approve", json={"email": "a@bu.edu"})
    assert r.status_code == 200
    # no first_name, encrypted or not
    assert r.json() == {"email": {"id": "w1", "email": "a@bu.edu", "approved_at": None}}
    kw = sent.call_args.kwargs
    assert kw["subject"] == "Your Sapling spot is ready"
    assert "Your spot is ready, Ada!" in kw["html"] and "Your spot is ready, Ada!" in kw["text"]


def test_bulk_approve_greets_named_entries(monkeypatch, sent):
    from services.encryption import encrypt
    factory, _ = _factory()
    factory("newsletter_emails").select_with_count.return_value = _paged([
        {"id": "w1", "email": "ada@bu.edu", "approved_at": None, "first_name": encrypt("Ada")},
        {"id": "w2", "email": "anon@bu.edu", "approved_at": None, "first_name": None},
    ])
    setattr_in(monkeypatch, ADMIN_MODULES, "table", factory)
    with patch_admin("log_admin_action"):
        r = client.post("/api/admin/allowlist/approve-bulk", json={"emails": ["ada@bu.edu", "anon@bu.edu"]})
    assert r.status_code == 200, r.text
    by_to = {c.kwargs["to"]: c.kwargs["html"] for c in sent.call_args_list}
    assert "Your spot is ready, Ada!" in by_to["ada@bu.edu"]
    assert "Your spot is ready!" in by_to["anon@bu.edu"]


# ── Bulk approve ────────────────────────────────────────────────────────────


@pytest.mark.parametrize("payload", [
    {"emails": []},
    {"emails": ["not-an-email"]},
    {"emails": ["ok@bu.edu", "bad@nodot"]},
    {"emails": [f"u{i}@bu.edu" for i in range(501)]},
    {},
])
def test_bulk_approve_validation(payload, sent):
    with patch_admin("table") as t:
        r = client.post("/api/admin/allowlist/approve-bulk", json=payload)
    assert r.status_code == 422
    t.assert_not_called()
    sent.assert_not_called()


def test_bulk_approve_only_stamps_null_and_inserts_missing(monkeypatch, sent):
    factory, made = _factory()
    waitlist = [
        {"id": "w1", "email": "Pending@BU.edu", "approved_at": None},
        {"id": "w2", "email": "already@bu.edu", "approved_at": "2026-01-01T00:00:00Z"},
    ]
    factory("newsletter_emails").select_with_count.return_value = _paged(waitlist)
    factory("newsletter_emails").select.return_value = [
        {"id": "w1", "email": "Pending@BU.edu", "created_at": "2026-02-01T00:00:00Z",
         "approved_at": "2026-10-22T00:00:00Z", "joined_at": None, "joined_user_id": None},
    ]
    setattr_in(monkeypatch, ADMIN_MODULES, "table", factory)
    with patch_admin("log_admin_action") as audit:
        r = client.post("/api/admin/allowlist/approve-bulk", json={
            "emails": [" pending@bu.edu", "ALREADY@bu.edu", "new@bu.edu", "new@bu.edu"],
        })
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["approved"] == 3
    assert body["emails"][0]["id"] == "w1" and "invite_status" in body["emails"][0]

    nl = made["newsletter_emails"]
    # Only the pending row is stamped, and only where approved_at is still NULL.
    (upd,) = nl.update.call_args_list
    assert set(upd.args[0]) == {"approved_at"}
    assert upd.kwargs["filters"] == {"id": "in.(w1)", "approved_at": "is.null"}
    # The unknown address is inserted approved, never overwriting a racing row.
    ins = nl.upsert.call_args
    assert [row["email"] for row in ins.args[0]] == ["new@bu.edu"]
    assert ins.kwargs == {"on_conflict": "email", "ignore_duplicates": True}

    audit.assert_called_once()
    assert audit.call_args.kwargs["action"] == "allowlist.approve_bulk"
    assert audit.call_args.kwargs["payload"] == {
        "count": 3, "emails": ["pending@bu.edu", "already@bu.edu", "new@bu.edu"],
    }

    keys = sorted(c.kwargs["dedupe_key"] for c in sent.call_args_list)
    assert keys == sorted(
        f"waitlist_approved:{_h(e)}" for e in ("pending@bu.edu", "already@bu.edu", "new@bu.edu")
    )
    # Existing rows are mailed at their stored spelling.
    assert {c.kwargs["to"] for c in sent.call_args_list} == {
        "Pending@BU.edu", "already@bu.edu", "new@bu.edu",
    }


# ── Allowlist invite_status ─────────────────────────────────────────────────


def test_allowlist_joins_invite_status(monkeypatch):
    factory, made = _factory()
    rows = [
        {"id": "w1", "email": "Sent@bu.edu", "created_at": "2", "approved_at": "x",
         "joined_at": None, "joined_user_id": None},
        {"id": "w2", "email": "none@bu.edu", "created_at": "1", "approved_at": None,
         "joined_at": None, "joined_user_id": None},
    ]
    factory("newsletter_emails").select_with_count.return_value = _paged(rows)
    factory("email_sends").select.return_value = [
        {"dedupe_key": f"waitlist_approved:{_h('sent@bu.edu')}", "status": "sent"},
    ]
    setattr_in(monkeypatch, ADMIN_MODULES, "table", factory)
    r = client.get("/api/admin/allowlist")
    assert r.status_code == 200
    by_id = {e["id"]: e["invite_status"] for e in r.json()["emails"]}
    assert by_id == {"w1": "sent", "w2": None}
    flt = made["email_sends"].select.call_args.kwargs["filters"]["dedupe_key"]
    assert flt.startswith("in.(") and f"waitlist_approved:{_h('none@bu.edu')}" in flt


def test_allowlist_status_lookup_is_chunked(monkeypatch):
    factory, made = _factory()
    rows = [{"id": f"w{i}", "email": f"u{i}@bu.edu"} for i in range(120)]
    factory("newsletter_emails").select_with_count.return_value = _paged(rows)
    setattr_in(monkeypatch, ADMIN_MODULES, "table", factory)
    r = client.get("/api/admin/allowlist")
    assert r.status_code == 200
    assert made["email_sends"].select.call_count == 3  # 50 + 50 + 20


def test_allowlist_survives_a_status_read_error(monkeypatch):
    factory, made = _factory()
    factory("newsletter_emails").select_with_count.return_value = _paged(
        [{"id": "w1", "email": "a@bu.edu"}]
    )
    factory("email_sends").select.side_effect = RuntimeError("no such table")
    setattr_in(monkeypatch, ADMIN_MODULES, "table", factory)
    r = client.get("/api/admin/allowlist")
    assert r.status_code == 200
    assert r.json()["emails"][0]["invite_status"] is None


# ── /api/admin/email ────────────────────────────────────────────────────────


def test_status_reports_configuration(monkeypatch):
    monkeypatch.setattr(config, "EMAIL_FROM", "Sapling <hello@saplinglearn.com>")
    r = client.get("/api/admin/email/status")
    body = r.json()
    assert body["configured"] is False and body["from_address"] == "Sapling <hello@saplinglearn.com>"
    assert [v["key"] for v in body["variables"]] == ["first_name", "name", "email", "app_link", "signin_link"]
    monkeypatch.setattr(config, "RESEND_API_KEY", "re_x")
    assert client.get("/api/admin/email/status").json()["configured"] is True


@pytest.fixture
def audience_tables(monkeypatch):
    factory, made = _factory()
    factory("newsletter_emails").select_with_count.return_value = _paged([
        {"email": "pending@bu.edu", "approved_at": None, "joined_at": None},
        {"email": "PENDING@bu.edu", "approved_at": None, "joined_at": None},  # case twin
        {"email": "approved@bu.edu", "approved_at": "t", "joined_at": None},
        {"email": "joined@bu.edu", "approved_at": "t", "joined_at": "t"},
        {"email": "gone@bu.edu", "approved_at": None, "joined_at": None},  # suppressed
    ])
    factory("users").select_with_count.return_value = _paged([
        {"id": "u1", "email": encrypt("joined@bu.edu")},
        {"id": "u2", "email": encrypt("Other@BU.edu")},
        {"id": "u3", "email": "not-decryptable-ciphertext"},
        {"id": "u4", "email": None},
    ])
    factory("email_suppressions").select_with_count.return_value = _paged([
        {"recipient_hash": _h("gone@bu.edu")},
        {"recipient_hash": _h("other@bu.edu")},
    ])
    monkeypatch.setattr("routes.admin_email.table", factory)
    return made


def test_audiences_dedupe_and_exclude_suppressed(audience_tables):
    r = client.get("/api/admin/email/audiences")
    assert r.status_code == 200
    assert r.json() == {"audiences": [
        {"key": "waitlist_all", "label": "Everyone on the waitlist", "count": 3},
        {"key": "waitlist_pending", "label": "Waitlist, not yet approved", "count": 1},
        {"key": "waitlist_approved_not_joined", "label": "Approved, haven't signed in yet", "count": 1},
        {"key": "users_all", "label": "Everyone in the app", "count": 1},
    ]}
    users_call = audience_tables["users"].select_with_count.call_args
    assert users_call.kwargs["filters"] == {"is_approved": "eq.true", "deleted_at": "is.null"}
    # Only a suppression of every (non-ops) kind keeps an address out of a
    # broadcast; an ops-only unsubscribe (its own table) is never read here.
    audience_tables["email_suppressions"].select_with_count.assert_called()
    assert "email_alert_suppressions" not in audience_tables


def test_test_send_goes_to_the_admin_only(monkeypatch, sent):
    factory, made = _factory()
    factory("users").select.return_value = [{"email": encrypt("admin@bu.edu")}]
    monkeypatch.setattr("routes.admin_email.table", factory)
    with patch("routes.admin_email.log_admin_action"):
        r = client.post("/api/admin/email/broadcasts/test",
                        json={"subject": "Hello", "body": "Hi <b>all</b>"})
    assert r.status_code == 200
    assert r.json() == {"status": "skipped", "to": "admin@bu.edu"}
    kw = sent.call_args.kwargs
    assert kw["to"] == "admin@bu.edu"
    assert kw["kind"] == "broadcast_test"
    assert kw["dedupe_key"].startswith("broadcast_test:")
    assert "&lt;b&gt;all&lt;/b&gt;" in kw["html"]
    assert made["users"].select.call_args.kwargs["filters"] == {"id": "eq.user_andres"}


def test_test_send_without_an_address_is_400(monkeypatch, sent):
    factory, _ = _factory()
    monkeypatch.setattr("routes.admin_email.table", factory)
    r = client.post("/api/admin/email/broadcasts/test", json={"subject": "Hi", "body": "x"})
    assert r.status_code == 400
    sent.assert_not_called()


def test_preview_renders_the_real_email_and_sends_nothing(monkeypatch, sent):
    factory, made = _factory()
    monkeypatch.setattr("routes.admin_email.table", factory)
    r = client.post("/api/admin/email/broadcasts/preview",
                    json={"subject": "Hello", "body": "Hi <b>all</b>"})
    assert r.status_code == 200
    data = r.json()
    assert data["subject"] == "Hello"
    assert "&lt;b&gt;all&lt;/b&gt;" in data["html"] and "<b>all</b>" not in data["html"]
    assert "The Sapling team" in data["html"]
    sent.assert_not_called()
    assert made == {}  # no table touched


def test_preview_accepts_a_blank_draft(monkeypatch, sent):
    monkeypatch.setattr("routes.admin_email.table", _factory()[0])
    r = client.post("/api/admin/email/broadcasts/preview", json={"subject": "", "body": ""})
    assert r.status_code == 200
    assert r.json()["subject"] == "(no subject)"


@pytest.mark.parametrize("payload", [
    {"subject": "", "body": "x", "audience": "users_all"},
    {"subject": "   ", "body": "x", "audience": "users_all"},
    {"subject": "x" * 201, "body": "x", "audience": "users_all"},
    {"subject": "Hi", "body": "", "audience": "users_all"},
    {"subject": "Hi", "body": "x" * 20001, "audience": "users_all"},
    {"subject": "Hi", "body": "x", "audience": "everyone"},
])
def test_broadcast_validation(payload, monkeypatch):
    factory, made = _factory()
    monkeypatch.setattr("routes.admin_email.table", factory)
    r = client.post("/api/admin/email/broadcasts", json=payload)
    assert r.status_code == 422
    assert "email_broadcasts" not in made


def test_create_broadcast_returns_202_and_sends_in_background(audience_tables):
    from routes import admin_email
    row = {
        "id": "b1", "subject": "News", "body": "Hello", "audience": "waitlist_all",
        "status": "sending", "recipient_count": 3, "sent_count": 0, "skipped_count": 0,
        "failed_count": 0, "created_at": "2026-10-22T00:00:00Z", "sent_at": None,
        "created_by": "user_andres",
    }
    # The DB hands back what was inserted (incl. the fresh heartbeat).
    admin_email.table("email_broadcasts").insert.side_effect = lambda data: [{**row, **data}]
    with patch("routes.admin_email.run_broadcast") as run, \
         patch("routes.admin_email.log_admin_action") as audit:
        r = client.post("/api/admin/email/broadcasts",
                        json={"subject": "News", "body": "Hello", "audience": "waitlist_all"})
    assert r.status_code == 202
    broadcast = r.json()["broadcast"]
    assert broadcast["id"] == "b1" and "body" not in broadcast
    assert set(broadcast) == {
        "id", "subject", "audience", "status", "recipient_count", "sent_count",
        "skipped_count", "failed_count", "created_at", "sent_at", "created_by",
        "heartbeat_at", "stale", "resumable",
    }
    assert broadcast["stale"] is False and broadcast["resumable"] is False
    inserted = admin_email.table("email_broadcasts").insert.call_args.args[0]
    assert inserted["recipient_count"] == 3 and inserted["created_by"] == "user_andres"
    assert inserted["heartbeat_at"]
    args = run.call_args.args
    assert args[0] == "b1" and sorted(a.lower() for a in args[3]) == [
        "approved@bu.edu", "joined@bu.edu", "pending@bu.edu",
    ]
    assert audit.call_args.kwargs["action"] == "email.broadcast"


def test_run_broadcast_counts_and_final_status(monkeypatch):
    from routes import admin_email
    factory, made = _factory()
    monkeypatch.setattr("routes.admin_email.table", factory)
    monkeypatch.setattr(admin_email, "PROGRESS_EVERY", 2)
    statuses = iter(["sent", "skipped", "failed", "suppressed", "duplicate"])
    send = MagicMock(side_effect=lambda **kw: next(statuses))
    monkeypatch.setattr(email_service, "send_email", send)
    recipients = [f"u{i}@bu.edu" for i in range(5)]
    admin_email.run_broadcast("b1", "Subj", "Body", recipients)

    keys = [c.kwargs["dedupe_key"] for c in send.call_args_list]
    assert keys == [f"broadcast:b1:{_h(a)}" for a in recipients]
    assert all(c.kwargs["broadcast_id"] == "b1" for c in send.call_args_list)
    updates = [c.args[0] for c in made["email_broadcasts"].update.call_args_list]
    assert all(u["heartbeat_at"] for u in updates)  # every write is a heartbeat
    first = {k: v for k, v in updates[0].items() if k != "heartbeat_at"}
    assert first == {"sent_count": 1, "skipped_count": 1, "failed_count": 0}  # after 2
    final = updates[-1]
    # Some went out and one failed: that is `partial`, not `sent`.
    assert final["status"] == "partial" and final["sent_at"]
    assert (final["sent_count"], final["skipped_count"], final["failed_count"]) == (1, 3, 1)


def test_run_broadcast_all_failed_is_failed(monkeypatch):
    from routes import admin_email
    factory, made = _factory()
    monkeypatch.setattr("routes.admin_email.table", factory)
    monkeypatch.setattr(email_service, "send_email", MagicMock(return_value="failed"))
    admin_email.run_broadcast("b1", "S", "B", ["a@bu.edu", "b@bu.edu"])
    final = made["email_broadcasts"].update.call_args.args[0]
    assert final["status"] == "failed" and final["failed_count"] == 2


def test_run_broadcast_survives_a_crashing_send(monkeypatch):
    from routes import admin_email
    factory, made = _factory()
    monkeypatch.setattr("routes.admin_email.table", factory)
    monkeypatch.setattr(email_service, "send_email",
                        MagicMock(side_effect=[RuntimeError("boom"), "sent"]))
    admin_email.run_broadcast("b1", "S", "B", ["a@bu.edu", "b@bu.edu"])
    final = made["email_broadcasts"].update.call_args.args[0]
    assert final["status"] == "partial"
    assert (final["sent_count"], final["failed_count"]) == (1, 1)


@pytest.mark.parametrize("statuses,expected", [
    (["sent", "sent"], "sent"),
    (["skipped", "skipped"], "skipped"),  # kill switch: nothing went out, nothing failed
    (["suppressed", "opted_out"], "skipped"),
    (["sent", "duplicate"], "sent"),
    ([], "skipped"),  # empty audience
])
def test_run_broadcast_status_is_honest(monkeypatch, statuses, expected):
    from routes import admin_email
    factory, made = _factory()
    monkeypatch.setattr("routes.admin_email.table", factory)
    monkeypatch.setattr(email_service, "send_email", MagicMock(side_effect=list(statuses)))
    admin_email.run_broadcast("b1", "S", "B", [f"u{i}@bu.edu" for i in range(len(statuses))])
    assert made["email_broadcasts"].update.call_args.args[0]["status"] == expected


def test_run_broadcast_crash_after_mail_went_out_is_partial_not_failed(monkeypatch):
    from routes import admin_email
    factory, made = _factory()
    monkeypatch.setattr("routes.admin_email.table", factory)
    monkeypatch.setattr(email_service, "send_email", MagicMock(return_value="sent"))
    calls = {"n": 0}

    def _monotonic():
        # 1: the run's start; 2: the progress check after the first send.
        calls["n"] += 1
        if calls["n"] == 2:
            raise RuntimeError("run died")
        return 0.0
    monkeypatch.setattr(admin_email.time, "monotonic", _monotonic)
    admin_email.run_broadcast("b1", "S", "B", ["a@bu.edu", "b@bu.edu", "c@bu.edu"])
    final = made["email_broadcasts"].update.call_args.args[0]
    assert final["status"] == "partial" and final["sent_count"] == 1


def test_run_broadcast_crash_before_anything_went_out_is_failed(monkeypatch):
    from routes import admin_email
    factory, made = _factory()
    monkeypatch.setattr("routes.admin_email.table", factory)
    monkeypatch.setattr(admin_email, "_names", MagicMock(side_effect=RuntimeError("db")))
    admin_email.run_broadcast("b1", "{{first_name}}", "B", ["a@bu.edu"])
    assert made["email_broadcasts"].update.call_args.args[0]["status"] == "failed"


def test_resumed_run_counts_earlier_runs_sends_from_the_ledger(monkeypatch):
    from routes import admin_email
    factory, made = _factory()
    # Two of three were mailed by the run a deploy killed; they come back
    # `duplicate` now. The ledger, read at the end, has all three as sent.
    factory("email_sends").select_with_count.return_value = _paged(
        [{"id": "s1"}, {"id": "s2"}, {"id": "s3"}],
    )
    monkeypatch.setattr("routes.admin_email.table", factory)
    monkeypatch.setattr(email_service, "send_email",
                        MagicMock(side_effect=["duplicate", "duplicate", "sent"]))
    admin_email.run_broadcast("b1", "S", "B", ["a@bu.edu", "b@bu.edu", "c@bu.edu"], resumed=True)
    final = made["email_broadcasts"].update.call_args.args[0]
    assert final["status"] == "sent"
    assert (final["sent_count"], final["skipped_count"], final["failed_count"]) == (3, 0, 0)
    call = made["email_sends"].select_with_count.call_args
    assert call.kwargs["filters"] == {"broadcast_id": "eq.b1", "status": "eq.sent"}


def test_run_broadcast_heartbeats_on_time_too(monkeypatch):
    from routes import admin_email
    factory, made = _factory()
    monkeypatch.setattr("routes.admin_email.table", factory)
    monkeypatch.setattr(email_service, "send_email", MagicMock(return_value="sent"))
    clock = iter(float(t) for t in range(0, 10_000, 100))
    monkeypatch.setattr(admin_email.time, "monotonic", lambda: next(clock))
    admin_email.run_broadcast("b1", "S", "B", ["a@bu.edu", "b@bu.edu", "c@bu.edu"])
    # PROGRESS_EVERY is 25, but a slow run still writes after each slow step:
    # two progress writes (after 1 and 2) plus the final one.
    assert made["email_broadcasts"].update.call_count == 3


# ── Stale / resume ──────────────────────────────────────────────────────────

BID = "11111111-1111-1111-1111-111111111111"


def _broadcast_row(**over):
    row = {
        "id": BID, "subject": "News", "body": "Hello", "audience": "waitlist_all",
        "status": "sending", "recipient_count": 3, "sent_count": 1, "skipped_count": 0,
        "failed_count": 0, "created_at": "2026-10-22T00:00:00Z", "sent_at": None,
        "created_by": "user_andres", "heartbeat_at": "2026-10-22T00:00:00Z",
    }
    row.update(over)
    return row


def test_list_flags_a_sending_broadcast_with_no_heartbeat_as_stale(monkeypatch):
    from datetime import datetime, timezone
    factory, _ = _factory()
    fresh = datetime.now(timezone.utc).isoformat()
    factory("email_broadcasts").select.return_value = [
        _broadcast_row(id="old"),
        _broadcast_row(id="live", heartbeat_at=fresh),
        _broadcast_row(id="part", status="partial"),
        _broadcast_row(id="done", status="sent"),
    ]
    monkeypatch.setattr("routes.admin_email.table", factory)
    rows = {b["id"]: b for b in client.get("/api/admin/email/broadcasts").json()["broadcasts"]}
    assert (rows["old"]["stale"], rows["old"]["resumable"]) == (True, True)
    assert (rows["live"]["stale"], rows["live"]["resumable"]) == (False, False)
    assert (rows["part"]["stale"], rows["part"]["resumable"]) == (False, True)
    assert (rows["done"]["stale"], rows["done"]["resumable"]) == (False, False)


def test_resume_reclaims_a_stale_broadcast_and_reruns_through_dedupe(audience_tables):
    from routes import admin_email
    bt = admin_email.table("email_broadcasts")
    bt.select.return_value = [_broadcast_row()]
    bt.update.return_value = [_broadcast_row(heartbeat_at="2026-11-06T00:00:00Z")]
    with patch("routes.admin_email.run_broadcast") as run, \
         patch("routes.admin_email.log_admin_action") as audit:
        r = client.post(f"/api/admin/email/broadcasts/{BID}/resume")
    assert r.status_code == 202
    claim = bt.update.call_args
    assert claim.args[0]["status"] == "sending" and claim.args[0]["recipient_count"] == 3
    f = claim.kwargs["filters"]
    assert f["id"] == f"eq.{BID}"
    assert f["or"].startswith("(status.in.(failed,partial),and(status.eq.sending,heartbeat_at.lt.")
    args, kwargs = run.call_args
    assert args[0] == BID and kwargs == {"resumed": True}
    assert sorted(a.lower() for a in args[3]) == ["approved@bu.edu", "joined@bu.edu", "pending@bu.edu"]
    assert audit.call_args.kwargs["action"] == "email.broadcast_resume"


def test_resume_refuses_a_live_or_finished_broadcast(audience_tables):
    from datetime import datetime, timezone
    from routes import admin_email
    bt = admin_email.table("email_broadcasts")
    for row in (
        _broadcast_row(heartbeat_at=datetime.now(timezone.utc).isoformat()),
        _broadcast_row(status="sent"),
        _broadcast_row(status="skipped"),
    ):
        bt.select.return_value = [row]
        with patch("routes.admin_email.run_broadcast") as run:
            r = client.post(f"/api/admin/email/broadcasts/{BID}/resume")
        assert r.status_code == 409
        run.assert_not_called()
    bt.update.assert_not_called()


def test_resume_lost_race_is_409(audience_tables):
    from routes import admin_email
    bt = admin_email.table("email_broadcasts")
    bt.select.return_value = [_broadcast_row(status="failed")]
    bt.update.return_value = []  # another click claimed it first
    with patch("routes.admin_email.run_broadcast") as run:
        r = client.post(f"/api/admin/email/broadcasts/{BID}/resume")
    assert r.status_code == 409
    run.assert_not_called()


@pytest.mark.parametrize("bid", ["nope", "11111111-1111-1111-1111-111111111112"])
def test_resume_unknown_broadcast_is_404(monkeypatch, bid):
    factory, _ = _factory()
    monkeypatch.setattr("routes.admin_email.table", factory)
    assert client.post(f"/api/admin/email/broadcasts/{bid}/resume").status_code == 404


# ── Un-suppress ─────────────────────────────────────────────────────────────


def _unsuppress_tables(monkeypatch, *, held):
    """The address is on the suppression tables of the scopes in `held`."""
    factory, made = _factory()
    for scope, name in email_service.SUPPRESSION_TABLES.items():
        factory(name).delete.return_value = [{"recipient_hash": _h("a@bu.edu")}] if scope in held else []
    monkeypatch.setattr(email_service, "table", factory)
    return made


def test_unsuppress_removes_the_hash_and_audits_without_the_address(monkeypatch):
    made = _unsuppress_tables(monkeypatch, held={"all"})
    with patch("routes.admin_email.log_admin_action") as audit:
        r = client.post("/api/admin/email/suppressions/remove", json={"email": "  A@BU.edu "})
    assert r.status_code == 200 and r.json() == {"removed": True, "scopes": ["all"]}
    for name in ("email_suppressions", "email_alert_suppressions"):
        assert made[name].delete.call_args.kwargs["filters"] == {"recipient_hash": f"eq.{_h('a@bu.edu')}"}
    kw = audit.call_args.kwargs
    assert kw["action"] == "email.unsuppress" and kw["target_id"] == _h("a@bu.edu")
    assert kw["payload"] == {"removed": True, "scopes": ["all"]}
    assert "bu.edu" not in repr(kw).lower()


@pytest.mark.parametrize("held", [{"ops_alert"}, {"all", "ops_alert"}])
def test_unsuppress_lifts_an_ops_alert_unsubscribe_too(monkeypatch, held):
    """An accidental ops-alert unsubscribe (or a mail client's one-click
    List-Unsubscribe POST) is undone from the admin page, not by hand SQL."""
    made = _unsuppress_tables(monkeypatch, held=held)
    with patch("routes.admin_email.log_admin_action"):
        r = client.post("/api/admin/email/suppressions/remove", json={"email": "a@bu.edu"})
    assert r.json() == {"removed": True, "scopes": sorted(held)}
    made["email_alert_suppressions"].delete.assert_called_once()


def test_unsuppress_not_on_the_list(monkeypatch):
    _unsuppress_tables(monkeypatch, held=set())
    with patch("routes.admin_email.log_admin_action"):
        r = client.post("/api/admin/email/suppressions/remove", json={"email": "a@bu.edu"})
    assert r.json() == {"removed": False, "scopes": []}


def test_unsuppress_rejects_a_non_address(monkeypatch):
    factory, made = _factory()
    monkeypatch.setattr(email_service, "table", factory)
    r = client.post("/api/admin/email/suppressions/remove", json={"email": "nobody"})
    assert r.status_code == 422
    assert not set(made) & set(email_service.SUPPRESSION_TABLES.values())


def test_audiences_exclude_accounts_with_email_notifications_off(audience_tables, monkeypatch):
    monkeypatch.setattr(
        email_service, "notification_opt_out_hashes",
        MagicMock(return_value=frozenset({_h("pending@bu.edu")})),
    )
    counts = {a["key"]: a["count"] for a in client.get("/api/admin/email/audiences").json()["audiences"]}
    assert counts["waitlist_all"] == 2 and counts["waitlist_pending"] == 0
    email_service.notification_opt_out_hashes.assert_called_with(fresh=True)


def test_list_broadcasts_newest_first(monkeypatch):
    factory, made = _factory()
    factory("email_broadcasts").select.return_value = [{"id": "b2", "body": "secret"}]
    monkeypatch.setattr("routes.admin_email.table", factory)
    r = client.get("/api/admin/email/broadcasts")
    assert r.status_code == 200
    (b,) = r.json()["broadcasts"]
    assert b["id"] == "b2" and "body" not in b
    call = made["email_broadcasts"].select.call_args
    assert call.kwargs["order"] == "created_at.desc" and call.kwargs["limit"] == 50


# ── Personalization variables ───────────────────────────────────────────────


def _names_tables(monkeypatch):
    from services.encryption import encrypt
    factory, made = _factory()
    factory("users").select_with_count.return_value = _paged([
        {"id": "u1", "email": encrypt("ada@bu.edu")},
        {"id": "u2", "email": encrypt("noname@bu.edu")},
        {"id": "u3", "email": encrypt("admin@bu.edu")},
    ])
    factory("user_profiles").select_with_count.return_value = _paged([
        {"user_id": "u1", "first_name": encrypt("Ada"), "name": encrypt("Ada Lovelace")},
        {"user_id": "u2", "first_name": None, "name": "not-decryptable-ciphertext"},
        {"user_id": "u3", "first_name": encrypt("Andres"), "name": encrypt("Andres Lopez")},
    ])
    factory("newsletter_emails").select_with_count.return_value = _paged([
        {"email": "Grace@bu.edu", "first_name": encrypt("Grace")},
        {"email": "anon@bu.edu", "first_name": None},
    ])
    factory("users").select.return_value = [{"email": encrypt("admin@bu.edu")}]
    monkeypatch.setattr("routes.admin_email.table", factory)
    return made


def test_broadcast_fills_each_recipients_variables(monkeypatch, sent):
    _names_tables(monkeypatch)
    admin_email.run_broadcast(
        "b1", "News for {{first_name}}", "Hi {{first_name}},\n\nYou are {{email}}. {{name|friend}}",
        ["ada@bu.edu", "Grace@bu.edu", "anon@bu.edu", "noname@bu.edu"],
    )
    by_to = {c.kwargs["to"]: c.kwargs for c in sent.call_args_list}
    assert by_to["ada@bu.edu"]["subject"] == "News for Ada"
    assert "Hi Ada," in by_to["ada@bu.edu"]["text"] and "Ada Lovelace" in by_to["ada@bu.edu"]["text"]
    assert "Hi Grace," in by_to["Grace@bu.edu"]["text"]            # waitlist first name
    assert "Hi there," in by_to["anon@bu.edu"]["text"]             # built-in fallback
    assert "friend" in by_to["anon@bu.edu"]["text"]                # admin's fallback
    assert "You are anon@bu.edu." in by_to["anon@bu.edu"]["text"]
    # An undecryptable name never leaks ciphertext into a greeting.
    assert "Hi there," in by_to["noname@bu.edu"]["text"]
    assert "not-decryptable" not in by_to["noname@bu.edu"]["html"]


def test_broadcast_values_are_escaped_in_html(monkeypatch, sent):
    from services.encryption import encrypt
    made = _names_tables(monkeypatch)
    made["user_profiles"].select_with_count.return_value = _paged([
        {"user_id": "u1", "first_name": encrypt("<b>Ada</b>"), "name": None},
    ])
    admin_email.run_broadcast("b2", "Hi", "Hi {{first_name}}", ["ada@bu.edu"])
    html = sent.call_args.kwargs["html"]
    assert "<b>Ada</b>" not in html and "&lt;b&gt;Ada&lt;/b&gt;" in html


def test_broadcast_without_variables_skips_the_name_lookup(monkeypatch, sent):
    made = _names_tables(monkeypatch)
    admin_email.run_broadcast("b3", "Hi", "Plain body", ["ada@bu.edu"])
    made["user_profiles"].select_with_count.assert_not_called()


@pytest.mark.parametrize("route", ["/api/admin/email/broadcasts/test", "/api/admin/email/broadcasts"])
def test_unknown_variable_is_rejected(route, sent):
    payload = {"subject": "Hi {{frist_name}}", "body": "x", "audience": "users_all"}
    with patch("routes.admin_email.table") as t:
        r = client.post(route, json=payload)
    assert r.status_code == 422
    assert "Unknown variable {{frist_name}}" in str(r.json()["detail"])
    t.assert_not_called()
    sent.assert_not_called()


def test_preview_fills_the_admins_values_and_lists_unknown(monkeypatch, sent):
    _names_tables(monkeypatch)
    r = client.post("/api/admin/email/broadcasts/preview",
                    json={"subject": "For {{first_name}}", "body": "Hi {{first_name}} {{oops}}"})
    data = r.json()
    assert data["subject"] == "For Andres"
    assert "Hi Andres {{oops}}" in data["html"]
    assert data["unknown_variables"] == ["oops"]
    sent.assert_not_called()


def test_test_send_uses_the_admins_values(monkeypatch, sent):
    _names_tables(monkeypatch)
    with patch("routes.admin_email.log_admin_action"):
        r = client.post("/api/admin/email/broadcasts/test",
                        json={"subject": "Hi {{first_name}}", "body": "Sent to {{email}}"})
    assert r.status_code == 200
    kw = sent.call_args.kwargs
    assert kw["subject"] == "Hi Andres" and "Sent to admin@bu.edu" in kw["text"]
