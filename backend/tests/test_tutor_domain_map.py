"""services/tutor's lazy name map resolves every name it lists, and every
`tutor.<name>` the code reaches through it (PR #866: the map lost
`end_session`, which the loop's /close calls, and every close 500ed)."""
from __future__ import annotations

import pathlib
import re

import services.tutor as tutor

BACKEND = pathlib.Path(__file__).resolve().parents[1]
SUBMODULES = {p.stem for p in (BACKEND / "services" / "tutor").glob("*.py") if p.stem != "__init__"}


def test_every_listed_name_resolves():
    for name in tutor.__all__:
        assert getattr(tutor, name) is not None, name


def test_every_name_the_code_reaches_through_the_map_is_listed():
    used: set[str] = set()
    for path in [*(BACKEND / "services").rglob("*.py"), *(BACKEND / "routes").rglob("*.py")]:
        text = path.read_text(encoding="utf-8")
        if "from services import tutor" not in text:
            continue
        used |= set(re.findall(r"\btutor\.([A-Za-z_][A-Za-z0-9_]*)", text))
    missing = sorted(n for n in used - SUBMODULES if n not in tutor.__all__)
    assert missing == []
    assert "end_session" in used
