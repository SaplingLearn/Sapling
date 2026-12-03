"""Write the curated diagram registry out for the frontend (spec §4.16).

The backend picks a template and stores its `id`; the frontend draws it.
Both read ONE list, so a template the backend can pick but the frontend
cannot draw is a build-time disagreement rather than a blank diagram in a
student's quiz.

Run it after changing `services/quiz_v2/diagram_templates.py`:

    python scripts/export_diagram_templates.py

`tests/test_quiz_v2_diagram_templates.py` fails when the committed JSON has
drifted from the Python, so forgetting is caught in CI rather than in a
quiz.
"""

from __future__ import annotations

import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

from services.quiz_v2.diagram_templates import as_json  # noqa: E402

OUT = (
    pathlib.Path(__file__).resolve().parents[2]
    / "frontend" / "src" / "lib" / "quizV2" / "diagramTemplates.json"
)


def payload() -> str:
    """The exact bytes the file should hold: sorted keys, trailing newline,
    so a re-export is a no-op diff rather than noise."""
    return json.dumps(as_json(), indent=2, sort_keys=True) + "\n"


def main() -> int:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(payload(), encoding="utf-8")
    print(f"wrote {len(as_json())} templates to {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
