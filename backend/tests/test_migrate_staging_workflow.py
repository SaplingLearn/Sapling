"""The staging migration job must never pass without migrating (#651).

With no `STAGING_SUPABASE_DB_URL` its preflight used to log a notice, set a
skip output and exit 0: a merge that changed the schema showed green with
nothing applied. These tests run the workflow's own shell, not a copy of it.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github" / "workflows" / "migrate-staging.yml"

pytestmark = pytest.mark.skipif(shutil.which("bash") is None, reason="needs bash")


def _steps() -> dict[str, dict]:
    doc = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))
    return {s["name"]: s for s in doc["jobs"]["migrate"]["steps"] if "name" in s}


def _run_preflight(tmp_path: Path, url: str) -> tuple[subprocess.CompletedProcess, str]:
    preflight = next(s for n, s in _steps().items() if n.startswith("Preflight"))
    output = tmp_path / "github_output"
    output.touch()
    # The step calls `python`; make that this interpreter. A wrapper, not a
    # symlink: a symlinked venv python no longer finds its site-packages.
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    shim = bin_dir / "python"
    shim.write_text(f'#!/bin/sh\nexec "{sys.executable}" "$@"\n')
    shim.chmod(0o755)
    env = {
        **os.environ,
        "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
        "SUPABASE_DB_URL": url,
        "GITHUB_OUTPUT": str(output),
    }
    # How the Actions runner invokes a `run:` block with no `shell:` key.
    result = subprocess.run(
        ["bash", "-e", "-c", preflight["run"]],
        cwd=ROOT,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )
    return result, output.read_text()


def test_a_missing_secret_fails_the_job_and_says_what_to_set(tmp_path):
    result, output = _run_preflight(tmp_path, "")
    assert result.returncode != 0
    assert "::error::STAGING_SUPABASE_DB_URL is not set" in result.stdout
    assert "SESSION-mode pooler URI on port 5432" in result.stdout
    assert output == "", "no skip output: a later step could turn this green again"


def test_a_set_secret_goes_on_to_the_ledger_check(tmp_path):
    """Port 1 refuses at once: the step got past the secret check and connected."""
    result, _ = _run_preflight(tmp_path, "postgresql://u:p@127.0.0.1:1/postgres?connect_timeout=2")
    assert result.returncode != 0, "an unreachable database must be red too"
    assert "STAGING_SUPABASE_DB_URL is not set" not in result.stdout
    assert "OperationalError" in result.stderr


def test_apply_runs_unconditionally_after_the_preflight():
    names = list(_steps())
    apply = _steps()["Apply"]
    assert "if" not in apply
    assert "continue-on-error" not in apply
    assert "python -m db.migrate" in apply["run"]
    preflight = next(n for n in names if n.startswith("Preflight"))
    assert names.index(preflight) < names.index("Apply")
