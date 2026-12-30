"""Shared by the session goal tests (#927)."""

import pytest

from tests.split_patches import patch_loop
from tests.support.probe_planner import LOOP, NEXT, PLAN_Q, client


@pytest.fixture(autouse=True)
def _open_write_harness(probe):
    original = probe.save.side_effect

    def save(sid, state, *, expected_rev, require_open=False):
        return original(sid, state, expected_rev=expected_rev)

    probe.save.side_effect = save


def set_goal(targets=("B",), text="Prepare for my private internship"):
    return client.post(
        f"{LOOP}/goal",
        json={
            **NEXT,
            "goal": {
                "text": text,
                "target_node_ids": list(targets),
            },
        },
    )


def proposal(probe, targets=("T",)):
    assert set_goal(targets).status_code == 200
    probe.store["doc"]["phase"] = "plan"
    response = client.get(f"{LOOP}/plan", params=PLAN_Q)
    assert response.status_code == 200
    return response.json()


def approve(body, ids):
    with patch_loop("store_brief"):
        return client.post(
            f"{LOOP}/plan/approve",
            json={**NEXT, "concept_ids": ids, "goal_version": body["goal_version"]},
        )
