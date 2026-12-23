"""scripts/baseline_guard.py: no ratchet baseline may grow in a PR.

The compare logic is pure (parsed JSON in, growths out), so it is tested on
in-memory documents; the last tests pin the guard's file list to the
baselines actually tracked in the repo.
"""

from __future__ import annotations

import fnmatch
import importlib.util
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("baseline_guard", REPO / "scripts" / "baseline_guard.py")
assert _spec and _spec.loader
guard = importlib.util.module_from_spec(_spec)
# @dataclass reads its module from sys.modules while the class is built.
sys.modules.setdefault("baseline_guard", guard)
_spec.loader.exec_module(guard)

F = "backend/type_baseline.json"


def _entries(growths):
    return [(g.entry, g.was, g.now) for g in growths]


def test_unchanged_is_clean():
    doc = {"a.py::rule": 3, "b.py::rule": 1}
    assert guard.compare(F, doc, dict(doc)) == []


def test_a_higher_count_is_growth():
    found = guard.compare(F, {"a.py::rule": 3, "b.py::rule": 1}, {"a.py::rule": 4, "b.py::rule": 1})
    assert _entries(found) == [("a.py::rule", 3, 4)]
    assert str(found[0]) == f"{F}: a.py::rule grew 3 -> 4"


def test_a_lower_count_is_fine():
    assert guard.compare(F, {"a.py::rule": 3}, {"a.py::rule": 1}) == []


def test_a_new_key_is_growth():
    found = guard.compare(F, {"a.py::rule": 3}, {"a.py::rule": 3, "c.py::rule": 2})
    assert _entries(found) == [("c.py::rule", None, 2)]
    assert str(found[0]) == f"{F}: new entry c.py::rule = 2"


def test_a_removed_key_is_fine():
    assert guard.compare(F, {"a.py::rule": 3, "b.py::rule": 1}, {"a.py::rule": 3}) == []


def test_a_deleted_file_is_fine():
    assert guard.compare(F, {"a.py::rule": 3}, None) == []


def test_a_new_file_is_growth_for_every_entry():
    found = guard.compare(F, None, {"a.py::rule": 3, "b.py::rule": 1})
    assert _entries(found) == [("a.py::rule", None, 3), ("b.py::rule", None, 1)]


def test_a_rewritten_file_reports_only_what_grew():
    """The #866 shape: delete the baseline, `--shrink` it back with more in it."""
    base = {"a.py::rule": 3, "b.py::rule": 2, "gone.py::rule": 5}
    head = {"a.py::rule": 3, "b.py::rule": 4, "new.py::rule": 1}
    assert _entries(guard.compare(F, base, head)) == [
        ("b.py::rule", 2, 4),
        ("new.py::rule", None, 1),
    ]


def test_nested_formats_compare_by_path():
    """eslint-suppressions.json is file > rule > {count}; code_size_baseline.json
    nests its ceilings under a section. Both compare leaf by leaf."""
    base = {"src/A.tsx": {"no-explicit-any": {"count": 2}}}
    head = {
        "src/A.tsx": {"no-explicit-any": {"count": 3}, "no-restricted-syntax": {"count": 1}},
        "src/B.tsx": {"no-explicit-any": {"count": 1}},
    }
    assert _entries(guard.compare("frontend/eslint-suppressions.json", base, head)) == [
        ("src/A.tsx > no-explicit-any > count", 2, 3),
        ("src/A.tsx > no-restricted-syntax > count", None, 1),
        ("src/B.tsx > no-explicit-any > count", None, 1),
    ]
    sized_base = {"_comment": "x", "complexity": {"m.py::f": 18}, "route_file_lines": {}}
    sized_head = {"_comment": "y", "complexity": {"m.py::f": 17}, "route_file_lines": {"routes/r.py": 700}}
    assert _entries(guard.compare("backend/code_size_baseline.json", sized_base, sized_head)) == [
        ("route_file_lines > routes/r.py", None, 700),
    ]


def test_comments_and_non_numbers_are_not_compared():
    base = {"_comment": "old", "flag": False, "n": None}
    head = {"_comment": "a new, longer comment", "flag": True, "n": None, "other": "text"}
    assert guard.compare(F, base, head) == []


def test_main_fails_on_growth_and_the_label_lets_it_through(monkeypatch, capsys):
    docs = {"base": {"a.py::rule": 1}, None: {"a.py::rule": 2}}
    monkeypatch.setattr(guard, "BASELINES", {F: "test"})
    monkeypatch.setattr(guard, "merge_base", lambda base, head: "base")
    monkeypatch.setattr(guard, "_at", lambda ref, path: docs[ref])

    assert guard.main(["--base", "origin/main"]) == 1
    out = capsys.readouterr().out
    assert f"{F}: a.py::rule grew 1 -> 2" in out and guard.LABEL in out

    assert guard.main(["--base", "origin/main", "--allow-growth"]) == 0
    assert "allowed by the" in capsys.readouterr().out

    docs[None] = {"a.py::rule": 1}
    assert guard.main(["--base", "origin/main"]) == 0
    assert "OK, no baseline grew" in capsys.readouterr().out


def _tracked() -> list[str]:
    try:
        done = subprocess.run(["git", "ls-files"], cwd=REPO, capture_output=True, text=True, check=True)
    except (OSError, subprocess.CalledProcessError):
        pytest.skip("not a git checkout")
    return done.stdout.splitlines()


def test_every_tracked_baseline_is_guarded_or_named_as_not_a_ratchet():
    """A new ratchet's baseline is guarded from its first PR, not forgotten."""
    names = ("*baseline*.json", "*suppressions*.json")
    looks_like = {p for p in _tracked() if any(fnmatch.fnmatch(Path(p).name, n) for n in names)}
    unlisted = looks_like - set(guard.BASELINES) - set(guard.NOT_RATCHETS)
    assert not unlisted, (
        f"add these to BASELINES or NOT_RATCHETS (with the reason) in scripts/baseline_guard.py: {sorted(unlisted)}"
    )


def test_every_listed_file_exists():
    tracked = set(_tracked())
    missing = sorted(p for p in [*guard.BASELINES, *guard.NOT_RATCHETS] if p not in tracked)
    assert not missing, f"listed in scripts/baseline_guard.py but not tracked: {missing}"
