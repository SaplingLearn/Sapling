"""Every kind of thing the Tutor shows beside or in a conversation, in ONE place
(the owner's "Tutor artifacts: what goes where", 2026-12-06).

Each kind names:

- `kind`, `label` and `noun`: the id the frontend renders by, the name a tile
  shows ("Cheat sheet") and how a sentence names one ("a cheat sheet": the
  activity trail's "Made a cheat sheet", the session list's line);
- `icon`: the frontend's block icon (`components/Icon.tsx`, `art-*`);
- `places`: where it can appear. `chat` (answerable or short, in the log),
  `panel` (the Artifacts panel beside the chat, the real feature embedded) and
  `page` (the owning section's own page, where it is made and managed). The
  Tutor never keeps a second copy of another section's feature: a kind with a
  page is mounted from it;
- `hidden_by`: the `hide_<feature>` nav flag that takes it away from a student
  (none: the Tutor's own). While it is on, `/api/learn/artifacts` neither
  lists nor makes the kind, and the frontend neither reads nor shows it;
- `maker`: whether the Tutor makes it in a conversation. `yes`: a
  `tutor_artifacts` row holds it or a reference to it (the table's CHECK
  constraint is exactly these kinds; a study guide is made through the Study
  guide section's own maker and is a normal `study_guides` row); `no`: the
  Tutor shows it but never makes it.

The frontend twin is `frontend/src/lib/artifactKinds.ts`, pinned to this by
`tests/test_artifact_kinds_frontend_twin.py`. The makers themselves (what a
student asks for, the config schema, the maker function, its budget) are
`components.REGISTRY`, one entry per kind whose `maker` is not `no`.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

Place = Literal["chat", "panel", "page"]
Maker = Literal["yes", "no"]


@dataclass(frozen=True)
class Kind:
    kind: str
    label: str
    noun: str
    icon: str
    places: tuple[Place, ...]
    hidden_by: str | None
    maker: Maker


#: In the order the panel lists them: the session's own first, then the course's.
KINDS: dict[str, Kind] = {k.kind: k for k in (
    Kind("plan", "Plan", "a plan", "art-plan", ("chat", "panel"), None, "no"),
    Kind("summary", "Session summary", "a session summary", "art-check", ("chat", "panel"), None, "no"),
    Kind("flashcards", "Flashcards", "a flashcard deck", "art-cards", ("chat", "panel", "page"), "hide_study", "yes"),
    Kind("practice", "Practice set", "a practice set", "art-bulb", ("chat", "panel", "page"), "hide_quiz", "yes"),
    Kind("mistakes", "Mistake log", "a mistake log", "art-alert", ("panel",), "hide_quiz", "no"),
    Kind("example", "Worked example", "a worked example", "art-bulb", ("panel",), None, "yes"),
    Kind("trace", "Step-through", "a step-through", "art-play", ("panel",), None, "yes"),
    Kind("diagram", "Diagram", "a diagram", "art-play", ("panel",), None, "yes"),
    Kind("sheet", "Cheat sheet", "a cheat sheet", "art-table", ("panel",), None, "yes"),
    Kind("notes", "Notes", "a note", "art-notes", ("panel", "page"), "hide_notetaker", "no"),
    Kind("guide", "Study guide", "a study guide", "art-notes", ("panel", "page"), "hide_study", "yes"),
    Kind("map", "Concept map", "a concept map", "art-map", ("panel",), None, "no"),
    Kind("material", "Material", "a course file", "art-doc", ("panel", "page"), "hide_library", "no"),
)}

#: The kinds the Tutor makes: the ones a student may ask for (each made by its
#: `components.REGISTRY` maker), and a `tutor_artifacts` row may hold (its CHECK).
STORED: tuple[str, ...] = tuple(k for k, v in KINDS.items() if v.maker == "yes")


def noun(kind: str) -> str | None:
    """How a sentence names one ("a cheat sheet"); None for an unknown kind."""
    entry = KINDS.get(kind)
    return entry.noun if entry else None


def label(kind: str) -> str:
    entry = KINDS.get(kind)
    return entry.label if entry else kind


def in_chat(kind: str) -> bool:
    """Whether a made one is taken in the conversation itself (its `places`
    name `chat`: a short quiz answered there, a few cards flipped there),
    rather than opened beside it in the panel."""
    entry = KINDS.get(kind)
    return entry is not None and "chat" in entry.places


def _flag_on(flag: str, user_id: str) -> bool:
    from services.feature_flags import flag_on

    try:
        return flag_on(flag, user_id)
    except Exception:  # noqa: BLE001 — an unreadable flag hides nothing; the feature's routes decide
        return False


def hidden(kind: str, user_id: str) -> bool:
    """Whether the kind's feature is hidden from this student (its nav flag
    on). An unknown kind is hidden; a flag that cannot be read hides nothing
    (the feature's own routes still enforce it)."""
    entry = KINDS.get(kind)
    if entry is None:
        return True
    return entry.hidden_by is not None and _flag_on(entry.hidden_by, user_id)


def hidden_kinds(user_id: str) -> frozenset[str]:
    """Every kind hidden from this student, each flag read once."""
    on = {f: _flag_on(f, user_id) for f in {v.hidden_by for v in KINDS.values() if v.hidden_by}}
    return frozenset(k for k, v in KINDS.items() if v.hidden_by and on[v.hidden_by])
