"""The Tutor's artifact kinds are one registry kept in two places: the
backend's (services/tutor_artifacts/kinds.py), which the makers, the activity
trail, the session list's line, the `/api/learn/artifacts` flag gates and the
`tutor_artifacts.kind` CHECK constraint read, and the frontend's twin
(frontend/src/lib/artifactKinds.ts), which the pane's kinds, order, labels,
icons and per-kind flag gates read. If one side moves alone, a kind is made
that the pane cannot show, or shown under a flag that should hide it. This
pins the two together, and the registry to every backend list of kinds."""
import re
from pathlib import Path

import pytest

from db.migration_units import MIGRATION_UNITS
from models.tutor_artifact import CHAT_KINDS, KINDS, REF_KINDS
from services.feature_flags import REGISTRY as FLAGS
from services.tutor_artifacts import components
from services.tutor_artifacts import kinds as registry

KINDS_TS = Path(__file__).resolve().parents[2] / "frontend" / "src" / "lib" / "artifactKinds.ts"
_LINE = re.compile(
    r'^  (\w+): \{ label: "([^"]*)", noun: "([^"]*)", icon: "([^"]*)", '
    r'places: \[([^\]]*)\], hiddenBy: (null|"[^"]*"), maker: "(\w+)" \},$',
    re.M,
)


def _twin() -> list[tuple]:
    src = KINDS_TS.read_text(encoding="utf-8")
    block = re.search(r"export const ARTIFACT_KINDS = \{\n(.*?)\n\} as const", src, re.S)
    assert block, "frontend artifactKinds.ts no longer exports ARTIFACT_KINDS in its fixed shape"
    rows = _LINE.findall(block.group(1))
    assert len(rows) == len(block.group(1).splitlines()), "a line of ARTIFACT_KINDS is not in the fixed shape"
    return [
        (kind, label, noun, icon, tuple(p.strip().strip('"') for p in places.split(",") if p.strip()),
         None if hidden == "null" else hidden.strip('"'), maker)
        for kind, label, noun, icon, places, hidden, maker in rows
    ]


def test_the_frontend_twin_matches_the_backend_registry_in_order():
    backend = [(k.kind, k.label, k.noun, k.icon, k.places, k.hidden_by, k.maker) for k in registry.KINDS.values()]
    assert _twin() == backend


def test_every_hiding_flag_is_a_declared_nav_flag():
    for k in registry.KINDS.values():
        assert k.hidden_by is None or (k.hidden_by.startswith("hide_") and k.hidden_by in FLAGS), k.kind
        assert set(k.places) <= {"chat", "panel", "page"} and k.places, k.kind
        assert k.maker in ("yes", "pending", "no"), k.kind


def test_the_makers_are_exactly_the_kinds_the_tutor_makes():
    assert set(components.REGISTRY) == set(registry.ASKABLE) == set(CHAT_KINDS)
    for kind, entry in components.REGISTRY.items():
        assert entry.label == registry.KINDS[kind].label and entry.hidden_by == registry.KINDS[kind].hidden_by
        # a `pending` kind is named (so an ask is answered) but has no maker yet
        assert (entry.make is None) == (registry.KINDS[kind].maker == "pending"), kind
    assert set(registry.STORED) == set(KINDS) | set(REF_KINDS)


def _latest_check() -> set[str]:
    found: list[str] = []
    for path in sorted(MIGRATION_UNITS.glob("*.sql")):
        found += re.findall(r"tutor_artifacts_kind_check\s+CHECK\s*\(kind IN \(([^)]*)\)\)", path.read_text())
    assert found, "no tutor_artifacts_kind_check in the migrations"
    return {k.strip().strip("'") for k in found[-1].split(",")}


def test_the_table_constraint_allows_exactly_the_stored_kinds():
    assert _latest_check() == set(registry.STORED)


def test_the_activity_trail_names_every_made_kind_by_its_noun():
    from services import tutor_activity

    for kind in registry.ASKABLE:
        row = tutor_activity.artifact_started({"kind": kind})
        assert row and row["label"] == f"Making {registry.KINDS[kind].noun}", kind


def test_the_session_line_names_decks_and_practice_made_in_a_chat():
    from services.tutor.summary_line import summary_line

    line = summary_line({"close_json": None}, ["flashcards", "practice", "sheet", "flashcards"])
    assert line == "Four artifacts: a flashcard deck, a practice set and a cheat sheet"
    assert summary_line({"close_json": None}, ["map", "guide"]) is None  # never stored: nothing to name


@pytest.mark.parametrize(("on", "gone"), [
    ({"hide_quiz"}, {"practice", "mistakes"}),
    ({"hide_study"}, {"flashcards", "guide"}),
    ({"hide_notetaker"}, {"notes"}),
    (set(), set()),
])
def test_a_hidden_section_hides_its_kinds(monkeypatch, on, gone):
    monkeypatch.setattr("services.feature_flags.flag_on", lambda key, uid: key in on)
    assert registry.hidden_kinds("u1") == gone
    assert {k for k in registry.KINDS if registry.hidden(k, "u1")} == gone


def test_an_unreadable_flag_hides_nothing_and_an_unknown_kind_is_hidden(monkeypatch):
    def broken(key, uid):
        raise RuntimeError("flags down")

    monkeypatch.setattr("services.feature_flags.flag_on", broken)
    assert registry.hidden_kinds("u1") == frozenset()
    assert registry.hidden("nonsense", "u1") and not registry.hidden("practice", "u1")
