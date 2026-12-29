"""Shared by the local seed tests (#927)."""

from datetime import datetime, timedelta, timezone

import pytest

import db.seed_local_rich as rich
from db import local_study_data as data, seed_helpers as h, seed_local_owner as owner_seed
from services import local_seed_watcher as watcher, profiles
from services.encryption import encrypt
from tests.seed_memory_db import MemoryDatabase, use_study_seed


NOW = datetime(2026, 11, 12, 15, 30, tzinfo=timezone(timedelta(hours=-5)))
OWNER = "user_1"


def _enrolled(**overrides):
    return {
        c.key: overrides.get(c.key) or data.Enrolled(f"enr-{c.key}", f"off-{c.key}")
        for c in data.CLASSES
    }


def _plan(now=NOW, owner=OWNER, **overrides):
    return data.plan(now, owner, _enrolled(**overrides))


@pytest.fixture(scope="module")
def rows():
    return _plan()


GOOGLE = "user_1001"


def _account(user_id, **fields):
    """A users row as Google sign-in leaves it: google id set, not deleted, not onboarded."""
    return {"id": user_id, "google_id": user_id.removeprefix("user_"),
            "deleted_at": None, "onboarding_completed": False, **fields}


def build_db(monkeypatch) -> MemoryDatabase:
    """One new Google account beside the fixture accounts, every seed module
    pointed at the same in-memory database (tests/test_local_seed_reseed.py
    builds on it too)."""
    database = MemoryDatabase()
    for module in (rich, h, owner_seed, profiles, watcher):
        monkeypatch.setattr(module, "table", database.table)
    use_study_seed(monkeypatch, database)  # a first seed writes the study dataset too
    database.rows["roles"] = [{"id": "11111111-2222-4333-8444-555555555555", "slug": "admin"}]
    database.rows["users"] = [
        _account(GOOGLE, email=encrypt("me@bu.edu"), is_approved=True),
        # Fixture accounts: the rich seed's, the staging seed's, the integration
        # lane's. Given google ids here so the id prefix alone must keep them out.
        _account("rich-user-new", google_id="g-rich"),
        _account("seed-user-1", google_id="g-seed"),
        _account("it-user-71476fdfa7d5", google_id="g-it"),
        # SQL LIKE's `_` matches any character; the prefix check must not.
        _account("users-lookalike", google_id="g-lookalike"),
    ]
    database.rows["user_profiles"] = [{"user_id": GOOGLE, "name": encrypt("Real Me")}]
    return database
