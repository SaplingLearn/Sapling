"""An answer's mastery lines (spec §7): what its evidence did, as the student
reads it under "Why?".

This only DESCRIBES a write. The write itself is `wire._commit_evidence` →
`apply_graph_update`, the one place the quiz moves mastery; that closure calls
`before` ahead of its write and `after` behind it, and hands both the reads
they need as arguments, so this module touches no table and imports no
learning code but the shown-mastery rule.

Neither function raises. A read that only describes a change must never stop
one, and after the evidence is committed it must never turn a written answer
into an error: a failed read is logged and the answer says mastery moved
without listing concepts.
"""

from __future__ import annotations

import logging

logger = logging.getLogger(__name__)


def before(named_concepts, user_id: str, node_ids: list) -> list[dict]:
    """Id, name and SHOWN mastery of an answer's concepts, before its write.

    `named_concepts` is `wire._named_concepts`. Read first because afterwards
    the numbers the student was looking at are gone.
    """
    try:
        return named_concepts(user_id, list(dict.fromkeys(str(n) for n in node_ids if n)))
    except Exception:  # noqa: BLE001 - a read that only describes the change never blocks the write
        logger.warning("quiz_v2: could not read mastery before an answer's evidence",
                       exc_info=True)
        return []


def after(read_states, user_id: str, known: list[dict], changes: list | None) -> list[dict]:
    """The writer's changes as the wire's lines: concept_id, name, before, after.

    `known` is what `before` answered, in the item's own order. `before` and
    `after` are both shown mastery (`learning.shown_mastery`: mastered is
    exactly 1.0, a concept with no graded answer of its own is 0.0), the
    number the tiles draw, never the raw belief `apply_graph_update` reports.

    The writer's changes decide WHICH concepts have a line: it names a change
    by the concept's NAME, one per observation, and a concept whose evidence
    it skipped is not listed. One line per concept; a concept no longer on
    the student's graph has none.
    """
    moved = {str(change.get("concept") or "") for change in changes or []}
    kept = [k for k in known if k["name"] in moved]
    if not kept:
        return []
    try:
        from learning.shown_mastery import shown_mastery

        states = read_states(user_id, [k["concept_id"] for k in kept])
        return [
            {"concept_id": k["concept_id"], "name": k["name"], "before": k["mastery"],
             "after": shown_mastery(states.get(k["concept_id"]))}
            for k in kept
        ]
    except Exception:  # noqa: BLE001 - the evidence is already written; only its description is lost
        logger.warning("quiz_v2: could not read mastery after an answer's evidence",
                       exc_info=True)
        return []
