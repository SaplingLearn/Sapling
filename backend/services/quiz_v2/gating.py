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

#: What the concept check's "none of the listed concepts" is recorded as
#: (`wire._align_all`), in place of a node id.
NO_CONCEPT = "__none__"

#: Types that ask about a METHOD, with the concept as the setting. `design`
#: asks which variable is changed and which is measured in an experiment
#: ABOUT the concept, and A119's checker is told to name what a question
#: asks the student to find, "not a concept the question names only as its
#: setting". So for these it answers NONE, correctly, every time: with the
#: real checker a sound `design` item was dropped in three runs out of
#: three, and a session of that type could not be built. NONE on one of
#: these is "not evidence for this concept", which is PRACTICE; naming a
#: DIFFERENT listed concept still drops it, as for any type.
METHOD_TYPES = frozenset({"design"})


def decide(alignment: str, key: str, *, grounded: bool) -> Verdict:
    """The loop's own rule, in this module's shape."""
    gate = quiz_gates.decide(alignment, key, grounded=grounded)
    return Verdict(gate.status, gate.alignment, gate.key)


#: Payload fields that are not part of the question a student reads: the
#: server's own (the concept tag would answer the concept check, and the
#: explanation states the answer), and settings that only shape the screen.
_NOT_READ = frozenset({
    "concept", "source", "explanation", "group", "media", "diagram", "drawn_by",
    "width", "allow_work", "dictation", "max_words", "max_turns", "reveal",
    "calculation", "kind", "paragraph_starts", "placeholder", "key", "id",
})

#: A bound on what one question hands the checks. A passage is the longest
#: thing a type holds, and it fits several times over.
MAX_READ_CHARS = 6_000


def reads(payload: dict | None, *, skip: tuple[str, ...] = ()) -> str:
    """The question as a student reads it, as plain text for the checks.

    Both checks were handed `payload.prompt` and nothing else. For most
    types the prompt is the instruction ("Decide whether this statement is
    true or false", "Sort each event by the division it happens in") and
    the question is in the other fields, so the concept check could not
    tell what was being asked and named no concept, which drops the item.
    With the real checker that dropped a true/false, a sort, a position
    and a passage question out of twenty-five, every one of them sound.

    Generic on purpose: twenty-six hand-written renderers would drift from
    their payloads. Every string a student is shown is included, labelled
    by its field, in the payload's own order with the prompt first.
    """
    payload = payload if isinstance(payload, dict) else {}
    lines: list[str] = []
    for name in ("prompt", "stem"):
        if payload.get(name) and name not in skip:
            lines.append(str(payload[name]))
    for name, value in payload.items():
        if name in ("prompt", "stem") or name in skip or name in _NOT_READ:
            continue
        _read_into(lines, name, value)
    return "\n".join(lines)[:MAX_READ_CHARS]


def _read_into(lines: list[str], name: str, value) -> None:
    label = name.replace("_", " ")
    if isinstance(value, bool) or value is None:
        return
    if isinstance(value, (str, int, float)):
        if str(value).strip():
            lines.append(f"{label}: {value}")
    elif isinstance(value, list):
        if name == "segments":
            # `fill`: the sentence, with each gap shown as a gap.
            lines.append("".join(
                part if isinstance(part, str) else "_____" for part in value))
        elif all(isinstance(entry, (str, int, float)) for entry in value):
            lines.append(f"{label}:")
            lines.extend(f"  {n}. {entry}" for n, entry in enumerate(value, start=1))
        else:
            for n, entry in enumerate(value, start=1):
                _read_into(lines, f"{label} {n}", entry)
    elif isinstance(value, dict):
        for inner, entry in value.items():
            if inner not in _NOT_READ:
                _read_into(lines, f"{label} {inner}", entry)


