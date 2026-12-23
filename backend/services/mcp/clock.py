"""Time for the MCP package: one clock (patchable in tests) and the ISO
strings the mcp_* tables are written and filtered with."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone


def now() -> datetime:
    return datetime.now(timezone.utc)


def iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat()


def later(seconds: int, start: datetime | None = None) -> str:
    return iso((start or now()) + timedelta(seconds=seconds))


def parse(value) -> datetime | None:
    """A PostgREST timestamptz (or our own ISO string) as an aware datetime."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
