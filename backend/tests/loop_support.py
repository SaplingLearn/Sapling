"""The loop route tests' shared harness (#927): the route client, the active item,
the budget and grade outcomes, session documents, and the `seams`, `gate_on` and
`no_rate_limit` fixtures. A test module imports the fixtures it uses from here,
never from another test module.

Everything below the model is patched where the loop looks it up (`patch_loop`:
the route and the services/loop/ modules, #118); no DB, no LLM.
"""

from __future__ import annotations

import json
from contextlib import ExitStack, nullcontext
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from learning import checks, leak, policy
from learning.checks import CheckItem, RubricItem, WrongReason
from learning.learner_state import LearnerState
from learning.loop_state_store import LoadedLoopState, SaveOutcome
from learning.params import BAND_DEVELOP_MAX
from learning.policy import LoopState
from main import app
from routes import learn_loop
from services import ai_budget
from services.agent_events import SaplingEvent
from tests.agent_run_fakes import FakeRunResult
from tests.split_patches import patch_loop


client = TestClient(app)

T0 = 1_790_000_000.0  # when the active item was first shown (float seconds, PKG-06's store)
NOW = T0 + 600.0  # the route clock in these tests: ten minutes of independent work

ITEM = CheckItem(
    id="item-1",
    course_id="c1",
    concept_key="recursion",
    format="free",
    difficulty=2,
    prompt="What stops factorial(0) from recursing?",
    reference_answer="The base case returns 1 when n equals 0 without a recursive call.",
    final_answer="The base case returns 1",  # A34 (PKG-04's structured answer)
    canonical_answer=None,
    rubric=[RubricItem(id="r1", text="names the base case"), RubricItem(id="r2", text="returns 1")],
    common_wrong=[WrongReason(key="no_base", text="no base case")],
    source_chunk_ids=["ch-1", "ch-2", "ch-3"],
    stepwise=False,
    question_hash="qh-1",
)
RESET = datetime(2026, 9, 27, tzinfo=timezone.utc)

NORMAL = SimpleNamespace(
    level="normal",
    reset_at=None,
    pause_novice=False,
    tier_ceiling="deep",
    scope=None,
    session_capped=False,
)

HARD = SimpleNamespace(
    level="hard",
    reset_at=RESET,
    pause_novice=True,
    tier_ceiling="none",
    scope="daily_usd",
    session_capped=False,
)

CORRECT = SimpleNamespace(
    correct=True,
    confidence=0.9,
    unavailable=False,
    refused=None,
    grader_backend="gemini",
    feedback_hint="",
    matched_wrong_key=None,
    wrong_key=None,
    evidence={"node_id": "node-1", "channel": "free_response", "correct": True, "assisted": False},
)
WRONG = SimpleNamespace(
    **{
        **vars(CORRECT),
        "correct": False,
        "evidence": {
            "node_id": "node-1",
            "channel": "free_response",
            "correct": False,
            "assisted": False,
        },
    }
)
UNAVAILABLE = SimpleNamespace(
    **{**vars(CORRECT), "correct": None, "unavailable": True, "evidence": None}
)
#: A33: the guard refused the answer (a refused outcome is also `unavailable`).
REFUSED = SimpleNamespace(**{**vars(UNAVAILABLE), "refused": "grader_directive"})


def _sse_events(text: str) -> list[dict]:
    out = []
    for line in text.splitlines():
        if line.startswith("data:"):
            out.append(json.loads(line.split("data:", 1)[1]))
    return out


def _step(**fields) -> dict:
    step = {
        "rung": 1,
        "attempts": 0,
        "first_shown_at": T0,
        "last_rung_at": None,
        "attempted_at": [],
        "showed_work": False,
        "exam_mode": False,
        "check_item_id": "item-1",
        "node_id": "node-1",
        "taught": True,
        "feedback_given": False,
    }
    step.update(fields)
    return step


def _state(**step_fields) -> dict:
    """A session with qh-1 active (PKG-06's document: `current` + `steps`), past
    the probe and the plan (PKG-08's `phase`: teaching routes run only then)."""
    return {"phase": "teach", "current": "qh-1", "steps": {"qh-1": _step(**step_fields)}}


def _graded(verdict: str, **over) -> dict:
    """qh-1 graded by _grade_submission, its feedback turn not served yet."""
    correct = verdict == "correct"
    return _state(
        graded_at=NOW - 5,
        graded=1,
        wrong=0 if correct else 1,
        last_correct=correct,
        last_verdict=verdict,
        first_attempt_correct=correct,
        max_rung=1,
        assisted=True,
        channel="free_response",
        confidence=0.9,
        grader_backend="gemini",
        fsrs_rating=2 if correct else 1,
        p_before=0.5,
        **over,
    )


