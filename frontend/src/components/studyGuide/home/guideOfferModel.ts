/**
 * What the Study guides page's green block offers, as pure functions: the
 * guide to make next and the concepts it would start with.
 *
 * The guide is for the course's next dated exam that has no guide yet (the
 * Study hub's exams: `hubModel.assessmentsForCourse` over the dated work),
 * or, once every exam ahead has one (or there is none), for the whole course.
 *
 * A guide on the list names what it is for by its label, not by an id, so
 * "has a guide" is a guide of the course for an exam or assignment whose label
 * is the exam's title (the label is that title when the guide is made; the
 * hub's Study guide box matches the same way, `tilesModel.pickGuide`).
 *
 * The concepts are the exam's when the course outline links any of them to
 * it (`studyModel.examScope`), else the whole course's, weakest first: the
 * hub's study queue (struggling, then learning, then not started, lowest
 * mastery first), then the mastered ones, lowest first.
 */
import { plural } from "@/lib/plural";
import type { GuideCard } from "@/lib/studyGuide/types";
import type { AssessmentConcepts } from "@/lib/topicChecklistApi";

import { upcomingOf } from "../../study/hubModel";
import { examScope, studyQueue, type Assessment, type Concept } from "../../study/studyModel";

/** How many concepts the block names. */
export const START_MAX = 3;

export interface GuideOffer {
  /** The exam the guide would be for; null: the whole course. */
  exam: Assessment | null;
  /** How many exams are still ahead (each has a guide when `exam` is null). */
  examsAhead: number;
  /** The weakest concepts in scope, at most START_MAX. */
  start: Concept[];
  /** The concepts in scope past those. */
  rest: number;
  /** How many of `rest` are not started. */
  restNotStarted: number;
}

const nameKey = (name: string) => name.trim().toLowerCase();

/** Whether the student has a guide of this course made for this exam. */
export function hasGuideFor(guides: GuideCard[], courseId: string, exam: Pick<Assessment, "title">): boolean {
  const title = nameKey(exam.title);
  return guides.some(g => g.course_id === courseId && g.scope_kind !== "course" && nameKey(g.scope_label) === title);
}

/** The exams still ahead (today counts), soonest first. */
export const examsAhead = (list: Assessment[], today: Date): Assessment[] =>
  upcomingOf(list, today).filter(a => a.type === "Exam");

/** Weakest first: the study queue, then the mastered concepts, lowest first. */
export function weakestFirst(concepts: Concept[]): Concept[] {
  const mastered = concepts.filter(t => t.st === "mastered").sort((a, b) => a.m - b.m);
  return [...studyQueue(concepts), ...mastered];
}

export function guideOffer(input: {
  /** The course's dated work (`assessmentsForCourse`). */
  list: Assessment[];
  /** Every guide the student has. */
  guides: GuideCard[];
  courseId: string;
  /** The course's concepts, with mastery. */
  topics: Concept[];
  /** Each exam's concepts, from the course outline. */
  links: AssessmentConcepts;
  today: Date;
}): GuideOffer {
  const ahead = examsAhead(input.list, input.today);
  const exam = ahead.find(e => !hasGuideFor(input.guides, input.courseId, e)) ?? null;
  const scope = exam ? examScope(input.topics, input.links, exam) : null;
  const inScope = scope ? input.topics.filter(t => scope.ids.has(t.id)) : input.topics;
  const ordered = weakestFirst(inScope);
  const rest = ordered.slice(START_MAX);
  return {
    exam,
    examsAhead: ahead.length,
    start: ordered.slice(0, START_MAX),
    rest: rest.length,
    restNotStarted: rest.filter(t => t.st === "new").length,
  };
}

/** The line under the concepts: "+7 concepts not studied yet", "+2 more
 *  concepts", "+5 more concepts, 3 not studied yet"; "" with none left. */
export function restText(offer: Pick<GuideOffer, "rest" | "restNotStarted">): string {
  const { rest, restNotStarted } = offer;
  if (rest <= 0) return "";
  if (restNotStarted === rest) return `+${plural(rest, "concept")} not studied yet`;
  const more = `+${plural(rest, "more concept")}`;
  return restNotStarted ? `${more}, ${restNotStarted} not studied yet` : more;
}
