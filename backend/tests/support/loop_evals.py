"""The loop tutor eval module, loaded as the tests score it (#927)."""

from __future__ import annotations


def _loop_eval_module():
    """tests/evals/loop_tutor.py, loaded like test_learning_check_items loads its
    eval module: the eval prepends tests/evals to sys.path, which is restored."""
    import importlib.util
    import sys
    from pathlib import Path

    path = Path(__file__).parents[1] / "evals" / "loop_tutor.py"
    spec = importlib.util.spec_from_file_location("_eval_loop_tutor", path)
    mod = importlib.util.module_from_spec(spec)
    # registered first: pydantic resolves the eval models' postponed annotations through it
    sys.modules[spec.name] = mod
    saved = list(sys.path)
    try:
        spec.loader.exec_module(mod)
    finally:
        sys.path[:] = saved
    return mod


def _reply(mod, served, *, raw=None, rung=0, reveals=False, retries=0, rescued=False):
    return mod.LoopReply(
        raw=served if raw is None else raw,
        served=served,
        turn=served,
        judgement=mod.RungJudgement(rung=rung, reveals_final_answer=reveals, evidence="e"),
        retries=retries,
        rescued=rescued,
        requests=1 + retries,
    )


def _score(mod, evaluator, inputs, reply, **metadata):
    from types import SimpleNamespace

    ctx = SimpleNamespace(inputs=inputs, output=reply, metadata=metadata)
    return evaluator.evaluate(ctx)
