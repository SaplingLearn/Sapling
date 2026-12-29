"""The post-merge staging check goes red on what the migrate job can miss (#651)."""

from __future__ import annotations

from pathlib import Path

import pytest
import yaml

from db.migrate import MIGRATIONS_DIR, discover_migrations
from scripts import check_staging_ledger as ledger

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github" / "workflows" / "staging-ledger.yml"
FILES = ["0001_a.sql", "20260101000000_b.sql"]


@pytest.fixture
def staging(monkeypatch):
    """Serve successive ledger reads and run the clock without sleeping."""
    clock = {"now": 0.0}
    monkeypatch.setattr(ledger.time, "monotonic", lambda: clock["now"])
    monkeypatch.setattr(ledger.time, "sleep", lambda s: clock.update(now=clock["now"] + s))

    def serve(*reads):
        seen = list(reads)
        # The last read repeats, like a ledger nothing is writing to.
        monkeypatch.setattr(ledger, "read_ledger", lambda _url: seen.pop(0) if len(seen) > 1 else seen[0])
        return clock

    return serve


def test_a_matching_ledger_passes_at_once(staging):
    clock = staging(set(FILES))
    assert ledger.check("url", FILES, wait=600) == 0
    assert clock["now"] == 0


def test_a_pending_file_is_red_and_named(staging, capsys):
    staging({FILES[0]})
    assert ledger.check("url", FILES, wait=0) == 1
    assert f"::error::pending on staging: {FILES[1]}" in capsys.readouterr().out


def test_it_waits_for_the_migrate_job_started_by_the_same_push(staging):
    staging({FILES[0]}, {FILES[0]}, set(FILES))
    assert ledger.check("url", FILES, wait=600) == 0


def test_the_wait_ends(staging):
    clock = staging({FILES[0]})
    assert ledger.check("url", FILES, wait=600) == 1
    assert 600 <= clock["now"] < 600 + 2 * ledger.POLL_SECONDS


@pytest.mark.parametrize("recorded", [{*FILES, "0009_gone.sql"}, {FILES[0], "0009_gone.sql"}])
def test_an_orphan_is_red_without_waiting(staging, capsys, recorded):
    clock = staging(recorded)
    assert ledger.check("url", FILES, wait=600) == 1
    assert clock["now"] == 0
    assert "not in the repo: 0009_gone.sql" in capsys.readouterr().out


def test_no_ledger_is_red(staging):
    staging(None)
    assert ledger.check("url", FILES, wait=600) == 1


def test_a_missing_secret_is_red(monkeypatch, capsys):
    monkeypatch.setenv("SUPABASE_DB_URL", "")
    assert ledger.main([]) != 0
    assert "::error::" in capsys.readouterr().out


def test_main_compares_every_migration_in_the_repo(monkeypatch):
    names = {p.name for p in discover_migrations(MIGRATIONS_DIR)}
    monkeypatch.setenv("SUPABASE_DB_URL", "url")
    monkeypatch.setattr(ledger, "read_ledger", lambda _url: names)
    assert ledger.main([]) == 0
    monkeypatch.setattr(ledger, "read_ledger", lambda _url: names - {max(names)})
    assert ledger.main([]) == 1


def test_the_workflow_runs_on_every_push_to_main_and_cannot_be_skipped():
    doc = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))
    # YAML 1.1 reads the bare key `on` as True.
    assert doc[True]["push"] == {"branches": ["main"]}, "a paths filter would hide an old pending file"
    job = doc["jobs"]["check"]
    assert job["environment"] == "staging"
    step = job["steps"][-1]
    assert "scripts/check_staging_ledger.py" in step["run"]
    for scope in (job, *job["steps"]):
        assert "continue-on-error" not in scope
    assert all("if" not in s for s in job["steps"])
