"""Reviewed false positives of the schema-drift check.

Add an entry only after reading the call site and confirming the database
accepts it: the finding is the analyzer's blind spot, not drift. Prefer fixing
the name, adding the migration, or teaching ``inventory`` the pattern.

    Allow(kind="unknown_column",                      # the finding's kind
          site="services/x.py::helper",               # file::function it is in
          subject="assignments.user_id",              # table.column (fnmatch)
          reason="one line: why the database never sees this"),

Give ``site``, ``subject`` or both. An entry that no longer matches a finding
fails the check (``stale_allowlist``), so delete it when the code moves.
"""
from __future__ import annotations

from .model import Allow

ALLOWLIST: tuple[Allow, ...] = ()
