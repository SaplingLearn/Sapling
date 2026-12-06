// The Tutor's lesson artifacts and mistake log (backend routes/tutor_artifacts.py,
// `/api/learn/artifacts`; learning-loop spec §13 A154).
import { fetchJSON, type ChatArtifactRow } from "@/lib/api";

export type LessonKind = "example" | "trace" | "diagram" | "sheet";

/** A stored artifact: a lesson (`content` is the kind's body,
 *  models/tutor_artifact.py) or a reference a chat made (`flashcards`
 *  `{topic, count}`, `practice` `{concept_ids, concept_name}`;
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
