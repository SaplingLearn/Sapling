"""Every flag declares its lifecycle, and no release flag outlives its date (Trov ticket 189).

ADR 0029 "Lifecycle": a flag is either a `control` flag (permanent: a kill
switch, an operating switch or a nav hide; no `remove_by`) or a `release`
flag (a rollout; `remove_by` required). A release flag past its `remove_by`
fails this file: graduate it (delete the off path), delete the feature, or
move the date in a reviewed one-line change. Deleting a flag also needs a
migration that deletes its stored rows; tests/test_feature_flag_seeds_registered.py
holds that half (every key a migration leaves stored is registered).
"""

from __future__ import annotations

from datetime import date

import pytest

from services.feature_flag_registry import (
    FLAG_KINDS,
    FLAG_OWNERS,
    REGISTRY,
    UNDATED_REMOVE_BY,
    FlagDef,
)


def test_every_flag_declares_a_kind_and_an_owner():
    missing = sorted(k for k, f in REGISTRY.items()
                     if f.kind not in FLAG_KINDS or f.owner not in FLAG_OWNERS)
    assert not missing, f"flags without a valid kind/owner: {missing}"


def test_release_flags_have_a_date_and_control_flags_have_none():
    wrong = sorted(k for k, f in REGISTRY.items()
                   if (f.kind == "release") != (f.remove_by is not None))
    assert not wrong, f"release needs remove_by, control must not have one: {wrong}"


def test_no_release_flag_is_past_its_remove_by():
    today = date.today()
    overdue = sorted(f"{k} ({f.owner}, {f.remove_by})" for k, f in REGISTRY.items()
                     if f.kind == "release" and f.remove_by is not None
                     and f.remove_by < today)
    assert not overdue, (
        f"release flags past remove_by: {overdue}. Graduate the flag (delete its "
        "off path and add a migration that deletes its rows), delete the "
        "feature, or move the date in a reviewed change."
    )


def test_nav_hides_are_control_flags():
    hides = {k: f.kind for k, f in REGISTRY.items() if k.startswith("hide_")}
    assert hides and set(hides.values()) == {"control"}


def test_the_undated_default_is_a_real_future_review_point():
    # Guards the rule against a far-future default that would never fire.
    assert UNDATED_REMOVE_BY <= date(2027, 6, 30)


@pytest.mark.parametrize("kwargs", [
    {"kind": "release", "owner": "andres"},                      # no date
    {"kind": "control", "owner": "andres", "remove_by": date(2027, 1, 1)},
    {"kind": "rollout", "owner": "andres"},                      # unknown kind
    {"kind": "control", "owner": "someone"},                     # unknown owner
])
def test_a_bad_lifecycle_is_refused_at_declaration(kwargs):
    with pytest.raises(ValueError):
        FlagDef("probe", ("off", "on"), "d", False, **kwargs)
