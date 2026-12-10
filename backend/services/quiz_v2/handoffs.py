"""Where a quiz sends the student next (spec §19.3.6, §19.1 "Handoffs").

The summary's exits. The COPY and the hrefs are the frontend's — one shared
builder, `frontend/src/lib/learningHandoffs.ts`, so every surface says
"Continue in Tutor" the same way. What is decided here is which exits are
worth offering and in what order, because that depends on what the quiz
just learned about this student and the frontend does not know it.

The rule is that a handoff is **earned**. Four buttons on every summary is
a menu; one button that matches what just happened is advice. So:

- a concept that went DOWN gets "Continue learning: {name}" — the Tutor
  opens on a worked example of an isomorph of the missed item (A122
  worked-example-first) and confronts the misconception the quiz recorded;
- a concept that went UP and is now due later gets nothing — they are
  fine, and inventing a next step would be noise;
- a session where nothing moved gets the REASON, not a button: "this
  didn't count, and here's why" is the only honest exit from a quiz that
  measured nothing (§8.2, `services/quiz/unmoved.py`).

**Nothing here is a second ranking.** Which concept is most worth
returning to is `learning/quiz_plan.py::rank_concepts`, the same function
Setup uses. This picks the ONE the summary leads with, from what the
session itself saw.

Pure: results in, exits out.
"""

from __future__ import annotations

from dataclasses import dataclass

#: The four exits the shared frontend builder knows (`HandoffCta.key`). A
#: fifth would need a copy decision and a testid, so it is not a thing this
#: module can invent.
TUTOR = "tutor"
STUDY = "study"
QUIZ = "quiz"
TREE = "tree"
EXITS = (TUTOR, STUDY, QUIZ, TREE)

#: Spec §19.3.6: at most this many exits on a summary. One is advice, two
#: is a choice, four is a menu nobody reads.
MAX_EXITS = 2

#: A concept has to have moved by more than this to be worth a sentence.
#: Below it the bar on the screen barely changed, and telling a student to
#: go and study something because their belief moved by 0.004 is noise.
MIN_MEANINGFUL_DELTA = 0.02


@dataclass(frozen=True)
class ConceptResult:
    """What the session learned about one concept."""

    node_id: str
    name: str
    before: float
    after: float
    #: A misconception the quiz recorded on this concept, if any.
    misconception: str | None = None
    #: The item they missed, so the Tutor can open on an isomorph of it.
    missed_item_id: str | None = None
    #: Whether the concept is now past its retention target.
    due: bool = False

    @property
    def delta(self) -> float:
        return self.after - self.before

    @property
    def went_down(self) -> bool:
        return self.delta < -MIN_MEANINGFUL_DELTA

    @property
    def went_up(self) -> bool:
        return self.delta > MIN_MEANINGFUL_DELTA


@dataclass(frozen=True)
class Handoff:
    """One exit, as the frontend's builder needs it.

    Carries ids and a concept NAME — no copy. The label is the shared
    builder's, so "Continue in Tutor" is spelled one way across the app.
    """

    key: str
    concept_id: str | None = None
    concept_name: str | None = None
    course_id: str | None = None
    #: A122: the Tutor opens on a worked example of an isomorph of THIS
    #: item, rather than asking the student the question they just missed.
    isomorph_of: str | None = None
    #: The misconception the Tutor should confront first.
    confront: str | None = None


def worst(results: list[ConceptResult]) -> ConceptResult | None:
    """The concept most worth returning to: the one that fell furthest.

    Ties break on the name so two identical sessions lead with the same
    concept — a summary that reshuffles on reload reads as unreliable.
    """
    fell = [r for r in results if r.went_down]
    if not fell:
        return None
    return min(fell, key=lambda r: (r.delta, r.name))


def for_summary(
    results: list[ConceptResult],
    *,
    course_id: str | None = None,
    moved: bool = True,
) -> list[Handoff]:
    """The exits this summary offers, best first (spec §19.3.6).

    `moved` is False when nothing the student answered became evidence. The
    summary then explains why (§8.2) and offers no next step: sending them
    to the Tutor to fix a concept the quiz did not actually measure would
    be acting on a number we do not have.
    """
    if not moved or not results:
        return []

    exits: list[Handoff] = []
    fell = worst(results)
    if fell is not None:
        exits.append(Handoff(
            key=TUTOR,
            concept_id=fell.node_id,
            concept_name=fell.name,
            course_id=course_id,
            isomorph_of=fell.missed_item_id,
            confront=fell.misconception,
        ))

    # Something is due: the review queue is where it gets served, and it is
    # the loop's own queue rather than a list this quiz invents (§9.3).
    if any(r.due for r in results):
        exits.append(Handoff(key=STUDY, course_id=course_id))

    if not exits:
        # Everything went up and nothing is due. The map is the honest exit:
        # there is no repair to offer, and "quiz it again" would be asking
        # them to re-prove something they just proved.
        exits.append(Handoff(key=TREE, course_id=course_id))

    return exits[:MAX_EXITS]


def tutor_opening(result: ConceptResult) -> dict:
    """What the Tutor is told to start on (A122 worked-example-first).

    A worked example of an ISOMORPH, not the item they missed: they have
    seen that one's answer, so re-posing it measures their memory of the
    reveal. Confronting the misconception comes with it, because the two
    together are the repair — the example shows the right shape and the
    confrontation names the wrong one.
    """
    return {
        "concept_id": result.node_id,
        "concept_name": result.name,
        "worked_example_first": True,
        "isomorph_of": result.missed_item_id,
        "confront": result.misconception,
    }


def quiz_this_concept(result: ConceptResult, *, course_id: str | None = None) -> Handoff:
    """The other direction (§19.3.6): the Tutor's close offers a quiz back,
    with the concept and the mistake pre-selected.

    Pre-selected rather than a blank Setup: a student who has just been
    taught a repair should not have to remember what to tick.
    """
    return Handoff(
        key=QUIZ,
        concept_id=result.node_id,
        concept_name=result.name,
        course_id=course_id,
        confront=result.misconception,
    )


def counts(exits: list[Handoff]) -> dict[str, int]:
    """What §13 records about the exits offered. Enums and numbers only."""
    tally: dict[str, int] = {}
    for exit_ in exits:
        tally[exit_.key] = tally.get(exit_.key, 0) + 1
    return tally


__all__ = [
    "EXITS",
    "MAX_EXITS",
    "MIN_MEANINGFUL_DELTA",
    "QUIZ",
    "STUDY",
    "TREE",
    "TUTOR",
    "ConceptResult",
    "Handoff",
    "counts",
    "for_summary",
    "quiz_this_concept",
    "tutor_opening",
    "worst",
]
