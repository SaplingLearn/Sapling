"""Bridges: the same idea in two of the student's courses, where they are
strong on one side and weak on the other, so the strong side can teach the
weak one.

Until stored bridges exist, these are found the only way the graph payload
allows: two concepts in different courses whose names match once case,
punctuation and a trailing plural are ignored. That misses
"Binary" ↔ "Bitwise Operations" — the stored cross-course links (and their
one-line "why") are the later migration.

Ported from ``frontend/src/lib/graphMode/bridges.ts``.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from .model import Concept, GraphModel, pct

#: Below this gap the strong side has little to teach.
MIN_GAP = 0.25

_NON_ALNUM = re.compile(r"[^a-z0-9]+")


@dataclass
class Bridge:
    strong: Concept
    weak: Concept
    #: Mastery gap, strong minus weak.
    gap: float
    #: Why they are the same idea; ``None`` until stored bridges carry one.
    why: str | None = None


def normalise_name(name: str) -> str:
    """Case, punctuation and a trailing plural folded away."""
    words = _NON_ALNUM.sub(" ", (name or "").lower()).strip().split()
    return " ".join(
        w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w
        for w in words
    )


def find_bridges(model: GraphModel) -> list[Bridge]:
    """Every name match across two courses with a gap worth teaching across."""
    by_name: dict[str, list[Concept]] = {}
    for c in model.concepts.values():
        key = normalise_name(c.name)
        if not key:
            continue
        by_name.setdefault(key, []).append(c)

    out: list[Bridge] = []
    for group in by_name.values():
        if len({c.course_id for c in group}) < 2:
            continue
        ordered = sorted(group, key=lambda c: -c.p)
        strong = ordered[0]
        for weak in ordered[1:]:
            if weak.course_id == strong.course_id or strong.p - weak.p < MIN_GAP:
                continue
            out.append(Bridge(strong=strong, weak=weak, gap=strong.p - weak.p))
    out.sort(key=lambda b: (-b.gap, b.weak.id))
    return out


def bridge_sentence(bridge: Bridge, course_name) -> str:
    """The one line Clov says about a bridge."""

    def side(c: Concept) -> str:
        return f"{c.name} ({course_name(c.course_id)}, {pct(c.p)}%)"

    why = f" {bridge.why}" if bridge.why else ""
    return (
        f"{side(bridge.strong)} and {side(bridge.weak)} are the same idea.{why} "
        "Starting from what you know makes it quicker to learn."
    )
