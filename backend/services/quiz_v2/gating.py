"""Running the item gates over a written batch (spec §6.5 step 3, A145).

`checking.py` takes a `gate_status` and acts on it. This is what produces
one. Without it every candidate would carry the default — `verified` — and
the gates would be a parameter nobody ever set: items served as
evidence-eligible having passed no check at all.

Two checks, both on `quiz_check` — a model **other** than the writer's
(A145). That independence is the whole point: a model asked to check its
own work agrees with itself.

- the A119 **concept check**: which one of the course's concepts does this
  question test? Evidence lands on the attempt's concept, so a question
  that actually tests a different one would move the wrong belief.
- the A124 **blind key solve**: solved from the question, the options under
  their served labels and the passages it was written from — never the key,
  never the explanation. If an independent model reading only what the
  student reads cannot reach the stored answer, the item is unanswerable
  rather than hard.

`learning/quiz_gates.py::decide` combines them, unchanged. Nothing here
re-decides what the loop already decides; it gathers the inputs and hands
them over.

**Unavailable is not a pass.** A check that did not answer gives
`PRACTICE`: the item is still served — a student's quiz should not fail
because a provider was slow — but it is never evidence. The one thing that
must not happen is an unchecked item counting towards mastery.
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, replace

from learning import quiz_gates

logger = logging.getLogger("routes.quiz_v2")

#: A145: the gate verdicts, re-exported so callers read one spelling.
VERIFIED = quiz_gates.VERIFIED
PRACTICE = quiz_gates.PRACTICE
DROPPED = quiz_gates.DROPPED

#: How many items are gated at once. The checks are two model calls per
#: item, so an ungated burst is the same rate-limit problem the writer has.
MAX_CONCURRENT = 4


@dataclass(frozen=True)
class Verdict:
    """One item's gate, and the two halves that produced it."""

    status: str
    alignment: str = quiz_gates.ALIGNMENT_UNVERIFIED
    key: str = quiz_gates.KEY_UNVERIFIED

    @property
    def servable(self) -> bool:
        return self.status != DROPPED

    @property
    def evidence_eligible(self) -> bool:
        return self.status == VERIFIED


#: What a check that did not answer produces. Named rather than written
#: inline at three call sites, so "unavailable is not a pass" is one fact.
UNAVAILABLE = Verdict(PRACTICE)


def decide(alignment: str, key: str, *, grounded: bool) -> Verdict:
    """The loop's own rule, in this module's shape."""
    gate = quiz_gates.decide(alignment, key, grounded=grounded)
    return Verdict(gate.status, gate.alignment, gate.key)


async def gate_batch(
    candidates: list,
    *,
    check_alignment,
    solve_blind,
    concept_names: dict[str, str],
) -> list:
    """Every candidate, with its gate verdict attached.

    `check_alignment` and `solve_blind` are injected so this is testable
    without a model: the first answers "which concept does this test", the
    second "what is the answer, reading only what the student reads".

    A candidate whose gate is DROPPED comes back carrying that status rather
    than being removed here — `checking.py` is the one place an item is
    thrown away, and two modules dropping items is two places to look when
    a session comes up short.
    """
    gate = asyncio.Semaphore(MAX_CONCURRENT)

    async def one(candidate):
        async with gate:
            return await _gate_one(
                candidate, check_alignment=check_alignment,
                solve_blind=solve_blind, concept_names=concept_names,
            )

    verdicts = await asyncio.gather(
        *(one(c) for c in candidates), return_exceptions=True)
    out = []
    for candidate, verdict in zip(candidates, verdicts, strict=True):
        if isinstance(verdict, BaseException):
            # Fail closed on the EVIDENCE question, open on the serving one.
            logger.warning("quiz_v2: gating slot %s failed", candidate.slot,
                           exc_info=verdict)
            verdict = UNAVAILABLE
        out.append(replace(candidate, gate_status=verdict.status))
    return out


