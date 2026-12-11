// The Tutor's lesson artifacts and mistake log (backend routes/tutor_artifacts.py,
// `/api/learn/artifacts`; learning-loop spec §13 A154).
import { fetchJSON, type ChatArtifactRow } from "@/lib/api";

export type LessonKind = "example" | "trace" | "diagram" | "sheet";

/** A stored artifact: a lesson (`content` is the kind's body,
 *  models/tutor_artifact.py) or a reference a chat made (`flashcards`
 *  `{topic, count, card_ids}`, `practice` `{concept_ids, concept_name, attempt_id}`;
 *  docs/design/tutor-artifacts-in-chat.md). The chat turn's `row` is the same shape. */
export type TutorArtifactRow = ChatArtifactRow;

/** One wrong multiple-choice answer from a finished quiz. */
export type MistakeRow = { id: string; concept: string; when: string | null; question: string; yours: string; right: string; why: string | null;
  /** Where the miss was made (the log's "· from Quiz"); quizzes are its only source today. */
  source?: "quiz" | "tutor" | "session" | null };

const base = "/api/learn/artifacts";

export const listArtifacts = (userId: string, courseId: string) =>
  fetchJSON<{ artifacts: TutorArtifactRow[] }>(`${base}/${encodeURIComponent(userId)}?${new URLSearchParams({ course_id: courseId })}`);

export const listMistakes = (userId: string, courseId: string) =>
  fetchJSON<{ mistakes: MistakeRow[] }>(`${base}/${encodeURIComponent(userId)}/mistakes?${new URLSearchParams({ course_id: courseId })}`);

/** A chat's practice set keeps the quiz it started in the chat (`attempt_id`),
 *  so the chat shows that quiz again after a reload. */
export const linkPracticeAttempt = (userId: string, artifactId: string, attemptId: string) =>
  fetchJSON<{ artifact: TutorArtifactRow }>(`${base}/${encodeURIComponent(artifactId)}/attempt`, {
    method: "PUT", body: JSON.stringify({ user_id: userId, attempt_id: attemptId }),
  });

/** Delete one of the student's stored artifacts (a lesson, or the Tutor's
 *  reference to a deck, practice set or study guide: the deck and the guide
 *  themselves stay in Study). Frees its place on the course's shelf. */
export const deleteArtifact = (userId: string, artifactId: string) =>
  fetchJSON<{ deleted: boolean }>(`${base}/${encodeURIComponent(artifactId)}?${new URLSearchParams({ user_id: userId })}`, {
    method: "DELETE",
  });
