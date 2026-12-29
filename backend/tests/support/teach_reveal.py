"""Shared by the teach-turn reveal tests (#927)."""

from __future__ import annotations

import asyncio
from unittest.mock import MagicMock

from services.chat_stream import SaplingEvent


def _turn():
    turn = MagicMock()
    turn.tier, turn.paused = "standard", False
    turn.pre_events.return_value = []
    return turn


def _stream_with(events, *, then=None):
    async def fake(**kwargs):
        for ev in events:
            yield ev
        if then is not None:
            raise then

    return fake


def _tok(text):
    return SaplingEvent(type="token", step="reply", message="", data={"delta": text})


async def _drain(gen, *, stop_after=None):
    got = []
    try:
        async for chunk in gen:
            got.append(chunk)
            if stop_after is not None and len(got) >= stop_after:
                await gen.aclose()  # the client disconnected
                break
    except (RuntimeError, asyncio.CancelledError):
        pass
    return got
