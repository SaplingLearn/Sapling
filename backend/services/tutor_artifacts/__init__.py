"""The Tutor's lesson artifacts and mistake log (the chat-first Tutor's
artifacts pane, `tutor_chat`; learning-loop spec §13 A154).

- `generation.make_artifact`: a worked example, step-through, diagram or
  cheat sheet, written by the `tutor_artifact` agent from the course's
  passages and stored (`store`, table `tutor_artifacts`).
- `mistakes.mistake_log`: the multiple-choice questions a student got wrong
  in finished quizzes on a course (read-only).

Everything else the pane shows is a view of rows that already exist and is
read by their own routes. `routes/tutor_artifacts.py` is the HTTP surface.
"""
from services.tutor_artifacts.errors import TutorArtifactError
from services.tutor_artifacts.generation import make_artifact, open_guard
from services.tutor_artifacts.mistakes import mistake_log
from services.tutor_artifacts.store import delete as delete_artifact
from services.tutor_artifacts.store import akinds_by_session, list_artifacts

__all__ = ["TutorArtifactError", "make_artifact", "open_guard", "mistake_log", "delete_artifact", "list_artifacts",
           "akinds_by_session"]
