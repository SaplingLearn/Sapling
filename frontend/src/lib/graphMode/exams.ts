/**
 * The By exam day lens: for an upcoming exam, which of that course's
 * concepts slip the most before it if nothing is studied.
 *
 * Exams come from the calendar (`/api/calendar/upcoming`), read with the
 * backend's strict rule (`services/exam_proximity.py::is_exam_strict`: the
 * stored type is `exam`, or the title says exam / midterm / final), and
 * matched to a course by `course_id`, else by name.
 * An exam covers its whole course: the calendar does not say which concepts
 * a midterm covers (Phase 2, docs/design/graph-mode.md, "Exams").
 */
import type { Assignment, EnrolledCourse } from "@/lib/api";
import { project } from "./forecast";
import type { Concept, GraphModel } from "./model";
import type { Coverage, ServerExam } from "./types";

const DAY_MS = 86_400_000;

export type Exam = {
  id: string;
  title: string;
  courseId: string;
  /** Local due date. */
  due: Date;
  /** Whole days from today; 0 = today. */
  days: number;
  /** The concepts this exam covers, when the server said so. Absent on the
   *  client-derived preview, which cannot know a course's checklist. */
  conceptIds?: string[];
  /** Whether `conceptIds` came from the course's topic checklist or is the
   *  whole course. `"course"` is the honest fallback, and the UI says so. */
  coverage?: Coverage;
};

/** The server's exams in the shape this module already speaks.
 *
 * `examsFrom` below stays for the preview, which has no calendar and no
 * checklist; once the TS port is deleted this adapter is the only path. */
export function serverExams(rows: ServerExam[]): Exam[] {
  return rows.map((e) => ({
    id: e.id,
    title: e.title,
    courseId: e.course_id,
    due: parseDue(e.due) ?? new Date(NaN),
    days: e.days,
    conceptIds: e.concept_ids,
    coverage: e.coverage,
  }));
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** A YYYY-MM-DD due date is a local calendar day, not UTC midnight. */
function parseDue(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Mirrors `is_exam_strict`: change the two together. */
const STRICT_EXAM = /\b(exam|midterm|final(?!\s+draft)|finals)\b/i;
export function isExam(a: Pick<Assignment, "assignment_type" | "title">): boolean {
  return (a.assignment_type ?? "").toLowerCase() === "exam" || STRICT_EXAM.test(a.title ?? "");
}

export function examsFrom(assignments: Assignment[], courses: EnrolledCourse[], now = new Date()): Exam[] {
  const today = startOfDay(now);
  const out: Exam[] = [];
  for (const a of assignments) {
    if (!a.due_date || !isExam(a)) continue;
    const due = parseDue(a.due_date);
    const course = courses.find((c) => (a.course_id ? c.course_id === a.course_id : c.course_name === a.course_name));
    if (!due || !course) continue;
    const days = Math.round((startOfDay(due) - today) / DAY_MS);
    if (days < 0) continue;
    out.push({ id: a.id, title: a.title, courseId: course.course_id, due, days });
  }
  return out.sort((a, b) => a.days - b.days || a.title.localeCompare(b.title));
}

export type ExamRow = { concept: Concept; now: number; then: number };

/** The concepts on `exam` that lose the most before it, biggest loss first. */
export function examSlips(m: GraphModel, exam: Exam, limit = 3): ExamRow[] {
  const rows: ExamRow[] = [];
  for (const c of m.concepts.values()) {
    if (c.courseId !== exam.courseId || c.p < 0.2) continue;
    const then = project(c, exam.days);
    if (c.p - then >= 0.02) rows.push({ concept: c, now: c.p, then });
  }
  return rows.sort((a, b) => b.now - b.then - (a.now - a.then)).slice(0, limit);
}

export function examDateLabel(d: Date): string {
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
