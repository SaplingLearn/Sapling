"""Shared by the evidence replay and void tests: a recorded history and its
replay (#927).
"""

from __future__ import annotations

import random

from evidence_journal_fakes import Clock, LearningJournalDB, _same_state, install

from learning import evidence_replay
from learning.bkt import tier_for_stored
from learning.evidence_replay import observation, replay
from learning.params import BKT_L0


USER, COURSE = "u-replay", "c-replay"
NODES = ("n-a", "n-b", "n-c", "n-d", "n-e")
CHANNELS = ("free_response", "mc_reasoned", "mc", "teachback_llm", "chat_turn")


def _graph(db: LearningJournalDB, scores: dict | None = None) -> None:
    for node in NODES:
        db.add_node(USER, COURSE, node, name=f"Concept {node}")
    for node, score in (scores or {}).items():
        # a stored map score from before the loop: no learner_state row (A150)
        db.nodes[node]["mastery_score"] = score
        db.nodes[node]["mastery_tier"] = tier_for_stored(score)
    # a → b → c, a → d, d → e (prerequisite → dependent)
    for prereq, dependent in (("n-a", "n-b"), ("n-b", "n-c"), ("n-a", "n-d"), ("n-d", "n-e")):
        db.add_prereq(USER, prereq, dependent)


def _evidence(rng: random.Random, *, session: str | None, tagged: bool) -> dict:
    channel = rng.choice(CHANNELS)
    idk = rng.random() < 0.1
    qh = f"q{rng.randrange(14)}"
    ev = {
        "node_id": rng.choice(NODES),
        "channel": channel,
        "idk": idk,
        "correct": (not idk) and rng.random() < 0.62,
        "max_rung": rng.choice((0, 0, 0, 0, 1, 2, 3, 4, 6)),
        "confidence": rng.choice((None, None, 0.92, 0.41)),
        "session_id": session,
        "question_hash": qh,
        "check_item_id": f"ci-{qh}",
        "same_session_recheck": rng.random() < 0.12,
    }
    if tagged:
        ev["planning_provenance"] = {
            "check_item_id": ev["check_item_id"], "difficulty": rng.choice((1, 2, 3)),
            "synthetic_idk": False, "previously_seen": False,
        }
    return ev


def history(seed: int, *, ops: int = 26, retention: bool = True, tagged: bool = True) -> list:
    """[(gap seconds, retention, [evidence dicts])] — a reproducible history."""
    rng = random.Random(seed)
    out = []
    for _ in range(ops):
        session = rng.choice((None, "s-1", "s-2", "s-3"))
        tag = tagged and session is not None and rng.random() < 0.3
        evs = [_evidence(rng, session=session, tagged=tag) for _ in range(rng.choice((1, 1, 1, 2, 3)))]
        target = rng.choice((None, None, 0.85, 0.95)) if retention else None
        gap = rng.choice((0.5, 90.0, 3_600.0, 86_400.0, 3 * 86_400.0, 12 * 86_400.0, 40 * 86_400.0))
        out.append((gap, target, evs))
    return out


#: Stored map scores before any evidence (spec §13 A150): a pre-loop concept,
#: one past the model's cap, a low one; n-c and n-e never studied (score 0).
SCORES = {"n-a": 0.82, "n-b": 1.0, "n-d": 0.12}


def run(monkeypatch, ops, *, skip=lambda ev: False, scores=None):
    """Drive the REAL single writer through `ops` on a fresh store; `skip`
    leaves evidences out (the clock still runs through every operation);
    `scores` are the nodes' stored map scores before the first evidence."""
    from services.graph_service import apply_graph_update

    db, clock = LearningJournalDB(), Clock()
    _graph(db, scores)
    install(monkeypatch, db, clock)
    for gap, retention, evs in ops:
        clock.advance(seconds=gap)
        kept = [dict(ev) for ev in evs if not skip(ev)]
        if kept:
            apply_graph_update(USER, {"evidence": kept}, COURSE, retention=retention)
    return db, clock


def _journal(db: LearningJournalDB) -> list[dict]:
    return db._learning_evidence_void_snapshot(
        {"p_user_id": USER, "p_course_id": COURSE, "p_question_hash": "-"}
    )["journal"]


def _replay(db: LearningJournalDB, journal: list[dict]):
    return replay(
        [observation(r) for r in journal], user_id=USER,
        edges=db._course_edges(USER, COURSE), owned=set(NODES),
        seeds=evidence_replay.journaled_seeds(journal),
    )


def _assert_replay_matches(db: LearningJournalDB, rep) -> None:
    stored = {n: db.state(USER, n) for n in NODES if db.state(USER, n) is not None}
    assert set(rep.state_rows) == set(stored)
    for node, row in stored.items():
        mine = rep.state_rows[node]
        for key in ("p_known", "fsrs_d", "fsrs_s"):
            assert mine[key] == row[key], (node, key)  # to the bit: one transition, two drivers
        assert _same_state(mine, row), (node, mine, row)
        assert rep.mirrors[node] == db.nodes[node]["mastery_score"], node
    for row in db.journal:
        assert rep.trace[row["id"]] == (row["p_before"], row["p_after"]), row["id"]


PRIOR = {
    "p_known": BKT_L0, "n_strong_unassisted": 0, "streak_unassisted": 0,
    "max_streak_unassisted": 0, "opps": 0, "fsrs_d": None, "fsrs_s": None,
    "fsrs_last_review_at": None, "fsrs_due_at": None, "last_evidence_at": None,
}


def _void(user=USER, course=COURSE, qh="q3"):
    from services.graph_service import apply_graph_update

    return apply_graph_update(user, {"void_evidence": {"question_hash": qh}}, course)
