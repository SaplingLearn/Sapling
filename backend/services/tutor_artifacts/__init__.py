"""The Tutor's lesson artifacts and mistake log (the chat-first Tutor's
artifacts pane, `tutor_chat`; learning-loop spec §13 A154).

- `kinds`: the one registry of every kind the Tutor shows (label, noun, icon,
  places, hiding flag, whether the Tutor makes it); every other list of
  kinds, here and in the frontend (`lib/artifactKinds.ts`), reads it.
- `generation.make_artifact`: a worked example, step-through, diagram or
  cheat sheet, written by the `tutor_artifact` agent from the course's
  passages and stored (`store`, table `tutor_artifacts`).
- `chat`: artifacts made in the conversation (docs/design/tutor-artifacts-in-chat.md):
  `decide_artifact` (does a message ask for one, and which registered
  component, `components.REGISTRY`) and `respond_artifact` (make it with the
  component's maker; `references` holds the flashcards and practice makers,
  `guides` the study guide's, through the Study guide section's own maker).
- `mistakes.mistake_log`: the multiple-choice questions a student got wrong
  in finished quizzes on a course (read-only).

Everything else the pane shows is a view of rows that already exist and is
read by their own routes. `routes/tutor_artifacts.py` is the HTTP surface.
"""
from services.tutor_artifacts.chat import Ask, ChatArtifact
from services.tutor_artifacts.chat import decide as decide_artifact
from services.tutor_artifacts.chat import might_ask as might_ask_artifact
from services.tutor_artifacts.chat import making as artifact_making
from services.tutor_artifacts.chat import respond as respond_artifact
from services.tutor_artifacts.errors import TutorArtifactError
from services.tutor_artifacts.kinds import STORED as STORED_ARTIFACT_KINDS
from services.tutor_artifacts.kinds import hidden as artifact_hidden
from services.tutor_artifacts.kinds import noun as artifact_noun
from services.tutor_artifacts.mistakes import visible_mistake_log
from services.tutor_artifacts.references import link_practice_attempt
from services.tutor_artifacts.store import delete as delete_artifact
from services.tutor_artifacts.store import akinds_by_session, list_artifacts

__all__ = ["TutorArtifactError", "visible_mistake_log", "link_practice_attempt", "delete_artifact", "list_artifacts", "akinds_by_session",
           "Ask", "ChatArtifact", "decide_artifact", "respond_artifact", "artifact_making", "might_ask_artifact",
           "STORED_ARTIFACT_KINDS", "artifact_noun", "artifact_hidden"]
