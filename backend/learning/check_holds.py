"""What keeps a stored check item from being served (spec §13 A113, A123, A124).

The key holds, the provenance flag, the staff holds, and `is_servable`, the
one predicate every student read applies. Pure. Split out of
learning/checks.py, which re-exports every name here.
"""

from __future__ import annotations

from learning.answer_tokens import (
    states_final_answer,
)

# ── key holds (A124) ───────────────────────────────────────────────────────
#
# An item whose key nobody has confirmed is HELD — never served, its key never
# released — while one of these codes is in its lint_flags and
# canonical_verified is false. The independent solve sets the first two
# (learning/item_keys.py), a human audit verdict the last two; an admin's
# approval (the A22 instructor confirmation) or an audit verdict "correct"
# sets canonical_verified, which lifts the hold. Defined here, beside
# is_servable, because the hold is part of what may be served.

KEY_DISPUTED = "key_disputed"  # an independent solve gave a different answer
KEY_UNSOLVED = "key_unsolved"  # an independent solve found the passages do not settle one
KEY_AUDIT_WRONG = "key_audit_wrong"  # a human audit verdict: the key is wrong
KEY_AUDIT_AMBIGUOUS = "key_audit_ambiguous"  # a human audit verdict: more than one answer fits
#: Trov #174, behind the default-off `check_item_corroborated_keys` flag: the
#: solve agreed, but the passages the key rests on came from fewer than two
#: independent course-material documents, so agreement proves only that the
#: key matches ONE upload. Held until staff approve it.
KEY_UNCORROBORATED = "key_uncorroborated"
#: Every key-hold code, in the order they are stored (after the A113 and A119 codes).
KEY_HOLD_FLAGS = (
    KEY_DISPUTED, KEY_UNSOLVED, KEY_AUDIT_WRONG, KEY_AUDIT_AMBIGUOUS, KEY_UNCORROBORATED,
)


def key_held_flags(flags, canonical_verified) -> bool:
    """A124: key-held — a key-hold code among `flags` and the key not confirmed."""
    return not canonical_verified and any(f in KEY_HOLD_FLAGS for f in flags or ())


# ── provenance (A128) ──────────────────────────────────────────────────────
#
# An item drafted from its document's extracted text because the document's
# INDEXING FAILED (an embeddings outage, an exhausted re-drive) cites no source
# chunk: the H2 rung and the feedback turn have no passage to show, and the
# item's provenance is the document, not a passage. It is stored and served
# like any other (no new item state), but marked, so the A113 review queue
# lists it and every selector prefers an item that has its sources. A document
# whose indexing was SKIPPED by design (the #439 seam: function mode, no key)
# drafts unmarked: that is a configured mode, not a failure.

UNSOURCED = "unsourced"  # drafted from extracted text: its document's indexing failed
#: Every provenance code, in the order they are stored (after the A124 holds).
PROVENANCE_FLAGS = (UNSOURCED,)


def unsourced(item) -> bool:
    """A128: the item was drafted from extracted text after a failed index."""
    return UNSOURCED in (getattr(item, "lint_flags", None) or ())


def key_held(item) -> bool:
    """`key_held_flags` over a stored item (or anything with its lint_flags and
    canonical_verified)."""
    return key_held_flags(getattr(item, "lint_flags", None), getattr(item, "canonical_verified", False))


# ── staff holds (A123, on the same hold) ───────────────────────────────────
#
# Two more hold codes, both the staff's. REPORTS_THRESHOLD: enough students
# reported the item (ITEM_REPORT_QUARANTINE_MIN_REPORTERS) and it is
# quarantined until staff decide (check_item_reviews status 'quarantined').
# STAFF_RETIRED: staff retired it, and its rows go once its evidence is voided
# (status 'retired'). A confirmed key lifts neither — a report can be about
# more than the key — only a staff decision does. The database derives both
# from check_item_reviews (check_item_hold_flags, applied by the report and
# decision functions in the decision's own transaction and by a trigger on
# every later write of the row; migration 20261108072715), so no write path
# here can drop or forge one.

REPORTS_THRESHOLD = "reports_threshold"
STAFF_RETIRED = "staff_retired"
#: The staff-hold codes, in the order they are stored (after KEY_HOLD_FLAGS).
STAFF_HOLD_FLAGS = (REPORTS_THRESHOLD, STAFF_RETIRED)
#: Every hold code, key holds (A124) then staff holds (A123).
HOLD_FLAGS = (*KEY_HOLD_FLAGS, *STAFF_HOLD_FLAGS)


def held_flags(flags, canonical_verified) -> bool:
    """Held — served to no student, its key never released: a staff hold
    (A123) whatever the key's status, or a key hold on a key nobody confirmed
    (A124, `key_held_flags`). The one hold every student read applies."""
    return any(f in STAFF_HOLD_FLAGS for f in flags or ()) or key_held_flags(flags, canonical_verified)


def held(item) -> bool:
    """`held_flags` over a stored item (or anything with its lint_flags and
    canonical_verified)."""
    return held_flags(getattr(item, "lint_flags", None), getattr(item, "canonical_verified", False))


def is_servable(item) -> bool:
    """A34: only an item that states a final answer can be leak-checked, so
    only such an item is ever selected (fail closed; a legacy row is None).
    #866 K16: and only one with a rubric — the grader answers `unavailable` to
    every answer to an item with none (a malformed rubric_json reads as []), so
    posing it could only ever re-serve it. A124: and never a held one (a key
    nobody has confirmed after a dispute; A123: an item its reporters
    quarantined or staff retired)."""
    return states_final_answer(item) and bool(getattr(item, "rubric", None)) and not held(item)
