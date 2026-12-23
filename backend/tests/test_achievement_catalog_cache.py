"""#598: the live-badge count is cached, and every `achievements` write drops it.

`services/gamification_service.py::_live_catalog_count` is an `lru_cache` over
a global, argument-free read — the denominator in the hero card's "N of M".
CLAUDE.md's #98 rule lets it be cached only with "a matching `clear_*_cache()`
hook that EVERY mutator calls", so these tests pin both halves:

* the cache actually serves the second read (no second round trip), and
* each of the four `achievements` writers really drops it — exercised through
  the admin functions themselves, with the real cache in place, so a hook that
  was deleted or never added fails here rather than at an admin's next publish.

The last test is the static half: it re-derives the list of mutators from the
source instead of trusting the four above to stay the whole list.
"""
import ast
import pathlib

import pytest

from models import AchievementIconBody, CreateAchievementBody
from services import gamification_service
from services.admin import achievements as admin_achievements
from services.admin.errors import Unprocessable
from tests.split_patches import patch_admin

BACKEND = pathlib.Path(__file__).resolve().parent.parent

#: The verbs on a `table(...)` handle that WRITE. A new one here (or a new
#: writer of `achievements`) is what `test_every_achievements_writer...` below
#: re-derives the mutator list from.
WRITE_VERBS = {"insert", "update", "upsert", "delete"}


class _Catalog:
    """A mutable `achievements` table behind the real `page_all` read."""

    def __init__(self, live=2, draft=1):
        self.rows = (
            [{"id": f"live-{i}", "status": "live"} for i in range(live)]
            + [{"id": f"draft-{i}", "status": "draft"} for i in range(draft)]
        )
        self.reads = 0

    def table(self, name):
        assert name == "achievements", name
        return self

    # `page_all` calls exactly this.
    def select_with_count(self, _columns, *, filters=None, order=None,
                          limit=None, offset=0, **_kw):
        self.reads += 1
        assert filters == {"status": "eq.live"}, filters
        live = [r for r in self.rows if r["status"] == "live"]
        page = live[offset:offset + (limit or len(live))]
        return page, len(live)

    def publish(self, achievement_id="new-1"):
        self.rows.append({"id": achievement_id, "status": "live"})


@pytest.fixture
def catalog(monkeypatch):
    cat = _Catalog()
    monkeypatch.setattr(gamification_service, "table", cat.table)
    return cat


class TestTheCacheHolds:
    def test_the_count_is_read_once_per_process(self, catalog):
        assert gamification_service.live_achievement_count() == 2
        assert gamification_service.live_achievement_count() == 2
        assert gamification_service.live_achievement_count() == 2
        assert catalog.reads == 1

    def test_a_write_nobody_tells_it_about_is_stale(self, catalog):
        """Why the hook is load-bearing rather than belt-and-braces."""
        assert gamification_service.live_achievement_count() == 2
        catalog.publish()
        assert gamification_service.live_achievement_count() == 2
        gamification_service.clear_achievement_catalog_cache()
        assert gamification_service.live_achievement_count() == 3

    def test_read_me_inputs_uses_the_cached_count(self, catalog, monkeypatch):
        """The denominator on the card is the cached value, not a fresh read."""
        def tables(name):
            if name == "achievements":
                return catalog.table(name)
            handle = _Empty()
            if name == "users":
                handle.rows = [{"total_xp": 10, "level": 2}]
            return handle

        monkeypatch.setattr(gamification_service, "table", tables)
        first = gamification_service.read_me_inputs("u1")
        second = gamification_service.read_me_inputs("u1")
        assert first.total_count == second.total_count == 2
        assert catalog.reads == 1


class _Empty:
    """A `users`/`user_achievements` handle with nothing in it."""

    rows: list = []

    def select(self, *_a, **_k):
        return self.rows

    def select_with_count(self, *_a, **_k):
        return [], 0