def _out(body: str = "The base case stops it.") -> dict:
    """A structured LoopTurnOut whose body is `body` (PKG-07 unblock S1)."""
    return {"key_idea": "The base case ends the recursion.", "body": body, "question": "Next?"}


def _turn_result(reply: str | dict) -> FakeRunResult:
    out = reply if isinstance(reply, dict) else _out(reply)
    return FakeRunResult(out, [])


def _json_agent(reply: str | dict = "It stops the recursion."):
    """A loop agent whose run returns the structured turn (`reply` is its body,
    or the whole LoopTurnOut); the route serves `render_turn` of it."""
    agent, seen = MagicMock(), {}

    async def _run(msg, **kw):
        seen["msg"], seen["kw"] = msg, kw
        return _turn_result(reply)

    agent.run = _run
    return agent, seen


@pytest.fixture(autouse=True)
def no_rate_limit():
    """The A20 dependency reads llm_usage; route tests override it (a dedicated
    test proves which routes declare it)."""
    app.dependency_overrides[ai_budget.enforce_rate_limit] = lambda: None
    # the delegation lines' inline check (review round 3, m3); pinned in
    # tests/test_learn_loop_hardening.py
    with patch("services.ai_budget.enforce_rate_limit_for", return_value=None):
        yield
    app.dependency_overrides.pop(ai_budget.enforce_rate_limit, None)


@pytest.fixture
def gate_on():
    with nullcontext(MagicMock()) as g:
        yield g


