/**
 * Study hub client (routes/study.py): estimated daily study minutes, the
 * student's daily goal, and (W8.3) learner-next buckets for Focus / Quick
 * Reviews. Kept out of lib/api.ts so the hub owns its wire types.
 */
import { fetchJSON } from "@/lib/api";
import type { PlannedConcept } from "@/lib/quiz/types";

export interface StudyDay {
  /** Local calendar day, YYYY-MM-DD. */
  date: string;
  /** Estimated minutes (quiz + flashcards + tutor). */
  minutes: number;
  quiz: number;
  flashcards: number;
  tutor: number;
  /** Raw counts behind the estimate. */
  quizzes: number;
  cards: number;
  sessions: number;
}

export interface StudyDaily {
  goal_minutes: number;
  /** The student's local today, YYYY-MM-DD (last entry of `days`). */
  today: string;
  /** Seven days, oldest first, ending today. */
  days: StudyDay[];
}

/** W8.3 / W8.6: uncapped learner-next buckets (`GET /api/study/{id}/next`).
 *  Same concept wire shape as `GET /api/quiz/plan`. */
export interface StudyNext {
  due: PlannedConcept[];
  misconceptions: PlannedConcept[];
  ready: PlannedConcept[];
}

export const getStudyDaily = (userId: string, tzOffsetMin = new Date().getTimezoneOffset()) =>
  fetchJSON<StudyDaily>(
    `/api/study/${encodeURIComponent(userId)}/daily?tz_offset_min=${tzOffsetMin}`,
  );

export const setStudyDailyGoal = (userId: string, minutes: number) =>
  fetchJSON<{ goal_minutes: number }>(`/api/study/${encodeURIComponent(userId)}/daily-goal`, {
    method: "PATCH",
    body: JSON.stringify({ minutes }),
  });

/** Learner-next for Hub Focus / Quick Reviews. */
export const getStudyNext = (userId: string, courseId?: string): Promise<StudyNext> => {
  const params = new URLSearchParams();
  if (courseId) params.set("course_id", courseId);
  const q = params.toString();
  return fetchJSON<StudyNext>(
    `/api/study/${encodeURIComponent(userId)}/next${q ? `?${q}` : ""}`,
  );
};

/** Spec §13 A159: one covered concept of an exam's readiness. A skill is the
 *  decayed belief, 0–1; null = Not started (counts as 0 in the means). */
export interface ReadinessConcept {
  node_id: string;
  skill: number | null;
  /** The same skill read at the exam's date (it fades between checks). */
  skill_on_exam_day: number | null;
}

/** `GET /api/study/{id}/readiness`: an exam's readiness today and on its day.
 *  The means are null when the item covers no concepts. */
export interface StudyReadiness {
  assessment_id: string;
  title: string;
  date: string | null;
  /** When the exam-day skill is read (its date at mid-day UTC, else now). */
  exam_at: string;
  concepts: ReadinessConcept[];
  readiness: number | null;
  readiness_on_exam_day: number | null;
}

/** Readiness for one exam or assignment of a course, today and on its day. */
export const getStudyReadiness = (userId: string, courseId: string, assessmentId: string) =>
  fetchJSON<StudyReadiness>(
    `/api/study/${encodeURIComponent(userId)}/readiness?${new URLSearchParams({
      course_id: courseId,
      assessment_id: assessmentId,
    }).toString()}`,
  );
