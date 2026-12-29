"""The public /wiki page states the quiz's and the tiers' numbers as the code has them (#688).

`frontend/src/lib/landing/companionContent.ts` cannot import the backend, so
each number it prints is read out of the file and compared here.
"""

import re
from pathlib import Path

import pytest

from learning.params import BAND_NOVICE_MAX, BKT_PROFICIENT, TIER_UNEXPLORED_MAX
from services.quiz_v2.adaptivity import DIFFICULTIES
from services.quiz_v2.catalog import LENGTHS, TYPES
from services.quiz_v2.store import RESUME_DAYS
from services.quiz_v2.wire import SESSIONS_PER_DAY

_CONTENT = Path(__file__).resolve().parents[2] / "frontend/src/lib/landing/companionContent.ts"


def _rows(const: str, key: str, value: str) -> dict[str, str]:
    source = _CONTENT.read_text(encoding="utf-8")
    block = re.search(rf"export const {const} = \[(.*?)\n\] as const;", source, re.S)
    assert block, f"{const} is not in {_CONTENT.name}"
    return dict(re.findall(rf"{key}:'([^']*)', {value}:'([^']*)'", block.group(1)))


@pytest.mark.parametrize(("label", "expected"), [
    ("Length", [length.items for length in LENGTHS]),
    ("Question types", [len(TYPES)]),
    ("Generation limit", [SESSIONS_PER_DAY]),
    ("Resumable for", [RESUME_DAYS]),
])
def test_the_wiki_states_the_quizs_own_numbers(label, expected):
    stated = _rows("WIKI_QUIZ_SPECS", "label", "value")[label]
    assert [int(n) for n in re.findall(r"\d+", stated)] == expected


def test_the_wiki_names_the_quizs_difficulties():
    stated = _rows("WIKI_QUIZ_SPECS", "label", "value")["Difficulty"]
    assert tuple(stated.lower().split(" · ")) == DIFFICULTIES


def test_the_wiki_states_the_real_mastery_tier_ranges():
    starts = {
        name: float(shown.split(" – ")[0])
        for name, shown in _rows("WIKI_TIERS", "name", "range").items()
    }
    assert starts == {
        "Mastered": BKT_PROFICIENT, "Learning": BAND_NOVICE_MAX,
        "Struggling": TIER_UNEXPLORED_MAX, "Unexplored": 0.0,
    }