@pytest.fixture
def seams():
    """Every impure dependency the loop routes touch, patched at the route seam."""
    # A38 06(q): the store's compare-and-set, in memory. `conflicts` makes the
    # next N saves lose the race (another writer's `racer(doc)` lands first, so
    # the route's mutate must re-apply to the fresh document).
    store = {"doc": _state(), "rev": 0, "conflicts": 0, "racer": None}

    def _load(session_id):
        doc = LoopState.from_json(json.loads(json.dumps(store["doc"])))
        return LoadedLoopState(doc, store["rev"])

    def _save(session_id, state, *, expected_rev, require_open=False):
        if store["conflicts"]:
            store["conflicts"] -= 1
            if store["racer"] is not None:
                store["racer"](store["doc"])
            store["rev"] += 1
            return SaveOutcome.CONFLICT
        assert expected_rev == store["rev"], "saved against a stale revision"
        store["doc"] = json.loads(json.dumps(state.to_json()))
        store["rev"] += 1
        return SaveOutcome.SAVED

    p_known = {"node-1": 0.5}
    n_strong: dict[str, int] = {}
    opps: dict[str, int] = {}

    def _read_states(user_id, node_ids, **kw):
        return {
            n: LearnerState(
                user_id=user_id,
                node_id=n,
                p_known=p_known[n],
                exists=True,
                # A110 (c): a seeded profic belief is a confirmed one (one strong
                # unassisted observation) unless a test overrides it
                n_strong_unassisted=n_strong.get(n, 1 if p_known[n] >= BAND_DEVELOP_MAX else 0),
                # a seeded belief is a measured one (graded once) unless a test
                # sets 0: a row only propagation wrote (#866 K22/K52)
                opps=opps.get(n, 1),
            )
            for n in node_ids
            if n in p_known
        }

    with ExitStack() as stack:

        def p(name, **kw):
            return stack.enter_context(patch_loop(name, **kw))

        ns = SimpleNamespace(store=store, p_known=p_known, n_strong=n_strong, opps=opps)
        ns.load = p("load_loop_state", side_effect=_load)
        # the REAL update_loop_state runs over the store's own load/save
        stack.enter_context(patch("learning.loop_state_store.load_loop_state", side_effect=_load))
        ns.save = stack.enter_context(
            patch("learning.loop_state_store.save_loop_state", side_effect=_save)
        )
        ns.scope = p("_session_scope", return_value=("off-1", "c1"))
        ns.item = p("get_check_item", return_value=ITEM)
        # spec §13 A121: the probe-phase opener's one read (check-in vs plan intro)
        ns.has_items = p("course_has_items", return_value=True)
        ns.list_items = p("list_items", return_value=[])
        ns.node = p("_node_for_item", return_value="node-1")
        ns.prereq = p("_prereq_proficient", return_value=True)
        ns.read_states = p("read_states", side_effect=_read_states)
        # The policy's own answers, in call order. The tier a turn RUNS on is what
        # the committed LOOP_ROUTABLE_TIERS makes of the last one (#923).
        ns.policy_tiers, policy_tier = [], policy.model_tier

        def _policy_tier(*args, **kw):
            ns.policy_tiers.append(policy_tier(*args, **kw))
            return ns.policy_tiers[-1]

        ns.model_tier = p("policy.model_tier", wraps=_policy_tier)
        ns.ceiling = p("policy.ceiling_with_reason", wraps=policy.ceiling_with_reason)
        ns.context_policy = p("policy.context_policy", wraps=policy.context_policy)
        ns.ai_budget = p("ai_budget")
        ns.detect = p("detect_leak", wraps=leak.detect_leak)
        ns.zpd = p("zpd_events")
        ns.save_msg = p("save_message")
        ns.events = p("events_service")
        ns.consume = p("_consume_pending")
        from services.tutor.pending import _consume_pending_off_loop
        ns.consume_async = p("_consume_pending_off_loop", wraps=_consume_pending_off_loop)
        p("_load_message_history", return_value=[])
        ns.blocks = p("_context_blocks", return_value=["CTX"])
        ns.by_id = p("chunks_for_ids", return_value=[])
        ns.tier_run_kwargs = p(
            "tier_run_kwargs",
            side_effect=lambda tier, *, tool_choice=None: {
                "model": f"MODEL:{tier}",
                "model_settings": {"tool_choice": tool_choice},
            },
        )
        p("_now_s", return_value=NOW)
        ns.grade = AsyncMock(return_value=CORRECT)

        async def grade_with_evidence(item, answer, **kw):
            outcome = await ns.grade(item, answer, **kw)
            if not outcome.unavailable and not outcome.refused and not kw["deps"].pending_evidence:
                from learning.evidence import Evidence, stated_confidence
                ev = Evidence(
                    **{**(outcome.evidence or {}), "node_id": kw["node_id"],
                       "correct": bool(outcome.correct), "idk": answer.idk,
                       "session_id": kw["deps"].session_id, "check_item_id": item.id,
                       "question_hash": item.question_hash, "max_rung": kw["max_rung"],
                       "same_session_recheck": kw["same_session_recheck"],
                       "grader_backend": outcome.grader_backend, "confidence": outcome.confidence,
                       # spec §13 A127: the stated label, as the real grade_answer journals it
                       "student_confidence": stated_confidence(answer.confidence, idk=answer.idk),
                       # spec §13 A141: as the real grade_answer flags a multi-concept apex
                       "multi_concept": bool(kw.get("multi_concept"))},
                )
                row = ev.model_dump(mode="json")
                kw["deps"].pending_evidence.append(row)
                outcome = SimpleNamespace(**{**vars(outcome), "evidence": row})
            return outcome

        p("grade_answer", new=grade_with_evidence)
        ns.seen_hashes = p("seen_hashes", return_value=set())
        ns.revealed_hashes = p("revealed_hashes", return_value=set())
        ns.reported_hashes = p("reported_hashes", return_value=set())  # spec §13 A113
        # PKG-14 (spec §13 A88): the open posed items a served turn is scanned
        # against, and the learning_reveals store (none by default)
        ns.open_posed = p("posed_items", return_value=([], None))  # A93: (items, overflow)
        ns.record_reveals = p("record_reveals")
        ns.record_unscanned = p("record_unscanned")
        ns.unscanned_since = p("unscanned_since", return_value=False)
        # PKG-10 (A76): the evidence-journal half of the re-check rule
        ns.journal = stack.enter_context(
            patch("learning.misconceptions.recent_evidence", return_value=[])
        )
        ns.select_item = p("select_item", wraps=checks.select_item)
        ns.reserve = p("posttest_reserves", return_value=frozenset({"qh-reserve"}))
        ns.concept_key = p("_concept_key_for_node", return_value="recursion")
        # #866 K08: the approved plan's names, read when a request moved its cursor
        ns.plan_names = p("_plan_node_names", return_value={})
        ns.flush = p("flush_pending", return_value=[{"node_id": "node-1"}])
        ns.receipts = {}

        def committed_receipt(user_id, operation):
            if operation not in ns.receipts:
                from learning import grade_checkpoint
                from learning.evidence import Evidence, planning_observation
                entry = store["doc"]["steps"]["qh-1"]
                saved = grade_checkpoint.open_checkpoint(entry[grade_checkpoint.KEY], kind="check",
                    operation_id=operation, user_id=user_id, session_id="s1", course_id="c1", question_hash="qh-1")
                ns.receipts[operation] = {"operation_id": operation, "user_id": user_id, "course_id": "c1",
                    "posteriors": dict(p_known),
                    "observations": [planning_observation(Evidence.model_validate(ev)) for ev in saved.evidence]}
            return ns.receipts[operation]

        ns.receipt = p("read_evidence_receipt", side_effect=committed_receipt)
        ns.ai_budget.check.return_value = NORMAL
        yield ns


