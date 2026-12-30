"""Shared by the note route tests (#927)."""

from __future__ import annotations


def fake_get_note(*, body="B"):
    """Factory for the `get_note` side_effect shared by the agent-backed
    route tests (summarize / extract-concepts / chat). Finding #6: one
    source of truth for this note shape instead of an inline copy per test.
    """
    async def _get_note(note_id, user_id):
        return {
            "id": note_id, "user_id": user_id, "offering_id": "off1",
            "title": "T", "body": body, "tags": [],
            "last_summary": None, "last_summary_at": None,
            "created_at": "", "updated_at": "",
        }
    return _get_note
