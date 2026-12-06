"""#638: the tutor's message history is bounded, and the duplicate history
tool is gone.

Three things are pinned here:

* The loader asks for the NEWEST rows, not the oldest. Ascending with no
  limit also hit PostgREST's 1000-row response cap, so a long session's
  history silently became its first 1000 messages and the student's latest
  turns were dropped.
* Two caps, rows AND characters, so neither a long session nor a few
  `CHAT_MESSAGE_MAX`-sized pastes can grow the per-turn input without bound.
* The result stays oldest-first, which is what pydantic-ai's
  `message_history` expects.
"""
from __future__ import annotations

import asyncio
from unittest.mock import patch

from pydantic_ai.messages import ModelRequest, ModelResponse

from services.tutor.messages import (
    HISTORY_MAX_CHARS,
    HISTORY_MAX_MESSAGES,
    _load_message_history,
)
from tests.db_fakes import fake_table


def _run(coro):
    return asyncio.run(coro)


def _rows(n: int, *, text: str = "m", start: int = 0) -> list[dict]:
    """``n`` transcript rows NEWEST FIRST, the order the read asks for."""
    out = []
    for i in range(n):
        idx = start + n - 1 - i  # newest (highest index) first
        out.append({
            "id": f"row-{idx}",
            "role": "user" if idx % 2 == 0 else "assistant",
            "content": f"{text}-{idx}",
        })
    return out


def _load(rows: list[dict], **kwargs):
    handle = fake_table()
    handle.select.return_value = rows
    with patch("services.tutor.messages.table", return_value=handle), patch(
        "services.tutor.messages.decrypt_if_present",
        side_effect=lambda v, **_kw: v,
    ):
        history = _run(_load_message_history("s1", **kwargs))
    return history, handle


def _texts(history: list) -> list[str]:
    return [m.parts[0].content for m in history]


def test_the_read_asks_for_the_newest_rows_within_the_bound():
    """Descending + a limit: the two halves of the 1000-row bug."""
    _history, handle = _load(_rows(3))
    kwargs = handle.select.call_args.kwargs
    assert kwargs["order"] == "created_at.desc"
    # One row of headroom so excluding this turn's own user row (#761) cannot
    # shrink the window below the bound.
    assert kwargs["limit"] == HISTORY_MAX_MESSAGES + 1


def test_history_is_capped_at_the_row_bound_and_keeps_the_newest():
    over = HISTORY_MAX_MESSAGES + 25
    history, _ = _load(_rows(over))

    assert len(history) == HISTORY_MAX_MESSAGES
    # The newest row is last (oldest-first output), and the dropped ones are
    # the oldest.
    assert _texts(history)[-1] == f"m-{over - 1}"
    assert _texts(history)[0] == f"m-{over - HISTORY_MAX_MESSAGES}"


def test_a_session_past_the_postgrest_row_cap_still_sends_its_newest_turns():
    """The regression the bound exists for: with `created_at.asc` and no
    limit, PostgREST capped the response at its first 1000 rows, so turn
    1500's history was turns 1-1000 and the conversation the student was
    actually having was invisible to the model."""
    history, _ = _load(_rows(HISTORY_MAX_MESSAGES + 1, start=1500))

    newest = f"m-{1500 + HISTORY_MAX_MESSAGES}"
    assert _texts(history)[-1] == newest
    assert all(int(t.split("-")[1]) >= 1500 for t in _texts(history))


def test_output_is_oldest_first_and_keeps_the_role_mapping():
    history, _ = _load(_rows(4))

    assert _texts(history) == ["m-0", "m-1", "m-2", "m-3"]
    assert isinstance(history[0], ModelRequest)   # role 'user'
    assert isinstance(history[1], ModelResponse)  # role 'assistant'


def test_the_character_budget_bounds_a_few_huge_turns():
    """40 rows of `CHAT_MESSAGE_MAX` text is ~80k tokens, most of
    TUTOR_LIMITS' whole ceiling — the row cap alone does not bound cost."""
    big = "x" * 9_000
    history, _ = _load(_rows(HISTORY_MAX_MESSAGES, text=big))

    assert len(history) < HISTORY_MAX_MESSAGES
    total = sum(len(t) for t in _texts(history))
    assert total <= HISTORY_MAX_CHARS
    # Still the newest turns, not the oldest.
    assert _texts(history)[-1].endswith(f"-{HISTORY_MAX_MESSAGES - 1}")


def test_the_newest_turn_survives_even_alone_over_budget():
    """A turn with no history answers worse than one with a truncated
    history, so the newest kept row is never dropped for the budget."""
    history, _ = _load([
        {"id": "r1", "role": "user", "content": "y" * (HISTORY_MAX_CHARS + 500)},
        {"id": "r0", "role": "assistant", "content": "older"},
    ])

    assert len(history) == 1
    assert _texts(history)[0].startswith("y")


def test_excluded_row_does_not_cost_a_slot():
    """#761's orphan user row is this turn's message, not prior history."""
    rows = _rows(HISTORY_MAX_MESSAGES + 1)
    history, _ = _load(rows, exclude_id=rows[0]["id"])

    assert len(history) == HISTORY_MAX_MESSAGES
    assert rows[0]["content"] not in _texts(history)


def test_unmappable_rows_are_dropped_without_spending_the_budget():
    history, _ = _load([
        {"id": "r2", "role": "system", "content": "legacy"},
        {"id": "r1", "role": "user", "content": "keeper"},
    ])

    assert _texts(history) == ["keeper"]


def test_empty_and_undecryptable_content_is_skipped():
    handle = fake_table()
    handle.select.return_value = [
        {"id": "r2", "role": "user", "content": "ENC::broken"},
        {"id": "r1", "role": "user", "content": "ENC::ok"},
    ]
    with patch("services.tutor.messages.table", return_value=handle), patch(
        "services.tutor.messages.decrypt_if_present",
        side_effect=lambda v, **_kw: None if v == "ENC::broken" else "fine",
    ):
        history = _run(_load_message_history("s1"))

    assert _texts(history) == ["fine"]