class TestEveryMutatorInvalidates:
    """Each admin writer, run for real, with the real cache behind it."""

    def _warm(self, catalog):
        assert gamification_service.live_achievement_count() == 2
        catalog.publish()

    def _after(self):
        return gamification_service.live_achievement_count()

    def test_create_achievement(self, catalog):
        self._warm(catalog)
        with patch_admin("table") as t, patch_admin("log_admin_action"):
            t.return_value.insert.return_value = [{"id": "new-1"}]
            admin_achievements.create_achievement(
                CreateAchievementBody(name="N", slug="n"), actor="admin1",
            )
        # `achievements.status` DEFAULTs to 'live' and the insert sends none,
        # so a create always moves the denominator.
        assert self._after() == 3

    def test_update_achievement_publishing_a_draft(self, catalog):
        self._warm(catalog)
        with patch_admin("table"), patch_admin("log_admin_action"):
            admin_achievements.update_achievement(
                "draft-0", {"status": "live"}, actor="admin1",
            )
        assert self._after() == 3

    def test_update_achievement_unpublishing(self, catalog):
        """live -> draft is the other direction of the same write."""
        assert gamification_service.live_achievement_count() == 2
        catalog.rows[0]["status"] = "draft"
        with patch_admin("table"), patch_admin("log_admin_action"):
            admin_achievements.update_achievement(
                "live-0", {"status": "draft"}, actor="admin1",
            )
        assert self._after() == 1

    def test_update_achievement_refused_before_the_write_keeps_the_cache(
        self, catalog,
    ):
        """A 422 never touched the table, so it must not pay a re-read."""
        assert gamification_service.live_achievement_count() == 2
        with patch_admin("table"), patch_admin("log_admin_action"), \
             pytest.raises(Unprocessable):
            admin_achievements.update_achievement(
                "live-0", {"status": "published"}, actor="admin1",
            )
        catalog.publish()
        assert gamification_service.live_achievement_count() == 2
        assert catalog.reads == 1

    def test_upload_icon(self, catalog):
        self._warm(catalog)
        with patch_admin("table"), patch_admin("log_admin_action"), \
             patch_admin("upload_achievement_icon", return_value="https://cdn/i.png"):
            admin_achievements.upload_icon(
                "00000000-0000-4000-8000-000000000001",  # AUD-P5-04: a UUID
                AchievementIconBody(file_base64="AA==", content_type="image/png"),
                actor="admin1",
            )
        assert self._after() == 3

    def test_delete_achievement(self, catalog):
        assert gamification_service.live_achievement_count() == 2
        catalog.rows = [r for r in catalog.rows if r["id"] != "live-1"]
        with patch_admin("table"), patch_admin("log_admin_action"):
            admin_achievements.delete_achievement("live-1", actor="admin1")
        assert self._after() == 1


def _achievements_writers(path: pathlib.Path) -> dict[str, bool]:
    """{function name: does it call the clear hook} for every writer of
    `table("achievements")` in `path`."""
    tree = ast.parse(path.read_text())
    out: dict[str, bool] = {}
    for fn in ast.walk(tree):
        if not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        writes = clears = False
        for node in ast.walk(fn):
            if not isinstance(node, ast.Call):
                continue
            func = node.func
            if (isinstance(func, ast.Name)
                    and func.id == "clear_achievement_catalog_cache"):
                clears = True
            if not isinstance(func, ast.Attribute) or func.attr not in WRITE_VERBS:
                continue
            inner = func.value
            if (isinstance(inner, ast.Call) and isinstance(inner.func, ast.Name)
                    and inner.func.id == "table" and inner.args
                    and isinstance(inner.args[0], ast.Constant)
                    and inner.args[0].value == "achievements"):
                writes = True
        if writes:
            out[fn.name] = clears
    return out


def test_every_achievements_writer_in_the_repo_clears_the_cache():
    """The mutator list is re-derived, not trusted (#98: EVERY mutator).

    A new writer of the `achievements` table — wherever it lands — fails this
    until it drops the cached count, which is the only thing standing between
    an added badge and a hero card that renders "3 of 40" forever on every
    replica that did not serve the write.
    """
    writers: dict[str, dict[str, bool]] = {}
    for path in sorted(BACKEND.glob("**/*.py")):
        rel = path.relative_to(BACKEND).as_posix()
        if rel.startswith(("tests/", "venv/", "scripts/")):
            continue
        found = _achievements_writers(path)
        if found:
            writers[rel] = found

    assert writers, "the AST walk found no achievements writers at all"
    # Today every one of them lives in the admin wiki's own module.
    assert set(writers) == {"services/admin/achievements.py"}, writers
    assert writers["services/admin/achievements.py"] == {
        "create_achievement": True,
        "update_achievement": True,
        "upload_icon": True,
        "delete_achievement": True,
    }
