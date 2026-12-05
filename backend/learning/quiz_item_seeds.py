"""Promoting a quiz v2 item to a check-item seed (spec §19.4 Q7, A165).

A quiz question that has been answered by forty students, discriminates
well and has never been reported is better evidence of a good item than
anything a drafter produces cold. This lets staff say so: the review queue
grows a "propose as check-item seed" action, and what it proposes is a
SEED — the question, its key and its concept, handed to the normal check-item
drafting path to be checked exactly as any draft is.

**The quiz still serves no check item**, which is the invariant this row is
checked against. Nothing here puts a quiz item into `check_items`. It
produces a seed that the existing pipeline (A119's concept check, A124's
blind key solve, A132's lint) must pass before anything is stored, so a
promoted item earns its place the same way a drafted one does.

**Staff propose; the gates decide.** A member of staff clicking the button
is saying "this is worth checking", not "this is correct". If the blind
solve disputes the key, the seed is held exactly as a drafted item would
be — which is the point: the empirical statistics say students answer it
consistently, and that is not the same as the key being right.

Pure: this decides what a seed IS and which items are eligible. The write
is the check-item service's.
"""

from __future__ import annotations

from dataclasses import dataclass

#: A131's bar, reused: below this many first unassisted attempts the item
#: statistics are noise, and promoting on noise is promoting at random.
MIN_ATTEMPTS = 20

#: Corrected item–rest discrimination. An item everyone gets right and an
#: item everyone gets wrong both discriminate at zero, and neither teaches
#: us anything about a student.
MIN_DISCRIMINATION = 0.15

#: The p-value band worth keeping. Outside it the item is either a giveaway
#: or a trick, and a check item is meant to measure, not to sort.
MIN_P_VALUE = 0.25
MAX_P_VALUE = 0.92

#: An item students report is an item with something wrong with it,
#: whatever its numbers say.
MAX_REPORTS = 0

#: Only these types become check-item seeds. The loop's own items are
#: multiple choice and free response; a `label` or a `sort` has no shape the
#: check-item schema can hold, and proposing one would fail at the store
#: rather than at the button.
SEEDABLE_TYPES = frozenset({"mc", "tf", "short", "explain", "why", "calc"})


@dataclass(frozen=True)
class Candidacy:
    """Whether one quiz item may be proposed, and why not."""

    eligible: bool
    reasons: tuple[str, ...] = ()


#: Why an item was refused. Enums, so the admin screen can explain the
#: button being disabled rather than just disabling it.
TOO_FEW_ATTEMPTS = "too_few_attempts"
POOR_DISCRIMINATION = "poor_discrimination"
TOO_EASY = "too_easy"
TOO_HARD = "too_hard"
REPORTED = "reported"
WRONG_TYPE = "type_not_seedable"
NOT_VERIFIED = "not_verified"
NO_CONCEPT = "no_concept"


def candidacy(
    *,
    type_key: str,
    gate_status: str,
    concept_node_id: str | None,
    attempts: int,
    p_value: float | None,
    discrimination: float | None,
    reports: int,
) -> Candidacy:
    """May this item be proposed? (spec §19.4 Q7)

    Every reason is collected rather than returning the first: a member of
    staff looking at a disabled button wants to know everything that is
    wrong with the item, not the alphabetically first thing.
    """
    reasons: list[str] = []
    if type_key not in SEEDABLE_TYPES:
        reasons.append(WRONG_TYPE)
    if gate_status != "verified":
        # An item the gates did not verify was never checked against a
        # second model. Promoting it would launder an unchecked question
        # into the course's check items on the strength of staff attention.
        reasons.append(NOT_VERIFIED)
    if not concept_node_id:
        reasons.append(NO_CONCEPT)
    if attempts < MIN_ATTEMPTS:
        reasons.append(TOO_FEW_ATTEMPTS)
    if reports > MAX_REPORTS:
        reasons.append(REPORTED)
    if discrimination is not None and discrimination < MIN_DISCRIMINATION:
        reasons.append(POOR_DISCRIMINATION)
    if p_value is not None:
        if p_value > MAX_P_VALUE:
            reasons.append(TOO_EASY)
        elif p_value < MIN_P_VALUE:
            reasons.append(TOO_HARD)
    return Candidacy(eligible=not reasons, reasons=tuple(reasons))


@dataclass(frozen=True)
class Seed:
    """What is handed to the check-item drafting path.

    Deliberately NOT a check item: it carries no `is_servable`, no
    `lint_flags`, no `aligned_at`. Those are the gates' to write, and a seed
    that arrived with them set would be a quiz item wearing a check item's
    clothes.
    """

    course_id: str
    concept_key: str
    prompt: str
    #: `mc` for a choice item, `free` for a written one — the two formats the
    #: loop's grader knows.
    answer_format: str
    options: tuple[str, ...] = ()
    correct_option: str | None = None
    canonical_answer: str | None = None
    reference_answer: str | None = None
    #: Where it came from, so a staff reviewer can find the original.
    source_question_hash: str | None = None
    proposed_by: str | None = None


def _letter(index: int) -> str:
    return chr(ord("A") + index)


def seed_from(
    item: dict,
    key: dict,
    *,
    course_id: str,
    concept_key: str,
    proposed_by: str,
) -> Seed:
    """One quiz item as a seed.

    The options keep their stored order and are lettered from it: the blind
    solve answers by letter, and re-ordering them here would make its answer
    refer to a different option than the one the students saw.
    """
    payload = item.get("payload") or {}
    options = tuple(str(o) for o in (payload.get("options") or []))
    correct = key.get("correct")
    correct_option = None
    if options and isinstance(correct, list) and correct:
        first = correct[0]
        if isinstance(first, int) and 0 <= first < len(options):
            correct_option = _letter(first)

    return Seed(
        course_id=course_id,
        concept_key=concept_key,
        prompt=str(payload.get("prompt") or ""),
        answer_format="mc" if options else "free",
        options=options,
        correct_option=correct_option,
        canonical_answer=key.get("canonical_answer") or key.get("final_answer"),
        reference_answer=str(payload.get("explanation") or "") or None,
        source_question_hash=item.get("question_hash"),
        proposed_by=proposed_by,
    )


__all__ = [
    "MAX_P_VALUE",
    "MAX_REPORTS",
    "MIN_ATTEMPTS",
    "MIN_DISCRIMINATION",
    "MIN_P_VALUE",
    "NOT_VERIFIED",
    "NO_CONCEPT",
    "POOR_DISCRIMINATION",
    "REPORTED",
    "SEEDABLE_TYPES",
    "TOO_EASY",
    "TOO_FEW_ATTEMPTS",
    "TOO_HARD",
    "WRONG_TYPE",
    "Candidacy",
    "Seed",
    "candidacy",
    "seed_from",
]
