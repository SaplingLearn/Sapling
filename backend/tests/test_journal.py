"""The Sapling Journal in the database (the /news articles on the landing site).

Hermetic: `journal_articles` is an in-memory PostgREST fake that applies the
filters and the `order` the store asks for, and the admin audit is captured.
The table's CHECKs live in `db/migrations/20261210040046_journal_articles.sql`;
the service-only posture is pinned by tests/integration/test_rls_policies_db.py.
"""
from __future__ import annotations

import copy
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from services.journal import admin as admin_mod
from services.journal import store as store_mod
from tests.db_fakes import match_filters

BACKEND = Path(__file__).resolve().parents[1]
MIGRATION = BACKEND / "db" / "migrations" / "20261210040046_journal_articles.sql"


def _row(slug, published_at, *, published=True, cat="product", updated="2026-12-01T00:00:00+00:00", **over):
    row = {
        "slug": slug,
        "tag": "Product",
        "category": cat,
        "published_at": published_at,
        "art": {"kind": "motif", "motif": "graph"},
        "title": f"Title of {slug}",
        "deck": "A one-line standfirst.",
        "body": [
            {"t": "h2", "text": "A heading"},
            {"t": "p", "text": "A paragraph."},
            {"t": "ul", "items": ["one", "two"]},
        ],
        "published": published,
        "created_at": "2026-11-01T00:00:00+00:00",
        "updated_at": updated,
    }
    row.update(over)
    return row


def _sort(rows: list[dict], order: str | None) -> list[dict]:
    for term in reversed((order or "").split(",")):
        if not term:
            continue
        col, _, direction = term.partition(".")
        rows = sorted(rows, key=lambda r: r.get(col) or "", reverse=direction == "desc")
    return rows


class _Table:
    def __init__(self, db, name):
        assert name == "journal_articles", name
        self.db = db

    def select(self, columns="*", filters=None, order=None, **_):
        self.db.selects.append({"columns": columns, "filters": filters, "order": order})
        if self.db.fail:
            raise RuntimeError("SECRET db down at 10.0.0.5")
        cols = columns.split(",")
        hit = [r for r in self.db.rows if match_filters(r, filters)]
        return [{c: copy.deepcopy(r.get(c)) for c in cols} for r in _sort(hit, order)]

    def select_with_count(self, columns="*", filters=None, order=None, limit=None, offset=0, **kw):
        """page_all's read: one page of `select`, plus the total."""
        rows = self.select(columns, filters=filters, order=order, **kw)
        return rows[offset:offset + limit] if limit else rows[offset:], len(rows)

    def upsert(self, data, on_conflict="id", **_):
        assert on_conflict == "slug"
        old = next((r for r in self.db.rows if r["slug"] == data["slug"]), None)
        self.db.rows[:] = [r for r in self.db.rows if r["slug"] != data["slug"]]
        row = {**data, "created_at": (old or {}).get("created_at", "2026-12-09T00:00:00+00:00"),
               "updated_at": "2026-12-09T12:00:00+00:00"}
        self.db.rows.append(row)
        self.db.upserts.append(data)
        return [dict(row)]

    def delete(self, filters):
        hit = [r for r in self.db.rows if match_filters(r, filters)]
        self.db.rows[:] = [r for r in self.db.rows if r not in hit]
        return hit


@pytest.fixture
def db(monkeypatch):
    state = SimpleNamespace(rows=[], selects=[], upserts=[], audits=[], fail=False)
    monkeypatch.setattr(store_mod, "table", lambda name: _Table(state, name))
    monkeypatch.setattr(admin_mod, "log_admin_action", lambda **kw: state.audits.append(kw))
    return state


@pytest.fixture
def client():
    from main import app

    return TestClient(app)


# ── public list ─────────────────────────────────────────────────────────


def test_list_is_published_only_newest_first_slug_breaks_ties(db, client):
    db.rows += [
        _row("older", "2026-01-06"),
        _row("a-draft", "2026-12-01", published=False),
        _row("newest", "2026-09-03"),
        _row("tie-b", "2026-05-04"),
        _row("tie-a", "2026-05-04"),
    ]
    r = client.get("/api/journal")
    assert r.status_code == 200, r.text
    assert [a["slug"] for a in r.json()["articles"]] == ["newest", "tie-a", "tie-b", "older"]
    # The draft is filtered in the database, not after the read.
    assert db.selects[0]["filters"] == {"published": "is.true"}
    assert db.selects[0]["order"] == "published_at.desc,slug.asc"


