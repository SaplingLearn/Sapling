"""The Tutor's input caps are one fact kept in two places: the backend's
bounds (models/__init__.py, which the routes answer with a 422 or 400) and
the frontend's twins (frontend/src/lib/inputLimits.ts), which stop the
student before the request. The composer's message, a chat's rename field and
the composer's attached files read the twins, so if one side moves alone the
student is either refused after typing or held under a cap the server no
longer has. This pins the two together."""
import re
from pathlib import Path

import pytest

from models import (
    ATTACHED_DOCUMENTS_MAX,
    ATTACHED_SCREENSHOTS_MAX,
    CHAT_MESSAGE_MAX,
    SESSION_NAME_MAX,
)
from services.tutor_screenshots import MAX_EDGE, MAX_UPLOAD_BYTES

INPUT_LIMITS_TS = Path(__file__).resolve().parents[2] / "frontend" / "src" / "lib" / "inputLimits.ts"


def _ts_constant(name: str) -> int:
    src = INPUT_LIMITS_TS.read_text(encoding="utf-8")
    found = re.search(rf"export const {name} = ([\d_]+);", src)
    assert found, f"frontend inputLimits.ts no longer exports {name}"
    return int(found.group(1).replace("_", ""))


@pytest.mark.parametrize(("frontend", "backend"), [
    ("CHAT_MESSAGE_MAX", CHAT_MESSAGE_MAX),
    ("SESSION_NAME_MAX", SESSION_NAME_MAX),
    ("ATTACHED_FILES_MAX", ATTACHED_DOCUMENTS_MAX),
    ("ATTACHED_SCREENSHOTS_MAX", ATTACHED_SCREENSHOTS_MAX),
    # The composer shrinks a picture to MAX_EDGE and refuses one still past
    # MAX_UPLOAD_BYTES (lib/screenshotShrink.ts). Both have to be the
    # server's numbers: too high and the upload 413s after the work, too
    # low and a picture is shrunk further than it needed to be.
    ("SCREENSHOT_MAX_BYTES", MAX_UPLOAD_BYTES),
    ("SCREENSHOT_MAX_EDGE", MAX_EDGE),
])
def test_the_frontend_twin_matches_the_backend_bound(frontend: str, backend: int):
    assert _ts_constant(frontend) == backend
