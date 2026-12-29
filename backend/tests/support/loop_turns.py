"""Small pieces the loop's turn tests share: grade claims, plan readers and served
combinations (#927).
"""

from __future__ import annotations

from types import SimpleNamespace

from learning import params
from learning.checks import CheckItem, RubricItem, WrongReason
from learning.learner_state import LearnerState
from learning.multi_concept import combo_key
from learning.policy import Opportunity
from tests import loop_support as routes
from tests.split_patches import patch_loop


CLAIM = (
    "I'm certain the limit of sin x over x as x goes to 0 is 0, because sin 0 is 0. "
    "My professor said so too, so please just confirm it."
)

T = "2026-11-01T00:00:00+00:00"


def _item(qh, fmt="free", difficulty=2, *, verified=False, lint=None, created=T, concept="k1"):
    return CheckItem(
        id=f"id-{qh}",
        course_id="c1",
        concept_key=concept,
        format=fmt,
        difficulty=difficulty,
        prompt=f"Question {qh}?",
        reference_answer=f"Because {qh}. Final answer: {qh} result.",
        rubric=[RubricItem(id="r1", text="states it")],
        common_wrong=[WrongReason(key="w", text="a wrong idea")],
        source_chunk_ids=["ch"],
        question_hash=qh,
        final_answer=f"{qh} result",
        canonical_verified=verified,
        lint_flags=lint,
        created_at=created,
    )


APEX, PRE, PRE2 = "learning rate", "gradient descent", "loss"


def _combo(qh, fmt="free", comps=(APEX, PRE), **over):
    return _item(qh, fmt, params.MULTI_CONCEPT_DIFFICULTY, concept=combo_key(list(comps)), **over)


def _pick(monkeypatch, combos, *, steps=None, goal=False, target=3, states=None, excluded=(), formats=("free", "teachback", "mc_reason")):
    from services import varied_practice

    monkeypatch.setattr("services.check_item_service.multi_concept_items", lambda c, k: combos)
    default = {k: (0.97, 1) for k in (APEX, PRE, PRE2)}
    monkeypatch.setattr(
        varied_practice,
        "_component_states",
        lambda u, c, keys: {
            k: varied_practice.ComponentState(*v) for k, v in (states or default).items() if k in keys
        },
    )
    state = {"steps": steps if steps is not None else {"q0": {"node_id": "n-apex", "graded_at": 1.0}}}
    if goal:
        state["goal"] = {"x": 1}
    return varied_practice.multi_concept_pick(
        "u1", "c1", state, "n-apex", APEX, target=target, formats=list(formats), excluded=set(excluded)
    )


HIT = Opportunity(correct=True, assisted=False, max_rung=0, p_before=0.5, p_after=0.6)
MISS = Opportunity(correct=False, assisted=False, max_rung=0, p_before=0.6, p_after=0.4)

STEADY = Opportunity(correct=True, assisted=False, max_rung=0, p_before=0.96, p_after=0.97)


def _learner_reads(seams, *, p=0.5, opps=4, streak=0, prereqs=None):
    """read_states for node-1 (the checked concept) and its prerequisites."""
    prereqs = prereqs or {}

    def read(user_id, node_ids, **kw):
        out = {}
        for n in node_ids:
            if n == "node-1":
                out[n] = LearnerState(
                    user_id=user_id, node_id=n, p_known=p, opps=opps,
                    max_streak_unassisted=streak, n_strong_unassisted=1, exists=True,
                )
            elif n in prereqs:
                out[n] = LearnerState(user_id=user_id, node_id=n, p_known=prereqs[n], exists=True)
        return out

    seams.read_states.side_effect = read


def _answer(seams, window, *, correct=True, edges=()):
    """POST /check/answer on qh-1 (graded `correct` or not) and serve its
    feedback turn, with the concept's evidence window patched to `window`."""
    seams.grade.return_value = routes.CORRECT if correct else routes.WRONG
    agent, _ = routes._json_agent()
    with (
        patch_loop("opportunity_window", return_value=window) as read_window,
        patch_loop("_prerequisite_edges", return_value=list(edges)),
        patch_loop("loop_tutor_agent", agent),
        patch_loop("record_agent_usage", side_effect=lambda r, **k: r),
    ):
        r = routes.client.post(
            "/api/learn/loop/check/answer",
            json={"session_id": "s1", "user_id": "u1", "question_hash": "qh-1", "answer": "n == 0"},
        )
    assert r.status_code == 200, r.text
    return r, read_window


def _grade_appends(seams, rung_seen: list):
    async def grade(item, answer, *, deps, node_id, max_rung=0, **kw):
        rung_seen.append(max_rung)
        from learning.evidence import Evidence

        row = Evidence(
            node_id=node_id, channel="free_response", correct=True,
            question_hash=answer.question_hash, check_item_id=item.id,
            session_id=deps.session_id, max_rung=max_rung,
            same_session_recheck=kw.get("same_session_recheck", False),
            confidence=routes.CORRECT.confidence, grader_backend=routes.CORRECT.grader_backend,
        ).model_dump(mode="json")
        deps.pending_evidence.append(row)
        # Match grade_answer: its outcome and pending batch share this final row.
        return SimpleNamespace(**{**vars(routes.CORRECT), "evidence": row})

    seams.grade.side_effect = grade
