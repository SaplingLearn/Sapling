/**
 * The Study sidebar's rows, derived from what the hub already has: the
 * course's dated work (hubModel's `assessmentsForCourse`), its concepts and
 * the outline's exam links. Pure, so the grouping is testable on its own.
 *
 * Grouping, from the three types `classifyAssessment` knows:
 *   Exams ................. every Exam, past ones included (as the exam tabs did).
 *   Quizzes and homework .. every Quiz (past included: it scopes the page, as
 *                           its tab did) and the Homework still ahead (as the
 *                           deadlines bell listed it), in date order.
 * A row can be selected only when `examTabs` can scope the page to it, which
 * today means an exam or a quiz. Homework is listed with its date and does
 * not select.
 */
import type { AssessmentConcepts } from "@/lib/topicChecklistApi";
import { countdown, daysTo, examScope, fmtDow, readiness, type Assessment, type Concept } from "./studyModel";

/** A dated row is "soon", and says how soon, this many days out or fewer
 *  (the deadline bell's "this week"). */
const SOON_DAYS = 7;

export interface SidebarRow {
  id: string;
  title: string;
  /** "Wed, Nov 18", with "· in 2 days" once it is within the week. */
  sub: string;
  /** Mean mastery of the concepts the outline links to it; null when it
   *  links none (or is not read yet), so no figure is shown rather than the
   *  whole course's under this row's name. */
  pct: number | null;
  /** False for homework: the page cannot be scoped to it. */
  selectable: boolean;
}

export interface SidebarGroups {
  /** "All concepts": the course's concept count, and its mastery (null with no concepts). */
  all: { count: number; pct: number | null };
  exams: SidebarRow[];
  other: SidebarRow[];
}

/** "Wed, Nov 18", and how soon when it is still ahead and within the week. */
export function rowDate(iso: string, today: Date): string {
  const date = fmtDow(iso, today);
  const n = daysTo(iso, today);
  return n >= 0 && n <= SOON_DAYS ? `${date} · ${countdown(n)}` : date;
}

export function sidebarGroups(input: {
  /** The course's dated work, soonest first. */
  list: Assessment[];
  topics: Concept[];
  links: AssessmentConcepts;
  /** False until the outline (and so `links`) is the selected course's. */
  linksReady: boolean;
  today: Date;
}): SidebarGroups {
  const { list, topics, links, linksReady, today } = input;
  const row = (item: Assessment): SidebarRow => {
    const scope = linksReady ? examScope(topics, links, item) : null;
    return {
      id: item.id,
      title: item.title,
      sub: rowDate(item.iso, today),
      pct: scope ? readiness(topics.filter(t => scope.ids.has(t.id))).pct : null,
      selectable: item.type !== "Homework",
    };
  };
  const ahead = (item: Assessment) => daysTo(item.iso, today) >= 0;
  return {
    all: { count: topics.length, pct: topics.length ? readiness(topics).pct : null },
    exams: list.filter(e => e.type === "Exam").map(row),
    other: list.filter(e => e.type === "Quiz" || (e.type === "Homework" && ahead(e))).map(row),
  };
}
