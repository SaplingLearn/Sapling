"""The one measure Graph Mode reads a concept by: the learner model's skill.

The dashboard this screen morphs out of draws each concept by its ``skill``
(``GET /api/graph`` sends it and the browser's ``lib/levels.ts::applySkill``
makes it the node's score and tier), so Graph Mode reads the same number and
the same cuts, or a concept would change level on the way across:

    Not started      no graded answer yet        tier ``unexplored``, score 0
    Getting started  below 30%                   tier ``struggling``
    Developing       30% to 79%                  tier ``learning``
    Proficient       80% and up                  tier ``mastered``

``apply_skill`` is ``applySkill``'s twin: each concept's ``mastery_score`` and
``mastery_tier`` become its skill's, the stored ones stay beside them as
``map_mastery_score`` / ``map_mastery_tier``, a course hub's score is its
concepts' mean again and ``stats`` counts the new tiers. ``skill`` and
``skill_mastered`` (the Mastered badge) stay on the node for the card.
"""

from __future__ import annotations

from learning.bkt import band, stored_score

#: The tier each level is drawn as (``lib/levels.ts::LEVEL_TIER``).
LEVEL_TIER: dict[str, str] = {
    "not_started": "unexplored",
    "novice": "struggling",
    "develop": "learning",
    "profic": "mastered",
}

_TIERS: tuple[str, ...] = ("mastered", "learning", "struggling", "unexplored")


def level_for(skill) -> str:
    """A measured belief's level; no belief is Not started."""
    if not isinstance(skill, (int, float)) or isinstance(skill, bool) or skill != skill:
        return "not_started"
    return band(stored_score(skill))


def apply_skill(graph: dict) -> dict:
    """Make each concept's skill its score and tier, in place. A graph whose
    concepts carry no ``skill`` key is returned as it came."""
    nodes = graph.get("nodes") or []
    concepts = [n for n in nodes if not n.get("is_subject_root")]
    if not any("skill" in n for n in concepts):
        return graph
    for n in concepts:
        if "skill" not in n:
            continue
        level = level_for(n["skill"])
        n["map_mastery_score"] = n.get("mastery_score")
        n["map_mastery_tier"] = n.get("mastery_tier")
        n["mastery_score"] = 0.0 if level == "not_started" else stored_score(n["skill"])
        n["mastery_tier"] = LEVEL_TIER[level]
    for root in nodes:
        if not root.get("is_subject_root"):
            continue
        own = [n for n in concepts if n.get("course_id") and n.get("course_id") == root.get("course_id")]
        if own:
            root["mastery_score"] = sum(n["mastery_score"] or 0.0 for n in own) / len(own)
    stats = graph.get("stats")
    if isinstance(stats, dict):
        counts: dict[str, int] = dict.fromkeys(_TIERS, 0)
        for n in concepts:
            if n.get("mastery_tier") in counts:
                counts[n["mastery_tier"]] += 1
        stats.update(counts)
        stats["skill"] = True
    return graph
