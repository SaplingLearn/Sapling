"""The level ladder is one fact kept in two places: the backend's band cuts
(learning/params.py, read by learning.bkt.band) and level words
(learning.bkt.LEVEL_WORDS, which the Tutor's activity trail and session lines
speak), and the frontend's twins in frontend/src/lib/levels.ts, which every
meter, tile and list names a concept's level with. If one side moves alone a
concept reads "Developing" on the page and "Proficient" in the trail beside
it. This pins the two together."""
import re
from pathlib import Path

import pytest

from learning.bkt import LEVEL_WORDS
from learning.params import BAND_DEVELOP_MAX, BAND_NOVICE_MAX

LEVELS_TS = Path(__file__).resolve().parents[2] / "frontend" / "src" / "lib" / "levels.ts"


def _source() -> str:
    return LEVELS_TS.read_text(encoding="utf-8")


@pytest.mark.parametrize(("name", "backend"), [
    ("BAND_NOVICE_MAX", BAND_NOVICE_MAX),
    ("BAND_DEVELOP_MAX", BAND_DEVELOP_MAX),
])
def test_the_frontend_band_cuts_match_the_backend(name: str, backend: float):
    found = re.search(rf"export const {name} = ([\d.]+);", _source())
    assert found, f"frontend levels.ts no longer exports {name}"
    assert float(found.group(1)) == backend


def test_the_frontend_level_words_match_the_backend():
    block = re.search(r"export const LEVEL_WORDS[^=]*= \{(.*?)\};", _source(), re.S)
    assert block, "frontend levels.ts no longer exports LEVEL_WORDS"
    words = dict(re.findall(r'(\w+): "([^"]+)"', block.group(1)))
    assert words == LEVEL_WORDS
