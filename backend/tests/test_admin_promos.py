"""Admin → Promos (routes/admin_promos.py over services/promo_cards/admin.py).

Hermetic: `promo_cards` / `promo_card_claims` are an in-memory PostgREST
fake. The claim itself (slots, one claim per account) is SQL and is covered
by tests/test_promo_cards.py and the migration's own checks.
"""
from __future__ import annotations

import uuid
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

from services import promo_cards
from services.promo_cards import admin as admin_mod
from tests.db_fakes import match_filters

LAUNCH_HASH = promo_cards.code_hash(promo_cards.LAUNCH_CARD_CODE)


class _Table:
    #: Simulates a scan landing between update_card's read and its write.
    claim_between_read_and_write = False

    def __init__(self, store: dict, name: str):
        self.name = name
        self.rows = store.setdefault(name, [])

    def select(self, columns="*", filters=None, order=None, limit=None, **_):
        rows = [dict(r) for r in self.rows if match_filters(r, filters)]
        if order:
            col, _, direction = order.split(",")[0].partition(".")
            rows.sort(key=lambda r: r.get(col) or "", reverse=direction == "desc")
        return rows[:limit] if limit else rows

    def insert(self, data, **_):
        if self.name == "promo_cards" and any(r["code_hash"] == data["code_hash"] for r in self.rows):
            req = httpx.Request("POST", "http://x/promo_cards")
            raise httpx.HTTPStatusError(
                "dup", request=req,
                response=httpx.Response(409, json={"code": "23505"}, request=req))
        row = {"id": str(uuid.uuid4()), "premium_claimed": 0, "active": True,
               "created_at": f"2026-12-11T00:00:{len(self.rows):02d}+00:00", **data}
        self.rows.append(row)
        return [dict(row)]

    def update(self, data, filters, **_):
        if self.name == "promo_cards" and self.claim_between_read_and_write:
            for r in self.rows:
                r["premium_claimed"] += 1
            type(self).claim_between_read_and_write = False
        hit = [r for r in self.rows if match_filters(r, filters)]
        for r in hit:
            r.update(data)
        return [dict(r) for r in hit]


@pytest.fixture
def db(monkeypatch):
    store: dict = {"promo_cards": [], "promo_card_claims": []}
    audits: list[dict] = []
    monkeypatch.setattr(admin_mod, "table", lambda name: _Table(store, name))
    monkeypatch.setattr(admin_mod, "page_all",
                        lambda handle, columns="*", order=None, **_: handle.select(order=order.split(",")[0]))
    _Table.claim_between_read_and_write = False
    monkeypatch.setattr(admin_mod, "log_admin_action", lambda **kw: audits.append(kw))
    monkeypatch.setattr(admin_mod, "tier_names", lambda: {"free": "Free", "plus": "Plus", "pro": "Pro"})
    monkeypatch.setattr(admin_mod, "identities", lambda ids: {
        i: {"name": f"Name {i}", "email": f"{i}@bu.edu"} for i in ids})
    return SimpleNamespace(store=store, audits=audits)


@pytest.fixture
def client():
    from main import app

    return TestClient(app)


def _create(client, **body):
    return client.post("/api/admin/promos", json={"label": "Launch", **body})


def test_create_returns_the_code_once_and_stores_only_its_hash(db, client):
    r = _create(client, tier="plus", premium_slots=25)
    assert r.status_code == 200, r.text
    out = r.json()
    code = out["code"]
    assert promo_cards.clean_code(code) == code
    stored = db.store["promo_cards"][0]
    assert stored["code_hash"] == promo_cards.code_hash(code) and code not in str(stored)
    assert out["card"]["tier"] == "plus" and out["card"]["premium_left"] == 25
    assert out["card"]["is_launch"] is False and out["card"]["live"] is True
    assert db.audits[-1]["action"] == "promo_card.create"
    assert code not in str(db.audits)
    assert r.headers["cache-control"] == "no-store"


def test_the_launch_card_is_the_bare_card_link(db, client):
    r = _create(client, code="launch-card")
    assert r.json()["card"]["is_launch"] is True
    assert db.store["promo_cards"][0]["code_hash"] == LAUNCH_HASH
    assert _create(client, code="launch-card").status_code == 409


@pytest.mark.parametrize("body", [
    {"label": ""}, {"label": "x" * 81}, {"tier": "gold"}, {"premium_slots": -1},
    {"premium_slots": 100_001}, {"code": "bad code!"}, {"code": "short"},
])
def test_create_validation(db, client, body):
    assert client.post("/api/admin/promos", json={"label": "Launch", **body}).status_code == 422
    assert db.store["promo_cards"] == []


