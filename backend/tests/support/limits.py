"""Rate limits, for the tests of what a spent budget still allows."""
from __future__ import annotations

from services import request_limits


def exhaust(limit: request_limits.AbuseLimit, subject: str) -> None:
    """Spend `subject`'s whole budget under `limit`, as earlier calls would."""
    for _ in range(limit.limit):
        assert request_limits.check_rate_limit(
            f"{limit.name}:{subject}", limit=limit.limit, window_sec=limit.window_sec,
        ) is None
