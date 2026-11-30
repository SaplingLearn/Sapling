// The Tutor's lesson artifacts and mistake log (backend routes/tutor_artifacts.py,
// `/api/learn/artifacts`; learning-loop spec §13 A154). 404 unless the loop and
// `tutor_chat` are on for the student.
import { fetchJSON } from "@/lib/api";
import type { WithCrisisSupport } from "@/lib/crisisSupport";
import { deleteSaved } from "../../tutor/saved";
import type { Artifact } from "./model";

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
export type MistakeRow = { id: string; concept: string; when: string | null; question: string; yours: string; right: string; why: string | null };

const base = "/api/learn/artifacts";
const json = { "Content-Type": "application/json" };

export const listArtifacts = (userId: string, courseId: string) =>
  fetchJSON<{ artifacts: TutorArtifactRow[] }>(`${base}/${encodeURIComponent(userId)}?${new URLSearchParams({ course_id: courseId })}`);

export const listMistakes = (userId: string, courseId: string) =>
  fetchJSON<{ mistakes: MistakeRow[] }>(`${base}/${encodeURIComponent(userId)}/mistakes?${new URLSearchParams({ course_id: courseId })}`);

export const makeArtifact = (userId: string, courseId: string, kind: LessonKind, topic: string, sessionId?: string | null) =>
  // docs/safety/crisis-support.md: a crisis answer carries `crisis_support` and no artifact.
  fetchJSON<{ artifact: TutorArtifactRow | null } & WithCrisisSupport>(base, {
    method: "POST", headers: json,
    body: JSON.stringify({ user_id: userId, course_id: courseId, kind, topic, session_id: sessionId ?? undefined }),
  });

export const deleteArtifact = (userId: string, id: string) =>
  fetchJSON<{ deleted: boolean }>(`${base}/${encodeURIComponent(id)}?${new URLSearchParams({ user_id: userId })}`, { method: "DELETE" });

/** Delete what the pane may delete: a saved reply, or a made lesson artifact. */
export async function removeArtifact(userId: string, a: Artifact): Promise<void> {
  if (a.kind === "saved") await deleteSaved(userId, a.savedId);
  else if ("storedId" in a && a.storedId) await deleteArtifact(userId, a.storedId);
}
