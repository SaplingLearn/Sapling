"""The call sites the AST cannot resolve, pinned.

A site whose table, columns or written keys are computed at run time is a hole
in the drift check: nothing compares it with the schema. ``inventory`` records
each one, and ``unresolved_baseline.json`` lists them as
``file::function::aspect -> number of source lines``. The hermetic test fails
when the tree and the file disagree in either direction, so a new unresolvable
call is a reviewed line in a diff instead of a silent gap, and a resolved one
has to leave the list.

Line numbers are not part of a key: an edit above a pinned call must not move
the pin.
"""
from __future__ import annotations

import json
from pathlib import Path

BASELINE = Path(__file__).with_name("unresolved_baseline.json")
_REGENERATE = "python -m tests.schema_drift --write-baseline"


def load_baseline(path: Path = BASELINE) -> dict[str, int]:
    return json.loads(path.read_text(encoding="utf-8"))["unresolved"]


def write_baseline(pins: dict[str, int], path: Path = BASELINE) -> None:
    body = {
        "_": ("Call sites the schema-drift check cannot resolve (tests/schema_drift/pins.py). "
              f"Regenerate from backend/: {_REGENERATE}"),
        "unresolved": dict(sorted(pins.items())),
    }
    path.write_text(json.dumps(body, indent=2) + "\n", encoding="utf-8")


def check_pins(current: dict[str, int], baseline: dict[str, int]) -> list[str]:
    """One message per disagreement between the tree and the baseline."""
    problems = []
    for key in sorted(set(current) | set(baseline)):
        now, pinned = current.get(key, 0), baseline.get(key, 0)
        file, symbol, aspect = key.split("::")
        if now > pinned:
            problems.append(
                f"{file} {symbol}: {now - pinned} new call(s) whose {aspect} the drift check "
                f"cannot resolve ({pinned} pinned, {now} now). Write the name as a literal the "
                "AST can follow; if it is driven by a registry, add the registry to "
                "tests/schema_drift/registries.py. Only then pin it: " + _REGENERATE)
        elif now < pinned:
            problems.append(
                f"{file} {symbol}: {pinned - now} pinned call(s) with an unresolved {aspect} "
                f"are gone or now resolve ({pinned} pinned, {now} now). Drop the stale pin: "
                + _REGENERATE)
    return problems
