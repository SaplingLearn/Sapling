"""sec2 M11(b): the model-side crisis backstop.

Every free-chat agent (the tutor's three modes, the note chat) carries
`crisis_support_copy.MODEL_SAFETY_PROMPT` in its system prompt whatever the
`crisis_support` flag says: it covers what the phrase screen misses and the
time the flag is off. Its resources come from the card's own strings, so the
two can never disagree.
"""

from __future__ import annotations


from services.crisis import support_copy as copy
from services.crisis.support_copy import MODEL_SAFETY_PROMPT


def test_the_backstop_names_every_resource_from_the_card_copy():
    for needle in ("988", "Text HOME to 741741", "911", "counseling",
                   copy.LIFELINE_988.name, copy.CRISIS_TEXT_LINE.name):
        assert needle in MODEL_SAFETY_PROMPT
    assert "stop tutoring" in MODEL_SAFETY_PROMPT
    assert "not a crisis service" in MODEL_SAFETY_PROMPT


def test_the_copy_is_still_pending_review():
    """Adding the backstop does not approve the copy; the flag stays off."""
    assert copy.REVIEW_STATUS == "pending_owner_review"




def test_the_note_chat_carries_it():
    from agents.note_chat import _PROMPT

    assert MODEL_SAFETY_PROMPT in _PROMPT


def test_ask_clov_carries_it():
    from agents.document_notes import _CHAT_PROMPT

    assert MODEL_SAFETY_PROMPT in _CHAT_PROMPT


