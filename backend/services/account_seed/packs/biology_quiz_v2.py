"""Quiz v2 seed content for CAS BI 108 (Biology 2): six sessions, 26 types.

Static and hand-checked, no model anywhere. Every payload and key is validated
through `services/quiz_v2/types.validate_item` and every deterministic answer
is re-graded by the real graders in tests/test_account_seed_quiz_v2.py, so a
change to a type that strands this content fails CI rather than a reviewer.

The questions are about meiosis (the design simulation's BIO material, the same
content as tests/quiz_v2_fixtures.py); the mastery target of each item is the
BI 108 concept it is closest to. See the `frames` map for which design frame
(docs/design/quiz-v2-takeover.md §5e) each session makes reachable.
"""
from __future__ import annotations

import json
from pathlib import Path

from services.account_seed.schema import QuizV2Seed

#: session key -> the Appendix A frames it makes reachable with seeded data.
FRAMES = {
    "in_progress_skipped": "Study Hub 11-hub-resume (newest open session), quiz focus mode mid-way, a skipped item returning, leave dialog, shortcuts, drawer, per-type answer states on its 6 unanswered items",
    "quick_review_done": "16-review-done (a finished quick review: entry quick_review, every answer right)",
    "finished_mixed": "summary (correct/partial/wrong/skipped/hinted/ungraded, a try-again, a completed retry round), history detail with keys revealed",
    "retry_offered": "retryIntro (3 misses, 3 isomorph spares, all main items answered)",
    "retry_round_midway": "retry mode (Retry 2 of 2, no wager), a quick_review-entered session",
    "ready_preview": "start (Session start preview of a built, unstarted quiz) and loading-free Setup hand-off",
}

#: The learner state behind "due": (concept, days since last review, FSRS stability).
REVIEWS = [('Mendelian Inheritance', 3, 40.0),
 ('Transcription', 5, 20.0),
 ('DNA Replication', 24, 18.0),
 ('Translation', 6, 12.0),
 ('Meiosis', 12, 8.0),
 ('Gene Regulation in Prokaryotes', 15, 9.0),
 ('Cellular Respiration', 2, 10.0),
 ('Linkage and Recombination', 9, 6.0),
 ('Photosynthesis', 1, 3.0)]

#: The six sessions, as data: packs/data/biology_quiz_v2.json (a list of
#: session objects in the QuizV2Seed shape; validated below like any literal).
_SESSIONS = json.loads(
    (Path(__file__).parent / "data" / "biology_quiz_v2.json").read_text(encoding="utf-8")
)

QUIZ_V2 = QuizV2Seed.model_validate({
    "sessions": _SESSIONS,
    "reviews": [{"concept": c, "days_since_review": d, "stability_days": s} for c, d, s in REVIEWS],
})
