/**
 * The Study sidebar's rows, derived from what the hub already has: the
 * course's dated work (hubModel's `assessmentsForCourse`), its concepts and
 * the outline's exam links. Pure, so the grouping is testable on its own.
 *
 * Grouping (design "Direction A"), from the three types `classifyAssessment` knows:
 *   Exams ......... every Exam and Quiz, past ones included (each scopes the
 *                   page, as its tab did), in date order.
 *   Homework due .. the Homework still ahead (as the deadlines bell listed it),
 *                   in date order: listed with its date, never selected (the
 *                   page cannot be scoped to it).
 * A row's figure is how many of the concepts linked to it are ready ("3 of 7").
 */
import type { AssessmentConcepts } from "@/lib/topicChecklistApi";
import { countdown, daysTo, examScope, fmtDow, readyCount, type Assessment, type Concept, type ReadyCount } from "./studyModel";

/** A dated row is "soon", and says how soon, this many days out or fewer
 *  (the deadline bell's "this week"). */
const SOON_DAYS = 7;

export interface SidebarRow {
  id: string;
  title: string;
  /** "Wed, Nov 18", with "· in 2 days" once it is within the week. */
  sub: string;
  /** How many of the concepts the outline links to it are ready; null when
   *  it links none (or is not read yet), so no figure is shown rather than the
   *  whole course's under this row's name. */
  count: ReadyCount | null;
  /** False for homework: the page cannot be scoped to it. */
  selectable: boolean;
}

export interface SidebarGroups {
  /** "All concepts": the course's concept count, and how many are ready (null with no concepts). */
  all: { concepts: number; count: ReadyCount | null };
  /** Exams and quizzes: what the page can be scoped to. */
  exams: SidebarRow[];
  /** Homework still ahead: listed, never selected. */
  homework: SidebarRow[];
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
      count: scope ? readyCount(topics.filter(t => scope.ids.has(t.id))) : null,
      selectable: item.type !== "Homework",
    };
  };
  const ahead = (item: Assessment) => daysTo(item.iso, today) >= 0;
  return {
    all: { concepts: topics.length, count: topics.length ? readyCount(topics) : null },
    exams: list.filter(e => e.type !== "Homework").map(row),
    homework: list.filter(e => e.type === "Homework" && ahead(e)).map(row),
  };
}