def test_wire_shape_is_the_frontends_camel_case(db, client):
    db.rows.append(_row("teachback-is-live", "2026-03-22", cat="release", tag="Release",
                        art={"kind": "photo", "src": "/journal-founding.png"}))
    (article,) = client.get("/api/journal").json()["articles"]
    assert article == {
        "slug": "teachback-is-live",
        "tag": "Release",
        "cat": "release",
        "publishedAt": "2026-03-22",
        "art": {"kind": "photo", "src": "/journal-founding.png"},
        "title": "Title of teachback-is-live",
        "deck": "A one-line standfirst.",
        "body": [
            {"t": "h2", "text": "A heading"},
            {"t": "p", "text": "A paragraph."},
            {"t": "ul", "items": ["one", "two"]},
        ],
    }
    for internal in ("category", "published_at", "published", "updated_at", "created_at"):
        assert internal not in article


def test_public_reads_are_shared_cacheable_with_an_etag_and_304(db, client):
    db.rows.append(_row("newest", "2026-09-03"))
    r = client.get("/api/journal")
    assert r.headers["cache-control"] == "public, max-age=60, s-maxage=300"
    etag = r.headers["etag"]
    again = client.get("/api/journal", headers={"If-None-Match": etag})
    assert again.status_code == 304
    assert again.headers["cache-control"] == "public, max-age=60, s-maxage=300"
    # An edit moves updated_at, so the tag moves too.
    db.rows[0]["updated_at"] = "2026-12-09T00:00:00+00:00"
    assert client.get("/api/journal", headers={"If-None-Match": etag}).status_code == 200
    one = client.get("/api/journal/newest")
    assert one.headers["cache-control"] == "public, max-age=60, s-maxage=300"
    assert client.get("/api/journal/newest", headers={"If-None-Match": one.headers["etag"]}).status_code == 304


def test_a_row_the_contract_refuses_is_skipped_not_a_500(db, client):
    db.rows += [_row("good", "2026-09-03"), _row("bad", "2026-09-02", body=[{"t": "h3", "text": "x"}])]
    r = client.get("/api/journal")
    assert r.status_code == 200
    assert [a["slug"] for a in r.json()["articles"]] == ["good"]
    assert client.get("/api/journal/bad").status_code == 404


def test_an_empty_journal_is_an_empty_list(db, client):
    r = client.get("/api/journal")
    assert r.status_code == 200 and r.json() == {"articles": []}


def test_a_failed_read_is_a_503_that_leaks_nothing(db, client):
    db.fail = True
    for path in ("/api/journal", "/api/journal/newest"):
        r = client.get(path)
        assert r.status_code == 503
        assert "SECRET" not in r.text and "10.0.0.5" not in r.text


# ── public one ──────────────────────────────────────────────────────────


def test_one_article_by_slug(db, client):
    db.rows.append(_row("how-the-knowledge-graph-works", "2026-04-18"))
    r = client.get("/api/journal/how-the-knowledge-graph-works")
    assert r.status_code == 200
    assert r.json()["slug"] == "how-the-knowledge-graph-works"
    assert r.json()["publishedAt"] == "2026-04-18"


@pytest.mark.parametrize("slug", ["missing", "a-draft", "Not-A-Slug", "bad_slug"])
def test_a_missing_draft_or_malformed_slug_is_404(db, client, slug):
    db.rows.append(_row("a-draft", "2026-12-01", published=False))
    r = client.get(f"/api/journal/{slug}")
    assert r.status_code == 404
    assert r.json()["detail"] == "Article not found"


def test_a_malformed_slug_never_reaches_the_database(db, client):
    assert client.get("/api/journal/Not_A_Slug").status_code == 404
    assert db.selects == []


def test_public_routes_need_no_session(db, client, monkeypatch):
    from services import auth_guard

    def deny(*_a, **_k):
        raise HTTPException(status_code=401, detail="no session")

    monkeypatch.setattr(auth_guard, "get_session_user_id", deny)
    monkeypatch.setattr(auth_guard, "require_admin", deny)
    db.rows.append(_row("newest", "2026-09-03"))
    assert client.get("/api/journal").status_code == 200
    assert client.get("/api/journal/newest").status_code == 200


def test_public_routes_are_rate_limited_per_address(db, client, monkeypatch):
    import routes.journal as journal_route
    from services import abuse_limits

    seen = []

    def spy(limit, subject):
        seen.append((limit, subject))

    monkeypatch.setattr(journal_route, "enforce_abuse_limit", spy)
    client.get("/api/journal")
    client.get("/api/journal/x")
    # The test client is not a public address: the shared ceiling applies.
    assert seen == [(abuse_limits.JOURNAL_READ_SHARED, "shared")] * 2


# ── admin ───────────────────────────────────────────────────────────────


