"""The reference components (docs/design/tutor-artifacts-in-chat.md): a deck of
flashcards and a practice set the Tutor makes in a conversation.

Each runs its feature's own path and stores only a REFERENCE row in
`tutor_artifacts` (`models/tutor_artifact.py::FlashcardsRef` / `PracticeRef`),
so the thing is listed with the session that asked for it:

- flashcards: `services.flashcards.generate_topic_cards` (the Flashcards page's
  `generation.generate`: its integrity guard,
  its grounding, its agent, its encrypted `flashcards` rows); the reference
  names the deck by its topic, the pane's deck key.
- practice: nothing is generated in the turn. The reference names the course
  concept; the pane's practice run (the quiz path, with its own limits and
  gates) writes the questions when the student opens it.

A failure is a `TutorArtifactError` with the status its feature answers with
(a budget refusal is re-raised as itself).
"""
from __future__ import annotations

from models.tutor_artifact import FlashcardsRef, PracticeRef
from services import integrity_guard
from services.llm_budget import reraise_budget_refusal
from services.tutor_artifacts import store
from services.tutor_artifacts.components import MakeRequest
from services.tutor_artifacts.errors import TutorArtifactError

#: Cards in a deck made in a chat (the Flashcards page offers 3, 5 or 10).
FLASHCARDS_PER_DECK = 6
FAILED_DETAIL = "Couldn't make that just now. Try again."


def _flashcard_failure(exc: Exception) -> TutorArtifactError:
    """A flashcards error as the status its route answers with (the classes
    are routes/flashcards.py's `_ERROR_STATUS` keys)."""
    from services.flashcards import NotFound

    if type(exc).__name__ == "IntegrityRefused":  # services/flashcards/integrity.py (not exported)
        return TutorArtifactError(409, getattr(exc, "detail", integrity_guard.REFUSED_DETAIL))
    if isinstance(exc, NotFound):
        return TutorArtifactError(404, exc.detail)
    return TutorArtifactError(502, FAILED_DETAIL)


def make_flashcards(req: MakeRequest) -> dict:
    from services.flashcards import FlashcardError, generate_topic_cards

    topic = (req.concept[1] if req.concept else req.topic).strip()[:300]
    if not topic:
        raise TutorArtifactError(422, "Say what the flashcards are about")
    store.assert_room(req.user_id, req.course_id)
    try:
        # every card on the topic asked for: no weak-concept mixing
        made = generate_topic_cards(req.user_id, topic=topic, count=FLASHCARDS_PER_DECK,
                                    session_id=req.session_id, course_id=req.course_id, on_topic_only=True)
    except FlashcardError as exc:
        raise _flashcard_failure(exc) from exc
    except Exception as exc:
        reraise_budget_refusal(exc)
        raise TutorArtifactError(502, FAILED_DETAIL) from exc
    cards = made.get("flashcards") or []
    if not cards:
        raise TutorArtifactError(502, FAILED_DETAIL)
    ref = FlashcardsRef(topic=topic, count=len(cards))
    return store.create(req.user_id, course_id=req.course_id, session_id=req.session_id, kind="flashcards",
                        title=f"{topic} flashcards", topic=topic, content=ref.model_dump())


def make_practice(req: MakeRequest) -> dict:
    if req.concept is None:
        raise TutorArtifactError(404, "No such concept in this course")
    node_id, name = req.concept
    store.assert_room(req.user_id, req.course_id)
    ref = PracticeRef(concept_ids=[node_id], concept_name=name[:200])
    return store.create(req.user_id, course_id=req.course_id, session_id=req.session_id, kind="practice",
                        title=f"Practice: {name}"[:80], topic=name, content=ref.model_dump())
