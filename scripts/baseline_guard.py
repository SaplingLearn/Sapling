#!/usr/bin/env python3
"""Baseline guard: no ratchet baseline may grow in a pull request.

Every ratchet in the repo keeps a JSON baseline of today's offenders (type
errors per file, complexity ceilings, eslint suppressions, ...). Each ratchet
stops new code from adding to its baseline, but none of them stops a branch
from rewriting the baseline itself: `_count_ratchet.py` says "delete the file,
then --shrink", and in #866 type_baseline.json went from 361 to 428 errors
that way with nothing in CI to notice. This guard is that check.

It compares each file in BASELINES at the PR's merge base with the PR head
(the working tree by default; in CI that is the merge commit). Every number in
a baseline is a ceiling, so the files are compared as trees of numbers, keyed
by their JSON path (a string such as a `_comment` is not compared):

  grown    a number that is higher at the head than at the base;
  new      a number at a path the base does not have (a new key, a new file,
           or a whole new baseline file).

Either one fails the run, naming the file and the entry. Lowering a number,
removing an entry and deleting a baseline file are all fine.

The escape hatch, for a growth that is deliberate (a new ratchet's first
baseline, a file rename that moves its entries to new keys, a lint rule a
dependency bump adds): put the `baseline-growth-ok` label on the PR, and say
why in its description. The workflow (.github/workflows/baseline-guard.yml)
re-runs when a label is added or removed and passes `--allow-growth`, which
still prints every growth but exits 0.

Usage, from anywhere in the repo:

    python3 scripts/baseline_guard.py --base origin/main
    python3 scripts/baseline_guard.py --base origin/main --head HEAD
    python3 scripts/baseline_guard.py --base origin/main --allow-growth

Standard library only, so it runs on a bare runner. Its unit tests are
backend/tests/test_baseline_guard.py.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
LABEL = "baseline-growth-ok"

# Every ratchet baseline, with the script that reads it. All of them hold
# ceilings, so "higher" or "new" is growth for every one.
BASELINES: dict[str, str] = {
    "backend/type_baseline.json": "backend/scripts/type_ratchet.py (pyright errors per file::rule)",
    "backend/lint_baseline.json": "backend/scripts/lint_ratchet.py (ruff ASYNC/B/BLE per file::rule)",
    "backend/code_size_baseline.json": "backend/scripts/code_size_ratchet.py (complexity + route-file ceilings)",
    "backend/tests/schema_drift/unresolved_baseline.json": "backend/tests/schema_drift (unresolvable DB call sites)",
    "frontend/eslint-suppressions.json": "eslint bulk suppressions (file > rule > count)",
    "frontend/hardcode-baseline.json": "frontend/scripts/hardcode-ratchet.mjs (design values per file::category)",
    "frontend/max-lines-baseline.json": "frontend/scripts/max_lines_ratchet.mjs (per-file line ceilings)",
    "frontend/complexity-baseline.json": "frontend/scripts/complexity_ratchet.mjs (per-function ceilings)",
}

# Tracked JSON files whose names look like a baseline but are not a ratchet's
# ceilings. backend/tests/test_baseline_guard.py fails when a tracked
# `*baseline*.json` / `*suppressions*.json` is in neither table, so a new
# ratchet cannot be left unguarded by accident.
NOT_RATCHETS: dict[str, str] = {
    "backend/tests/evals/baselines.json": "eval score floors: a higher number is a better score, not more debt",
    ".claude/skills/ui-ux-pro-max/scripts/tests/fixtures/relevance-baseline.json": "a vendored skill's test fixture",
    "docs/security/audit-1203/evidence/phase-4/baseline-sec-matrix.json": "a frozen audit evidence snapshot",
    "docs/security/audit-1203/evidence/phase-4/baseline-sec-oracles.json": "a frozen audit evidence snapshot",
}


@dataclass(frozen=True)
class Growth:
    file: str
    entry: str  # the JSON path, segments joined with " > "
    was: float | None  # None: the entry is new
    now: float

    def __str__(self) -> str:
        if self.was is None:
            return f"{self.file}: new entry {self.entry} = {_fmt(self.now)}"
        return f"{self.file}: {self.entry} grew {_fmt(self.was)} -> {_fmt(self.now)}"


def _fmt(n: float) -> str:
    return str(int(n)) if float(n).is_integer() else str(n)


def flatten(doc: object, prefix: tuple[str, ...] = ()) -> dict[tuple[str, ...], float]:
    """Every number in a JSON document, keyed by its path. Strings, booleans
    and nulls are not ceilings and are left out."""
    out: dict[tuple[str, ...], float] = {}
    if isinstance(doc, dict):
        for key, value in doc.items():
            out.update(flatten(value, (*prefix, str(key))))
    elif isinstance(doc, list):
        for i, value in enumerate(doc):
            out.update(flatten(value, (*prefix, f"[{i}]")))
    elif isinstance(doc, (int, float)) and not isinstance(doc, bool):
        out[prefix] = doc
    return out


def compare(file: str, base: object | None, head: object | None) -> list[Growth]:
    """The growths from ``base`` to ``head`` (parsed JSON; None = the file is
    absent on that side). Shrinking and removal are not reported."""
    if head is None:
        return []
    before = flatten(base) if base is not None else {}
    after = flatten(head)
    found = []
    for path, now in sorted(after.items()):
        was = before.get(path)
        if was is None or now > was:
            found.append(Growth(file, " > ".join(path) or "(root)", was, now))
    return found


def _git(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["git", *args], cwd=REPO, capture_output=True, text=True)


def _at(ref: str | None, path: str) -> object | None:
    """The parsed file at ``ref`` (None = the working tree), or None when the
    file does not exist there."""
    if ref is None:
        local = REPO / path
        return json.loads(local.read_text(encoding="utf-8")) if local.exists() else None
    shown = _git("show", f"{ref}:{path}")
    if shown.returncode != 0:
        # Absent at that commit; any other git failure was caught when the
        # ref was resolved.
        return None
    return json.loads(shown.stdout)


def _resolve(ref: str) -> str:
    done = _git("rev-parse", "--verify", f"{ref}^{{commit}}")
    if done.returncode != 0:
        raise SystemExit(f"baseline_guard: cannot resolve {ref!r}: {done.stderr.strip()}")
    return done.stdout.strip()


def merge_base(base: str, head: str | None) -> str:
    done = _git("merge-base", _resolve(base), _resolve(head or "HEAD"))
    if done.returncode != 0:
        raise SystemExit(
            f"baseline_guard: no merge base between {base!r} and {head or 'HEAD'!r} "
            "(a shallow clone? fetch with fetch-depth: 0)"
        )
    return done.stdout.strip()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.strip().splitlines()[0])
    parser.add_argument("--base", required=True, help="the PR's base branch, e.g. origin/main")
    parser.add_argument("--head", help="the PR head commit (default: the working tree)")
    parser.add_argument(
        "--allow-growth", action="store_true",
        help=f"report growth but exit 0 (the `{LABEL}` label)",
    )
    args = parser.parse_args(argv)

    since = merge_base(args.base, args.head)
    growths: list[Growth] = []
    for path in BASELINES:
        growths += compare(path, _at(since, path), _at(args.head, path))

    where = f"merge base {since[:12]} -> {args.head or 'working tree'}"
    if not growths:
        print(f"baseline_guard: OK, no baseline grew ({len(BASELINES)} files, {where})")
        return 0
    noun = "entry" if len(growths) == 1 else "entries"
    print(f"baseline_guard: {len(growths)} baseline {noun} grew ({where}):")
    for g in growths:
        print(f"  {g}")
    if args.allow_growth:
        print(f"baseline_guard: allowed by the `{LABEL}` label")
        return 0
    print(
        "\nFix the new offences instead of baselining them. If the growth is deliberate\n"
        f"(a new ratchet, a rename that moves entries), add the `{LABEL}` label to the PR\n"
        "and say why in its description."
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
