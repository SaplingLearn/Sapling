"""How big a request body's fields may be.

Every free-text field a client sends is bounded, so one request cannot carry
megabytes into an encrypted column, a prompt or a room transcript (a 422
before the handler runs). The limits are generous for real use; where the
frontend caps an input (`maxLength`), it uses the same number, and
tests/test_input_limits_frontend_twin.py pins the Tutor's twins to
frontend/src/lib/inputLimits.ts.

Their own module rather than the top of `models/__init__.py`: that file is at
its line ceiling (code_size_baseline.json, docs/design/domain-modules.md), and
these are one concern -- how much a client may send -- where the rest of that
file is the shapes it may send. `models/__init__.py` re-exports every name
here, so `from models import CHAT_MESSAGE_MAX` still reads.
"""
from __future__ import annotations

#: Any identifier (user, session, course, room, message, document...). Real ids
#: are UUIDs or `user_<google id>`; 256 is far past both.
ID_MAX = 256
#: One tutor chat / note chat message.
CHAT_MESSAGE_MAX = 8000
#: A tutor session's topic as sent on start (a concept or course name).
TOPIC_MAX = 500
#: A tutor session's name when the student renames it (the route's own 400).
SESSION_NAME_MAX = 120
#: Library files one tutor message carries (the composer's "+",
#: services/tutor_attachments.py).
ATTACHED_DOCUMENTS_MAX = 5
#: Screenshots one tutor message may carry (the composer's camera,
#: services/tutor_screenshots.py). Lower than the file cap on purpose: an
#: image costs about `w * h / 750` tokens, so four at the stored 1568 px
#: ceiling is ~6k of one turn — and, unlike a file's text, charged again on
#: every request the turn's run makes.
ATTACHED_SCREENSHOTS_MAX = 4
#: One study-room message.
ROOM_MESSAGE_MAX = 4000
#: A profile bio.
BIO_MAX = 500
#: Short labels: names, titles, locations, feedback topics.
SHORT_TEXT_MAX = 200
#: Feedback comments and issue-report descriptions.
LONG_TEXT_MAX = 10_000
#: A URL a client sends (screenshots, assets).
URL_MAX = 2048
