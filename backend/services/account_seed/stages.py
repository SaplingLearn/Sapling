"""The stages every seed runs, cloud and local alike (docs/design/seed-unification.md §3).

A seed reports the stage it is on through an optional ``on_stage`` callback, so the
admin route, the local watcher and the local reseed can all say where a run is. The
frontend twin is ``frontend/src/components/seed/seedStages.ts``; the keys and their
order are pinned by ``tests/test_seed_stages.py``.
"""
from __future__ import annotations

import logging
from collections.abc import Callable

logger = logging.getLogger(__name__)

#: (key, label), in the order a run passes them. A run may skip one (a local seed
#: with nothing to wipe skips ``wipe``) but never goes back.
STAGES: tuple[tuple[str, str], ...] = (
    ("prepare", "Checking the account"),
    ("wipe", "Clearing old study data"),
    ("courses", "Enrolling in courses"),
    ("coursework", "Writing materials and coursework"),
    ("study", "Writing quizzes, flashcards, guides and tutor history"),
    ("finish", "Finishing up"),
)
STAGE_KEYS: tuple[str, ...] = tuple(k for k, _ in STAGES)

OnStage = Callable[[str], None]


class StageReporter:
    """Calls ``on_stage`` once per stage, forwards only, and never lets a broken
    callback fail the seed it is reporting on."""

    def __init__(self, on_stage: OnStage | None = None) -> None:
        self._on_stage = on_stage
        self._index = -1

    def __call__(self, key: str) -> None:
        if key not in STAGE_KEYS:
            raise ValueError(f"unknown seed stage {key!r}")
        index = STAGE_KEYS.index(key)
        if index <= self._index:
            return
        self._index = index
        if self._on_stage is None:
            return
        try:
            self._on_stage(key)
        except Exception:  # noqa: BLE001 — progress reporting must never fail a seed
            logger.warning("seed stage callback failed at %s", key, exc_info=True)
