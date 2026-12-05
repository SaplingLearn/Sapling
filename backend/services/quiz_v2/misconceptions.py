"""What a v2 answer tells the learning system about a wrong idea (§5.5).

A157/A146's rule, unchanged, read off a v2 grade instead of a check item:

- a **"Sure" wrong** answer on a **verified** item whose chosen distractor
  or failed rubric criterion carries a key RECORDS that key;
- a **correct, unassisted, first** answer on a **verified** item CLOSES the
  keys that item could close.

Three conditions do all the work, and each is there because of a specific
way the feed would otherwise lie:

**Verified only.** An item the gates called `practice` was never checked
against a second model, so a "misconception" recorded from it might be the
item's error rather than the student's. The Tutor would then spend a turn
correcting a student who was right.

**Stated confidence.** A wrong answer the student already doubted is a
guess, not a belief. Recording it fills the learner model with noise that
takes weeks of correct answers to clear.

**First and unassisted.** A correct answer after three hints says the hints
worked; it does not say the wrong idea is gone.

Pure: this module decides, it does not write. The item service calls
``learning/misconceptions.py``'s ``record`` and ``resolve_after_grade``
with what it returns, so there is still exactly one writer.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping

from services.quiz_v2.grading.result import CORRECT, WRONG

# `learning.misconceptions` is imported INSIDE _keys, not here. It pulls in
# `learning.loop_state_store` (A76's journal half), and `items.py` imports
# this module, which puts it on main.py's import graph — a module-level
# import would load the loop's state store into every process at boot for a
# key-shape check. The fence is
# `tests/test_learning_zpd_policy.py::test_importing_the_app_loads_no_pkg06_module`.

#: Spec §5.5: the surface name the resolution event is logged under.
#: `learning/misconceptions.py::RESOLVE_SURFACES` already lists it — v2
#: answers are quiz answers, and giving them a surface of their own would
#: split one student's history in the admin report for no reason.
SURFACE = "quiz"

#: Spec §5.5: a v2 item's id in the misconception store. The question hash
#: rather than the row id, so the same question asked in two sessions is one
#: item — which is what makes "they keep making this mistake" answerable.
ID_PREFIX = "quiz:"

#: A127: only an answer the student stood behind records a misconception.
SURE = "sure"


def item_id(question_hash: str) -> str:
    return f"{ID_PREFIX}{question_hash}"


def _keys(values: Iterable[object]) -> list[str]:
    """The identifier-shaped keys of `values`, deduplicated, in order.

    A key the store would refuse is dropped HERE rather than sent and
    rejected: the store's refusal is silent by design (it returns {}), so a
    caller that passed junk would see nothing recorded and no error.
    """
    from learning.misconceptions import is_key  # lazy: see the imports note

    out: list[str] = []
    for value in values:
        if isinstance(value, str) and is_key(value) and value not in out:
            out.append(value)
    return out


def recorded_key(
    grade,
    *,
    confidence: str | None,
    gate_status: str = "verified",
) -> str | None:
    """The one key this answer records, or None (spec §5.5, A146).

    One, not many: a student who picked one distractor holds the wrong idea
    that distractor encodes. Recording every key the item carries would
    charge them with three misconceptions for one click.
    """
    if gate_status != "verified":
        return None
    if grade.outcome != WRONG:
        return None
    if (confidence or "").strip().lower() != SURE:
        return None
    keys = _keys([grade.misconception])
    return keys[0] if keys else None


def resolvable_keys(item_keys: Iterable[object]) -> list[str]:
    """Every key a correct answer on this item could close.

    All of them, unlike recording: answering correctly means the student can
    tell the right answer from EVERY distractor the item offered, which is
    evidence against each of those wrong ideas.
    """
    return _keys(item_keys)


def closes(
    grade,
    *,
    gate_status: str = "verified",
    assisted: bool = False,
    first_attempt: bool = True,
) -> bool:
    """Whether this answer closes the item's keys (spec §5.5, A127).

    A retry-round answer does not close anything: by then the student has
    seen the item once, and the second answer measures their memory of the
    feedback rather than the idea underneath it.
    """
    return (
        gate_status == "verified"
        and grade.outcome == CORRECT
        and not assisted
        and first_attempt
    )


def plan(
    grade,
    *,
    question_hash: str,
    node_id: str | None,
    item_keys: Iterable[object] = (),
    confidence: str | None = None,
    gate_status: str = "verified",
    assisted: bool = False,
    first_attempt: bool = True,
) -> dict:
    """Everything the item service needs to feed one answer through.

    Returned as data rather than done here so the writes stay in one place
    and this stays testable without a database. An answer on an item with no
    concept records and closes nothing: a misconception is about a concept,
    and a row keyed to nothing could never be surfaced or resolved.
    """
    if not node_id:
        return {"record": None, "resolve": [], "item_id": item_id(question_hash)}
    return {
        "item_id": item_id(question_hash),
        "node_id": node_id,
        "record": recorded_key(grade, confidence=confidence, gate_status=gate_status),
        "resolve": (
            resolvable_keys(item_keys)
            if closes(grade, gate_status=gate_status, assisted=assisted,
                      first_attempt=first_attempt)
            else []
        ),
    }


def keys_of_item(payload: Mapping, key: Mapping) -> list[str]:
    """The misconception keys one written item carries (spec §5.5).

    Read from the KEY, never the payload: a key visible to the student is a
    key they could answer by, and the writer is told to put nothing in the
    payload that gives the answer away.
    """
    found: list[object] = [key.get("misconception")]
    for tags in (key.get("misconceptions"), key.get("distractor_keys")):
        if isinstance(tags, (list, tuple)):
            found.extend(tags)
    for criterion in key.get("criteria") or []:
        if isinstance(criterion, Mapping):
            found.append(criterion.get("misconception"))
    return _keys(found)


__all__ = [
    "ID_PREFIX",
    "SURE",
    "SURFACE",
    "closes",
    "item_id",
    "keys_of_item",
    "plan",
    "recorded_key",
    "resolvable_keys",
]
