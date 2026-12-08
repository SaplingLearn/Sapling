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

ALLOWLIST: tuple[Allow, ...] = (
    # inventory._rpc resolves an rpc's name and its payload separately, so a
    # wrapper that takes both from its callers is read as every name with the
    # UNION of every caller's keys. Each caller pairs one name with exactly its
    # function's arguments (read against 20261206174653_learning_system.sql):
    # admit <- reserve()'s 12 keys, start <- Reservation.params(), read <-
    # p_user_id/p_operation_id, reconcile <- params() + action/receipt/
    # fingerprint/content (tests/test_checklist_budget.py drives each one).
    Allow(kind="argument_mismatch",
          site="services/checklist_budget.py::_call",
          subject="checklist_budget_*",
          reason="one wrapper for four RPCs: the analyzer unions their callers' keys"),
)
