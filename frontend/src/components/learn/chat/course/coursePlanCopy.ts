// The course page's words for its plan card and its chats (board 1,
// docs/design/tutor-plans/hf-1-course.dc.html), kept pure so they test
// without rendering. Nothing here is "due": a day is a fact, never a countdown.
import { daysAgo } from "@/lib/quiz/relativeTime";
import { plural } from "@/lib/plural";
import { TUTOR_NAME } from "@/lib/tutorName";
import { fmtPlanDay } from "@/lib/plans/usePlans";
import type { Plan, PlanSession, PlanTarget } from "@/lib/plans/types";

export const COURSE_PAGE_COPY = {
  plan: "Plan",
  noPlanTitle: "No plan yet.",
  noPlanBody: `Pick an exam and ${TUTOR_NAME} splits it into a few sessions.`,
  newPlan: "New plan",
  conceptsReady: "concepts ready",
  startFailed: (index: number) => `Couldn’t start session ${index}. Try again.`,
  allDone: "Every session is done.",
  finished: (n: number, code: string) => `${n} finished in ${code}:`,
  chats: "Previous chats",
  startChat: "Start a chat",
  ask: (code: string) => `Ask ${TUTOR_NAME} about ${code}…`,
  noChats: (code: string) => `No chats in ${code} yet. Ask above to start one.`,
  artifacts: "Artifacts",
  allArtifacts: (n: number) => `All ${n}`,
  noArtifacts: "Flashcards, notes, study guides and practice for this course show up here.",
  concepts: "Recent concepts",
  allInStudy: (n: number) => `All ${plural(n, "concept")}`,
  allOnMap: (n: number) => `All ${plural(n, "concept")}`,
  files: "Course files",
  allFiles: "All",
  allFilesLabel: "All course files, in the Library",
  noFiles: "Files you upload for this course show up here.",
};

/** The plan card's side label: what the sessions lead to. */
export function towardLabel(target: Pick<PlanTarget, "kind">): string {
  if (target.kind === "exam") return "Toward the exam";
  return target.kind === "assignment" ? "Toward the assignment" : "Toward the goal";
}

/** The today panel's chip: "Today · session 3 of 4", "Mon Dec 8 · session 3 of 4", "Session 3 of 4". */
export function sessionChip(session: Pick<PlanSession, "index" | "date">, total: number, today: Date = new Date()): string {
  if (!session.date) return `Session ${session.index} of ${total}`;
  return `${fmtPlanDay(session.date, today)} · session ${session.index} of ${total}`;
}

/** A concept's name inside a sentence: a sentence-case name ("The call
 *  stack") reads "the call stack"; a title-case one ("Control Flow") or one
 *  whose first word is not plain lowercase after its capital ("Big-O
 *  notation", "SQL joins") keeps its case. */
function inSentence(name: string): string {
  const [first = "", ...rest] = name.split(/\s+/);
  const sentenceCase = /^[A-Z][a-z]*$/.test(first) && rest.every((w) => !/^[A-Z]/.test(w));
  return sentenceCase ? name.charAt(0).toLowerCase() + name.slice(1) : name;
}

/** A session's concepts as one line (the plan sidebar's session rows):
 *  "Recursion, the call stack, and linked lists"; a practice exam is
 *  "Practice exam". */
export function sessionHeadline(session: Pick<PlanSession, "kind" | "concept_ids">, nameOf: (id: string) => string): string {
  if (session.kind === "practice_exam") return "Practice exam";
  // a concept the graph has no name for ("") is left out, never a stand-in
  const names = session.concept_ids.map(nameOf).filter(Boolean);
  if (names.length === 0) return "";
  // names written in Title Case ("Control Flow") keep every capital, so a
  // one-word sibling ("Algorithms") is not the only one lowered
  const titleCase = names.some((n) => n.split(/\s+/).slice(1).some((w) => /^[A-Z]/.test(w)));
  const rest = names.slice(1).map((n) => (titleCase ? n : inSentence(n)));
  if (rest.length === 0) return names[0];
  if (rest.length === 1) return `${names[0]} and ${rest[0]}`;
  return `${[names[0], ...rest.slice(0, -1)].join(", ")}, and ${rest[rest.length - 1]}`;
}

/** A moment's day in the student's own time zone, "Nov 20" ("" when
 *  unreadable). A timestamp, so never `fmtPlanDate`, which reads the date
 *  part of the string (the UTC day: an evening in Boston is the next day). */
function localDay(iso: string): string {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "" : new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** The course's ended plans (finished or stopped), newest first, as the
 *  finished line names them: "Quiz 2 · Nov 20" (the day it ended, locally). */
export function endedPlans(plans: readonly Plan[] | null, courseId: string): { id: string; label: string }[] {
  return (plans ?? [])
    .filter((p) => p.course_id === courseId && p.status !== "active")
    .sort((a, b) => Date.parse(b.ended_at ?? b.created_at) - Date.parse(a.ended_at ?? a.created_at))
    .map((p) => {
      const day = localDay(p.ended_at ?? p.created_at);
      return { id: p.id, label: day ? `${p.target.title} · ${day}` : p.target.title };
    });
}

/** A chat's day on the course page: "Today", "Yesterday", "2 days ago",
 *  "Last week", else "Nov 20". */
export function chatWhen(iso: string, now: Date = new Date()): string {
  const days = daysAgo(iso, now);
  if (days === null) return "";
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 14) return "Last week";
  return localDay(iso);
}