def _loop_prefix() -> str | None:
    """Where main.py mounts the loop router. fastapi 0.138 keeps an included
    router as one entry in app.routes (no flattened `.path`s; see
    tests/test_auth_test_login.py), so the router's own routes are the seam."""

    for r in app.routes:
        ctx = getattr(r, "include_context", None)
        if ctx is not None and ctx.included_router is learn_loop.router:
            return ctx.prefix
    return None


def _declared() -> dict:

    return {
        _loop_prefix() + r.path: {d.call for d in r.dependant.dependencies}
        for r in learn_loop.router.routes
    }


def _fake_stream(reply="Key idea: the base case. What input stops it?"):
    """stream_structured_turn's contract: tokens and done.reply carry
    transform(render); on_complete gets the untransformed render."""

    async def fake(**kwargs):
        xf = kwargs.get("transform") or (lambda t: t)
        shown = (kwargs.get("transform_final") or xf)(reply)
        yield SaplingEvent(type="status", step="start", message="Starting.")
        yield SaplingEvent(type="token", step="reply", message="", data={"delta": shown})
        extra = kwargs["on_complete"](reply, {}, []) or {}
        yield SaplingEvent(
            type="done",
            step="reply",
            message="Complete.",
            data={"graph_update": {}, "mastery_changes": [], **extra, "reply": shown},
        )

    return fake


def _answer(**kw) -> dict:
    return {"session_id": "s1", "user_id": "u1", "question_hash": "qh-1", **kw}


def _feedback_agent(reply="Right: the base case stops it. What would factorial(1) return?"):
    agent, seen = _json_agent(reply)
    return (
        patch_loop("loop_tutor_agent", agent),
        patch_loop("record_agent_usage", side_effect=lambda r, **k: r),
        seen,
    )


_SIBLING_KW = dict(
    course_id="c1",
    concept_key="recursion",
    format="free",
    difficulty=2,
    rubric=[RubricItem(id="r1", text="x"), RubricItem(id="r2", text="y")],
    common_wrong=[WrongReason(key="k", text="t")],
    source_chunk_ids=[],
    stepwise=True,
)


def _sibling(qh: str, prompt: str, reference: str, final: str) -> CheckItem:
    return CheckItem(
        id=f"item-{qh}",
        question_hash=qh,
        prompt=prompt,
        reference_answer=reference,
        final_answer=final,
        **_SIBLING_KW,
    )


def _attempt(**kw) -> dict:
    return {
        "session_id": "s1",
        "user_id": "u1",
        "question_hash": "qh-1",
        "attempt_text": "n == 0",
        **kw,
    }


def _hint() -> dict:
    return {"session_id": "s1", "user_id": "u1", "question_hash": "qh-1"}


#: Spec §13 A120: the live walkthrough's draft (2026-11-08). Typed into the
#: attempt box, then Hint: /step/attempt judged it no genuine attempt, so /hint
#: answered no_genuine_attempt and the UI said "Give it a real try first".
_HEDGED_PARTIAL = (
    "Separate chaining keeps colliding keys in a list at the slot. "
    "I'm not sure what the other strategy is called."
)


def _opener_patches():
    return (
        patch_loop("_get_course_id_for_topic", return_value="c1"),
        patch_loop("resolve_offering", return_value="off-1"),
        patch_loop("get_graph", return_value={"nodes": []}),
    )


PLAN_STATE = {
    "plan": {"approved": ["node-1", "node-2"], "cursor": 0},
    "concept": "node-1",
    "teach_turns": 0,
    "concept_checks": 0,
}


def _plan_state(**over) -> dict:
    st = json.loads(json.dumps(PLAN_STATE))
    st.update(over)
    return st


def _iso(qh: str, *, difficulty: int = 2, fmt: str = "free", final: str | None = "x") -> CheckItem:
    return ITEM.model_copy(
        update={
            "id": f"item-{qh}",
            "question_hash": qh,
            "difficulty": difficulty,
            "format": fmt,
            "final_answer": final,
        }
    )


def _unknown_attempt(qh="qh-1") -> dict:
    return {
        "question_hash": qh,
        "node_id": "node-1",
        "correct": False,
        "wrong_key": None,
        "confidence": None,
        "difficulty": 2,
        "idk": False,
        "isomorph_of": None,
    }
