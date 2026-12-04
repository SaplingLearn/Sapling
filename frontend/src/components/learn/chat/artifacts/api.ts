// The Tutor's lesson artifacts and mistake log (backend routes/tutor_artifacts.py,
// `/api/learn/artifacts`; learning-loop spec §13 A154).
import { fetchJSON } from "@/lib/api";
import type { WithCrisisSupport } from "@/lib/crisisSupport";

export type LessonKind = "example" | "trace" | "diagram" | "sheet";
export const LESSON_KINDS: readonly LessonKind[] = ["example", "trace", "diagram", "sheet"];

/** A stored lesson artifact; `content` is the kind's body (models/tutor_artifact.py). */
export type TutorArtifactRow = {
  id: string;
  course_id: string;
  session_id: string | null;
  kind: LessonKind;
  title: string;
  topic: string;
  content: Record<string, unknown>;
  created_at: string;
};

/** One wrong multiple-choice answer from a finished quiz. */
export type MistakeRow = { id: string; concept: string; when: string | null; question: string; yours: string; right: string; why: string | null;
  /** Where the miss was made (the log's "· from Quiz"); quizzes are its only source today. */
  source?: "quiz" | "tutor" | "session" | null };

const base = "/api/learn/artifacts";
const json = { "Content-Type": "application/json" };

export const listArtifacts = (userId: string, courseId: string) =>
  fetchJSON<{ artifacts: TutorArtifactRow[] }>(`${base}/${encodeURIComponent(userId)}?${new URLSearchParams({ course_id: courseId })}`);

export const listMistakes = (userId: string, courseId: string) =>
  fetchJSON<{ mistakes: MistakeRow[] }>(`${base}/${encodeURIComponent(userId)}/mistakes?${new URLSearchParams({ course_id: courseId })}`);

export const makeArtifact = (userId: string, courseId: string, kind: LessonKind, topic: string, sessionId?: string | null) =>
  // docs/safety/crisis-support.md: a crisis answer carries `crisis_support` and no artifact.
  // `check_help` (spec §13 A156): made while a check was open, so it counted as help on it at this hint rung.
  fetchJSON<{ artifact: (TutorArtifactRow & { check_help?: { rung: number; checks: number } | null }) | null } & WithCrisisSupport>(base, {
    method: "POST", headers: json,
    body: JSON.stringify({ user_id: userId, course_id: courseId, kind, topic, session_id: sessionId ?? undefined }),
  });
