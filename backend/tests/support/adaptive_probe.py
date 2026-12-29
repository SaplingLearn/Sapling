"""Shared by the adaptive probe tests (#927)."""

from dataclasses import dataclass

from learning import params as P


@dataclass(frozen=True)
class Item:
    id: str
    node_id: str
    difficulty: int
    question_hash: str
    format: str = "free"


def bank(*nodes, copies=7):
    return [
        Item(f"{n}-{d}-{i}", n, d, f"{n}-{d}-{i}")
        for n in nodes
        for d in P.PROBE_DIFFICULTY_SHIFT
        for i in range(copies)
    ]


def observation(node="A", *, difficulty=2, correct=True, independent=True, k=0, **extra):
    return {
        "node_id": node,
        "question_hash": f"observed-{node}-{k}",
        "difficulty": difficulty,
        "channel": "free_response",
        "correct": correct,
        "idk": False,
        "p_after": 0.999,
        "independent": independent,
        **extra,
    }
