"""The packs' long text fields are written indented; stored dedented."""
from __future__ import annotations

from textwrap import dedent


def dedented(text: str) -> str:
    return dedent(text).strip()
