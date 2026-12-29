"""Shared by the feature flag tests (#927)."""

from unittest.mock import MagicMock

import httpx


def _paged(rows):
    """select_with_count as `page_all` calls it: one page, then the end."""
    return lambda *a, **k: ((rows or []) if not k.get("offset") else [], len(rows or []))


def _tables(flags=None, targets=None, roles=None, fail=False):
    """table() factory: feature_flags / feature_flag_targets / user_roles."""
    def factory(name):
        m = MagicMock()
        if fail:
            m.select.side_effect = httpx.ConnectError("db down")
            m.select_with_count.side_effect = httpx.ConnectError("db down")
        elif name == "feature_flags":
            m.select_with_count.side_effect = _paged(flags)
        elif name == "feature_flag_targets":
            m.select_with_count.side_effect = _paged(targets)
        elif name == "user_roles":
            m.select.return_value = roles or []
        else:
            m.select.return_value = []
        return m
    return factory