def test_list_counts_claims_and_premium(db, client):
    card = _create(client, premium_slots=2).json()["card"]
    db.store["promo_cards"][0]["premium_claimed"] = 2
    db.store["promo_card_claims"] += [
        {"card_id": card["id"], "user_id": "u1", "premium": True, "tier": "pro", "claimed_at": "2026-12-11T01:00:00+00:00"},
        {"card_id": card["id"], "user_id": "u2", "premium": True, "tier": "pro", "claimed_at": "2026-12-11T02:00:00+00:00"},
        {"card_id": card["id"], "user_id": "u3", "premium": False, "tier": None, "claimed_at": "2026-12-11T03:00:00+00:00"},
    ]
    r = client.get("/api/admin/promos")
    assert r.status_code == 200
    body = r.json()
    row = body["cards"][0]
    assert (row["claims"], row["premium_claimed"], row["premium_left"]) == (3, 2, 0)
    assert [t["slug"] for t in body["tiers"]] == ["free", "plus", "pro"]
    assert body["launch_code"] == "launch-card"

    claims = client.get(f"/api/admin/promos/{card['id']}/claims").json()
    assert [c["user_id"] for c in claims["claims"]] == ["u3", "u2", "u1"]
    assert claims["claims"][0] == {"user_id": "u3", "name": "Name u3", "email": "u3@bu.edu",
                                   "premium": False, "tier": None, "tier_name": None,
                                   "claimed_at": "2026-12-11T03:00:00+00:00"}
    assert claims["claims"][2]["tier_name"] == "Pro"


def test_update_turns_off_changes_and_audits(db, client):
    card = _create(client, premium_slots=10).json()["card"]
    r = client.patch(f"/api/admin/promos/{card['id']}", json={"active": False, "tier": "plus"})
    assert r.status_code == 200, r.text
    out = r.json()["card"]
    assert out["active"] is False and out["live"] is False and out["tier"] == "plus"
    assert db.audits[-1]["action"] == "promo_card.update"
    assert db.audits[-1]["payload"] == {"before": {"active": True, "tier": "pro"},
                                        "after": {"active": False, "tier": "plus"}}


def test_expiry_set_and_cleared_and_a_past_one_is_not_live(db, client):
    card = _create(client).json()["card"]
    r = client.patch(f"/api/admin/promos/{card['id']}", json={"expires_at": "2020-01-01T00:00:00Z"})
    assert r.json()["card"]["expired"] is True and r.json()["card"]["live"] is False
    r = client.patch(f"/api/admin/promos/{card['id']}", json={"expires_at": None})
    assert r.json()["card"]["expires_at"] is None and r.json()["card"]["live"] is True
    # Leaving the key out keeps the expiry.
    client.patch(f"/api/admin/promos/{card['id']}", json={"expires_at": "2099-01-01T00:00:00Z"})
    r = client.patch(f"/api/admin/promos/{card['id']}", json={"label": "Renamed"})
    assert r.json()["card"]["expires_at"].startswith("2099-01-01")


def test_spots_cannot_go_below_what_is_claimed(db, client):
    card = _create(client, premium_slots=10).json()["card"]
    db.store["promo_cards"][0]["premium_claimed"] = 6
    r = client.patch(f"/api/admin/promos/{card['id']}", json={"premium_slots": 5})
    assert r.status_code == 422 and "6" in r.json()["detail"]
    assert client.patch(f"/api/admin/promos/{card['id']}", json={"premium_slots": 6}).status_code == 200


def test_a_claim_between_the_check_and_the_write_cannot_push_spots_below_claimed(db, client):
    card = _create(client, premium_slots=10).json()["card"]
    db.store["promo_cards"][0]["premium_claimed"] = 6
    _Table.claim_between_read_and_write = True  # the 7th claim lands mid-edit
    r = client.patch(f"/api/admin/promos/{card['id']}", json={"premium_slots": 6})
    assert r.status_code == 422 and "7" in r.json()["detail"]
    assert db.store["promo_cards"][0]["premium_slots"] == 10


def test_create_answers_from_the_stored_row_so_the_code_is_never_lost(db, client, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("claims read down")
    monkeypatch.setattr(admin_mod, "_claim_counts", boom)
    r = _create(client)
    assert r.status_code == 200 and r.json()["code"]


@pytest.mark.parametrize("body", [{"label": None}, {"active": None}, {"tier": None}, {"premium_slots": None}])
def test_update_refuses_clearing_a_required_field(db, client, body):
    card = _create(client).json()["card"]
    assert client.patch(f"/api/admin/promos/{card['id']}", json=body).status_code == 422


def test_unknown_and_malformed_ids(db, client):
    missing = str(uuid.uuid4())
    assert client.patch(f"/api/admin/promos/{missing}", json={"active": False}).status_code == 404
    assert client.get(f"/api/admin/promos/{missing}/claims").status_code == 404
    assert client.get("/api/admin/promos/not-a-uuid/claims").status_code == 422


def test_admin_only(monkeypatch, client, db):
    import routes.admin_promos as admin_promos
    from fastapi import HTTPException

    def deny(request):
        raise HTTPException(status_code=403, detail="Admin only")

    monkeypatch.setattr(admin_promos, "require_admin", deny)
    monkeypatch.setattr(admin_promos, "require_admin_recent", deny)
    assert client.get("/api/admin/promos").status_code == 403
    assert _create(client).status_code == 403
    assert client.patch(f"/api/admin/promos/{uuid.uuid4()}", json={"active": False}).status_code == 403
    assert db.store["promo_cards"] == []