def _body(**over):
    body = {
        "tag": "Release",
        "cat": "release",
        "publishedAt": "2026-12-09",
        "art": {"kind": "motif", "motif": "syllabus"},
        "title": "A new release",
        "deck": "What changed.",
        "body": [{"t": "p", "text": "Hello."}, {"t": "ul", "items": ["a", "b"]}],
        "published": True,
    }
    body.update(over)
    return body


def test_admin_list_includes_drafts(db, client):
    db.rows += [_row("live", "2026-09-03"), _row("a-draft", "2026-12-01", published=False)]
    r = client.get("/api/admin/journal")
    assert r.status_code == 200
    arts = r.json()["articles"]
    assert [(a["slug"], a["published"]) for a in arts] == [("a-draft", False), ("live", True)]
    assert arts[0]["cat"] == "product" and arts[0]["publishedAt"] == "2026-12-01"
    assert r.headers["cache-control"] == "private"


def test_admin_upsert_creates_then_replaces_and_audits(db, client):
    r = client.put("/api/admin/journal/new-release", json=_body(published=False))
    assert r.status_code == 200, r.text
    art = r.json()["article"]
    assert art["slug"] == "new-release" and art["published"] is False and art["cat"] == "release"
    assert db.upserts[-1] == {
        "slug": "new-release", "tag": "Release", "category": "release", "published_at": "2026-12-09",
        "art": {"kind": "motif", "motif": "syllabus"}, "title": "A new release", "deck": "What changed.",
        "body": [{"t": "p", "text": "Hello."}, {"t": "ul", "items": ["a", "b"]}], "published": False,
    }
    assert db.audits[-1]["action"] == "journal.upsert"
    assert db.audits[-1]["payload"] == {"created": True, "published_before": None, "published": False}

    r = client.put("/api/admin/journal/new-release", json=_body(title="Renamed"))
    assert r.status_code == 200
    assert r.json()["article"]["title"] == "Renamed"
    assert len(db.rows) == 1
    assert db.audits[-1]["payload"] == {"created": False, "published_before": False, "published": True}
    # Published now: the public list serves it.
    assert [a["slug"] for a in client.get("/api/journal").json()["articles"]] == ["new-release"]


def test_admin_upsert_accepts_a_photo_and_a_matching_body_slug(db, client):
    r = client.put("/api/admin/journal/with-photo",
                   json=_body(slug="with-photo", art={"kind": "photo", "src": "/journal-founding.png"}))
    assert r.status_code == 200, r.text


def test_admin_upsert_round_trips_an_art_style_and_omits_it_when_unset(db, client):
    r = client.put("/api/admin/journal/styled",
                   json=_body(slug="styled", published=True,
                              art={"kind": "motif", "motif": "graph", "style": "ink"}))
    assert r.status_code == 200, r.text
    assert r.json()["article"]["art"] == {"kind": "motif", "motif": "graph", "style": "ink"}
    public = client.get("/api/journal/styled").json()
    assert public["art"] == {"kind": "motif", "motif": "graph", "style": "ink"}
    r = client.put("/api/admin/journal/plain",
                   json=_body(slug="plain", published=True, art={"kind": "motif", "motif": "graph"}))
    assert r.json()["article"]["art"] == {"kind": "motif", "motif": "graph"}


def test_admin_upsert_round_trips_a_body_image_and_omits_an_unset_caption(db, client):
    shot = {"t": "img", "src": "/journal/dashboard-2026-02.webp", "alt": "The first dashboard."}
    captioned = {**shot, "caption": "February 2026."}
    r = client.put("/api/admin/journal/with-shots",
                   json=_body(slug="with-shots", published=True, body=[{"t": "p", "text": "Hello."}, shot, captioned]))
    assert r.status_code == 200, r.text
    assert db.upserts[-1]["body"] == [{"t": "p", "text": "Hello."}, shot, captioned]
    assert client.get("/api/journal/with-shots").json()["body"] == [{"t": "p", "text": "Hello."}, shot, captioned]


