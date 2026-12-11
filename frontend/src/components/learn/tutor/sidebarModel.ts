// The Tutor sidebar's words (board 11, docs/design/tutor-plans-hierarchy.md
// rule 4), kept pure so they test without rendering: which plans and chats it
// lists, the line under each ("session 3 of 4", "today") and the course dot
// that stands in for the course's code (owner, 2026-12-05).
import type { EnrolledCourse } from "@/lib/api";
import type { Plan, PlanSession } from "@/lib/plans/types";
import { nextSession } from "@/lib/plans/usePlans";
import { chatWhen } from "../chat/course/coursePlanCopy";
import { courseColor, type SessionKind } from "./sessions";

/** A chat as the sidebar lists it. `when` is its last activity (ISO). An
 *  older plan-less loop session (`kind` "session") is listed with the chats
 *  but wears the session glyph, not the chat bubble. */
export type SidebarChat = { id: string; title: string; courseId: string | null; when: string; kind?: SessionKind | null };

/** How many chats the sidebar lists (the search reaches the rest of what it was given). */
export const CHATS_LIMIT = 12;

/** A course's short name: its code, else its nickname or name. */
export function courseLabelOf(course: Pick<EnrolledCourse, "course_code" | "nickname" | "course_name"> | undefined): string {
  return course ? course.course_code || course.nickname || course.course_name : "";
}

/** The dot of a row whose course is not among the student's (an older row). */
export const NEUTRAL_DOT = "var(--state-neutral)";

/** A plan or chat row's course: its dot's colour (the Courses list's), the
 *  code a screen reader hears, and the name the dot's tooltip shows. */
export type RowCourse = { color: string; code: string; name: string };

/** The course a row names, looked up in the student's courses; unknown, the neutral dot and no words. */
export function rowCourseOf(courses: readonly EnrolledCourse[] | null, courseId: string | null): RowCourse {
  const i = courseId && courses ? courses.findIndex((c) => c.course_id === courseId) : -1;
  if (!courses || i < 0) return { color: NEUTRAL_DOT, code: "", name: "" };
  const c = courses[i];
  return { color: courseColor(c), code: courseLabelOf(c), name: courseTitleOf(c) };
}

/** "CS 112 Data Structures": the code and name, as the Courses list writes
 *  them; a name the code already says ("CAS CS 112" / "CS 112") is not repeated. */
function courseTitleOf(c: EnrolledCourse): string {
  const code = c.course_code ?? "";
  const name = c.nickname || c.course_name || "";
  return code.toLowerCase().includes(name.toLowerCase()) ? code : [code, name].filter(Boolean).join(" ");
}

const matches = (q: string) => (text: string) => !q || text.toLowerCase().includes(q);

/** The plans in progress (every course's), filtered by the search. */
export function sidebarPlans(plans: readonly Plan[], query: string): Plan[] {
  const hit = matches(query.trim().toLowerCase());
  return plans.filter((p) => p.status === "active" && hit(p.target.title));
}

/** The recent chats, filtered by the search, at most CHATS_LIMIT. */
export function sidebarChats<C extends SidebarChat>(chats: readonly C[], query: string): C[] {
  const hit = matches(query.trim().toLowerCase());
  return chats.filter((c) => hit(c.title)).slice(0, CHATS_LIMIT);
}

/** "session 3 of 4": the session to do next; with every one done, "4 of 4 done". */
export function planProgressWords(plan: Pick<Plan, "status" | "sessions">): string {
  const total = plan.sessions.length;
  const next = nextSession(plan);
  return next ? `session ${next.index} of ${total}` : `${total} of ${total} done`;
}

/** A session's small mark in a plan row: done, the next one, or still to come. */
export function planMarkOf(s: Pick<PlanSession, "state">): "done" | "current" | "todo" {
  return s.state === "done" ? "done" : s.state === "next" ? "current" : "todo";
}

/** A chat's day under its title: "today", "yesterday", "2 days ago",
 *  "last week", else "Nov 28" (the course page's words, in a line). */
export function chatSideWhen(iso: string, now: Date = new Date()): string {
  const said = chatWhen(iso, now);
  return /^(Today|Yesterday|Last week)$/.test(said) ? said.charAt(0).toLowerCase() + said.slice(1) : said;
}

/** The line under a row: "CS 112 · today"; either half alone when the other is missing. */
export const metaLine = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ");