async def gate_batch(
    candidates: list,
    *,
    check_alignment,
    solve_blind,
    concept_names: dict[str, str],
    solve_reads_passages: bool = False,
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
                solve_reads_passages=solve_reads_passages,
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


async def _gate_one(candidate, *, check_alignment, solve_blind, concept_names,
                    solve_reads_passages: bool = False):
    """One item through both checks."""
    wanted = candidate.concept_node_id
    named = await check_alignment(candidate, concept_names)
    alignment = _alignment_of(named, wanted)
    if named == NO_CONCEPT and candidate.type_key in METHOD_TYPES:
        alignment = quiz_gates.ALIGNMENT_UNVERIFIED

    solved = await solve_blind(candidate)
    key = _key_of(solved, candidate)

    # `grounded` changes what an unsolved item means (A124): when the solve
    # READ the passages, "cannot settle one answer" is about the question
    # and the item is dropped; when it did not, it says nothing and the
    # item is practice. The quiz's solve reads the question alone (a solve
    # handed the passages recovers the answer from them, not from what the
    # student reads), so an item written from material is NOT thereby
    # grounded for this rule. It was treated as if it were, and every
    # material item the solver passed on was dropped.
    source = (candidate.payload or {}).get("source") or {}
    grounded = solve_reads_passages and bool(source.get("chunk_ids"))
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
    same = _same_answer(str(solved), expected, candidate)
    if same is None:
        # The solve answered in a form that names no option and no number.
        # That is not a second answer, so it disputes nothing.
        return quiz_gates.KEY_UNVERIFIED
    return quiz_gates.KEY_AGREED if same else quiz_gates.KEY_DISPUTED


def _same_answer(solved: str, expected: str, candidate) -> bool | None:
    """Whether the solve's answer is the stored one, or None when the
    solve's answer cannot be read as one.

    Compared as what it is. A letter is read out of "B", "(b)" and
    "B) the size of the step" alike; a number within the key's own
    tolerance. Exact string equality held "B." to be a different answer
    from "B", and a disputed key drops the item.
    """
    if candidate.type_key in NUMERIC_TYPES:
        from services.quiz_v2 import parse

        got, want = parse.numeric_value(solved), parse.numeric_value(expected)
        if got is None or want is None:
            return None
        key = candidate.key or {}
        return parse.numbers_match(got, want, key.get("tol_abs"),
                                   key.get("tol_rel") or DEFAULT_SOLVE_TOL_REL)
    from learning import item_keys

    picked = item_keys.option_letter(solved)
    return None if picked is None else picked == expected


#: The types whose key is one number the solve can be asked for.
NUMERIC_TYPES = frozenset({"calc"})

#: How close a solved number must be when the key states no tolerance. The
#: solve rounds as it likes; the key's own tolerance wins when there is one.
DEFAULT_SOLVE_TOL_REL = 0.01

#: `tf` is asked as a choice between these two, so its answer is a letter
#: like every other choice and not a sentence that begins with "False".
TF_OPTIONS = ("True", "False")


def solve_options(candidate) -> list[str]:
    """The options the blind solve picks between, in letter order."""
    if isinstance((candidate.key or {}).get("value"), bool):
        return list(TF_OPTIONS)
    options = (candidate.payload or {}).get("options")
    return [str(o) for o in options] if isinstance(options, list) else []


def _expected_answer(candidate) -> str | None:
    """The stored answer in the shape a blind solve returns it, or None.

    A single-answer choice is its correct option's LETTER, whether the key
    holds the index in a list (`mc`) or bare (`predict`, a one-question
    `data`). A `tf` is the letter of True or False. A `calc` is its number.
    Anything else returns None rather than being guessed at, and such an
    item is not sent to the solve at all (`can_solve`).
    """
    key = candidate.key or {}
    if candidate.type_key in NUMERIC_TYPES:
        value = key.get("value")
        return None if isinstance(value, bool) or value is None else str(value)
    if isinstance(key.get("value"), bool):
        return "A" if key["value"] else "B"
    options = (candidate.payload or {}).get("options")
    correct = key.get("correct")
    if isinstance(correct, list):
        correct = correct[0] if len(correct) == 1 else None
    if (isinstance(options, list) and options and isinstance(correct, int)
            and not isinstance(correct, bool) and 0 <= correct < len(options)
            # `why` pairs its answer with a reason: one letter is half of it.
            and "reason" not in key):
        return chr(ord("A") + correct)
    return None


def can_solve(candidate) -> bool:
    """Whether a blind solve's answer could be compared with this key.

    The solve is not asked about an item whose key it cannot express. It
    used to be asked about all of them, with only the prompt to go on;
    it said "unsolved", and unsolved was read as grounds to drop.
    """
    return (not getattr(candidate, "key_verified", False)
            and _expected_answer(candidate) is not None)


def counts(candidates: list) -> dict[str, int]:
    """How many landed in each verdict — for `generation_json` and §13."""
    tally = {VERIFIED: 0, PRACTICE: 0, DROPPED: 0}
    for candidate in candidates:
        status = getattr(candidate, "gate_status", PRACTICE)
        tally[status] = tally.get(status, 0) + 1
    return tally


__all__ = [
    "METHOD_TYPES",
    "NO_CONCEPT",
    "can_solve",
    "reads",
    "solve_options",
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