async def _gate_one(candidate, *, check_alignment, solve_blind, concept_names):
    """One item through both checks."""
    wanted = candidate.concept_node_id
    named = await check_alignment(candidate, concept_names)
    alignment = _alignment_of(named, wanted)

    solved = await solve_blind(candidate)
    key = _key_of(solved, candidate)

    # `grounded` changes what an unsolved item means (A124): with passages,
    # "cannot settle one answer" is about the QUESTION and the item is
    # dropped; without them it says nothing and the item is practice.
    source = (candidate.payload or {}).get("source") or {}
    grounded = bool(source.get("chunk_ids"))
    return decide(alignment, key, grounded=grounded)


def _alignment_of(named: str | None, wanted: str | None) -> str:
    """A119: did the checker name the concept this item will be evidence
    for?

    `None` is "no complete answer", which is unverified — not misaligned.
    The difference matters: misaligned DROPS the item, unverified only
    withholds its evidence, and treating a provider timeout as "this
    question is about the wrong thing" would throw away good items whenever
    the checker was slow.
    """
    if named is None:
        return quiz_gates.ALIGNMENT_UNVERIFIED
    if wanted and named == wanted:
        return quiz_gates.ALIGNED
    return quiz_gates.MISALIGNED


def _key_of(solved, candidate) -> str:
    """A124: did an independent solve reach the stored answer?

    Compared in code, never by asking a model whether it agrees with
    itself.
    """
    if getattr(candidate, "key_verified", False):
        # §4.16 step 3 already solved this item blind, on this same slot,
        # against the drawing a student sees. Asking the generic solve to
        # repeat that in letters would not be a second opinion — it would
        # be a worse one, on a question it cannot read.
        return quiz_gates.KEY_AGREED
    if solved is None:
        return quiz_gates.KEY_UNVERIFIED
    if solved == quiz_gates.KEY_UNSOLVED or not str(solved).strip():
        # An EMPTY answer is "I could not solve this", not "I solved it and
        # got something else". Falling through to the comparison below made
        # every unsolved item DISPUTED, which drops it — so a solver that
        # declined, was truncated, or simply had nothing to say silently
        # deleted good questions. A124 holds a disputed key because two
        # answers conflict; one answer and a blank do not conflict.
        return quiz_gates.KEY_UNSOLVED
    expected = _expected_answer(candidate)
    if expected is None:
        # Nothing to compare against: a type whose key the blind solve
        # cannot express. Unverified, so the item serves and is not
        # evidence — never silently agreed.
        return quiz_gates.KEY_UNVERIFIED
    return quiz_gates.KEY_AGREED if solved == expected else quiz_gates.KEY_DISPUTED


def _expected_answer(candidate) -> str | None:
    """The stored answer in the shape a blind solve returns it.

    A choice item is its correct option's LETTER, which is what the solve
    is asked for and what `item_keys.compare` uses. A `tf` is "True" or
    "False". Anything else returns None rather than being guessed at.
    """
    key = candidate.key or {}
    payload = candidate.payload or {}
    options = payload.get("options")
    correct = key.get("correct")
    if isinstance(options, list) and isinstance(correct, list) and len(correct) == 1:
        index = correct[0]
        if isinstance(index, int) and 0 <= index < len(options):
            return chr(ord("A") + index)
    if isinstance(key.get("value"), bool):
        return "True" if key["value"] else "False"
    return None


def counts(candidates: list) -> dict[str, int]:
    """How many landed in each verdict — for `generation_json` and §13."""
    tally = {VERIFIED: 0, PRACTICE: 0, DROPPED: 0}
    for candidate in candidates:
        status = getattr(candidate, "gate_status", PRACTICE)
        tally[status] = tally.get(status, 0) + 1
    return tally


__all__ = [
    "DROPPED",
    "MAX_CONCURRENT",
    "PRACTICE",
    "UNAVAILABLE",
    "VERIFIED",
    "Verdict",
    "counts",
    "decide",
    "gate_batch",
]