@pytest.mark.parametrize(("name", "over"), [
    ("empty art style", {"art": {"kind": "motif", "motif": "graph", "style": ""}}),
    ("blank art style", {"art": {"kind": "motif", "motif": "graph", "style": "  "}}),
    ("blank motif", {"art": {"kind": "motif", "motif": " "}}),
    ("blank paragraph", {"body": [{"t": "p", "text": "   "}]}),
    ("blank heading", {"body": [{"t": "h2", "text": "\t"}]}),
    ("blank list item", {"body": [{"t": "ul", "items": ["a", " "]}]}),
    ("bad block type", {"body": [{"t": "h3", "text": "x"}]}),
    ("block missing text", {"body": [{"t": "p"}]}),
    ("list block with text", {"body": [{"t": "ul", "text": "x"}]}),
    ("empty list", {"body": [{"t": "ul", "items": []}]}),
    ("extra block key", {"body": [{"t": "p", "text": "x", "html": "<b>"}]}),
    ("image without alt", {"body": [{"t": "img", "src": "/a.webp"}]}),
    ("image with a blank alt", {"body": [{"t": "img", "src": "/a.webp", "alt": "  "}]}),
    ("image with a blank caption", {"body": [{"t": "img", "src": "/a.webp", "alt": "x", "caption": " "}]}),
    ("image without src", {"body": [{"t": "img", "alt": "x"}]}),
    ("external image url", {"body": [{"t": "img", "src": "https://cdn.example.com/a.png", "alt": "x"}]}),
    ("protocol-relative image", {"body": [{"t": "img", "src": "//evil.example/a.png", "alt": "x"}]}),
    ("image src not a path", {"body": [{"t": "img", "src": "javascript:alert(1)", "alt": "x"}]}),
    ("image with text", {"body": [{"t": "img", "src": "/a.webp", "alt": "x", "text": "y"}]}),
    ("body not a list", {"body": {"t": "p", "text": "x"}}),
    ("bad category", {"cat": "research"}),
    ("external photo url", {"art": {"kind": "photo", "src": "https://cdn.example.com/a.png"}}),
    ("bad art kind", {"art": {"kind": "video", "src": "/a.mp4"}}),
    ("photo without src", {"art": {"kind": "photo"}}),
    ("motif without motif", {"art": {"kind": "motif", "src": "/a.png"}}),
    ("photo src not a path", {"art": {"kind": "photo", "src": "javascript:alert(1)"}}),
    ("protocol-relative src", {"art": {"kind": "photo", "src": "//evil.example/a.png"}}),
    ("bad date", {"publishedAt": "September 3"}),
    ("blank title", {"title": "   "}),
    ("unknown key", {"time": "4 min"}),
])
def test_admin_upsert_refuses_an_invalid_body(db, client, name, over):
    r = client.put("/api/admin/journal/some-post", json=_body(**over))
    assert r.status_code == 422, name
    assert db.upserts == [] and db.audits == []


@pytest.mark.parametrize("slug", ["Bad-Slug", "bad_slug", "-lead", "trail-", "double--dash"])
def test_admin_upsert_refuses_a_bad_slug(db, client, slug):
    r = client.put(f"/api/admin/journal/{slug}", json=_body())
    assert r.status_code == 422
    assert db.upserts == []


def test_admin_upsert_refuses_a_body_slug_that_differs_from_the_path(db, client):
    r = client.put("/api/admin/journal/one", json=_body(slug="two"))
    assert r.status_code == 422
    assert db.upserts == []


def test_admin_delete(db, client):
    db.rows.append(_row("gone-soon", "2026-09-03"))
    r = client.delete("/api/admin/journal/gone-soon")
    assert r.status_code == 200 and r.json() == {"deleted": "gone-soon"}
    assert db.rows == []
    assert db.audits[-1]["action"] == "journal.delete"
    assert db.audits[-1]["target_id"] == "gone-soon"
    assert client.delete("/api/admin/journal/gone-soon").status_code == 404
    assert client.get("/api/journal/gone-soon").status_code == 404


def test_the_admin_routes_are_admin_only_and_writes_need_the_step_up(monkeypatch, db, client):
    import routes.admin_journal as admin_journal

    def deny(request):
        raise HTTPException(status_code=403, detail="Admin access required")

    monkeypatch.setattr(admin_journal, "require_admin", deny)
    monkeypatch.setattr(admin_journal, "require_admin_recent", deny)
    db.rows.append(_row("live", "2026-09-03"))
    assert client.get("/api/admin/journal").status_code == 403
    assert client.put("/api/admin/journal/live", json=_body()).status_code == 403
    assert client.delete("/api/admin/journal/live").status_code == 403
    assert db.upserts == [] and len(db.rows) == 1


def test_writes_call_the_step_up_not_just_require_admin(monkeypatch, db, client):
    import routes.admin_journal as admin_journal

    calls = []
    monkeypatch.setattr(admin_journal, "require_admin_recent", lambda request: calls.append("recent"))
    client.put("/api/admin/journal/p", json=_body())
    client.delete("/api/admin/journal/p")
    assert calls == ["recent", "recent"]


# ── the migration ───────────────────────────────────────────────────────


def test_the_migration_is_service_only_with_the_contracts_checks():
    sql = MIGRATION.read_text()
    assert "ENABLE ROW LEVEL SECURITY" in sql
    assert "CREATE POLICY" not in sql
    assert "REVOKE ALL ON TABLE public.journal_articles" in sql
    assert "('founding', 'perspective', 'product', 'release')" in sql
    assert "INSERT INTO" not in sql  # the articles are seeded by a later migration
