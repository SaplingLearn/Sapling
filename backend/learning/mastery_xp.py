"""XP as a measure of what a student knows (quiz v2 §9.4).

``mastery_xp = round(1000 x Σ shown_mastery(node))`` over every concept on the
student's knowledge graph, subject roots excluded.

The change this makes is not cosmetic. Activity XP answered "how much have
you done"; this answers "how much do you know", and the two behave
differently in the ways that matter:

* **It can go down.** A wrong answer lowers belief, and decay between
  sessions lowers it again, so the number falls. That is the point: XP that
  only ever rises is a record of attendance.
* **It cannot be farmed.** Re-answering a concept you have mastered adds
  nothing, because a mastered concept is already worth its full 1,000.
* **It is never the source of truth.** It is DERIVED from the learner model,
  read-only, every time. Nothing here writes a belief, and a number that
  disagrees with the graph is a bug in `shown_mastery`, not here (which is
  why both read the same function).
* **It cannot go below zero**, being a sum of non-negative numbers.

A mastered concept is worth 1,000. A concept that moves from 52% to 64% is
worth 120 more — one question earning a meaningful amount without pretending
a single answer moved mastery by five points.

Pure: arithmetic over learner state. No I/O, no model, no database, no write.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping

from learning.shown_mastery import shown_mastery

#: Spec §9.4: a mastered concept is worth this much XP. The whole scale.
XP_PER_MASTERED_CONCEPT = 1000


def mastery_xp(nodes: Iterable[Mapping], states: Mapping[str, object]) -> int:
    """The student's total mastery XP.

    ``nodes`` are the student's ``graph_nodes`` rows (``id``,
    ``is_subject_root``); ``states`` maps node id to the decayed
    ``LearnerState``. A node with no state contributes nothing.

    Subject roots are excluded because they are not concepts — a root is the
    heading "Cell Biology", and counting it would pay a student for the shape
    of their graph rather than for what they know.
    """
    total = 0.0
    for node in nodes:
        if node.get("is_subject_root"):
            continue
        node_id = node.get("id")
        if not isinstance(node_id, str):
            continue
        total += shown_mastery(states.get(node_id))
    return round(XP_PER_MASTERED_CONCEPT * total)


def xp_for_mastery(value: float) -> int:
    """The XP one concept's shown mastery is worth — for the per-answer
    delta the feedback card shows ("52% → 64%, +120 XP")."""
    return round(XP_PER_MASTERED_CONCEPT * value)


__all__ = ["XP_PER_MASTERED_CONCEPT", "mastery_xp", "xp_for_mastery"]
