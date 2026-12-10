/**
 * What the three Study tools boxes say, derived from what the Study hub has
 * already loaded: its concepts and the selected exam's part of them, quiz
 * history (both kinds), flashcard counts, learner-next and the study guides.
 * Nothing here fetches or keeps state, and every link comes in through
 * `TileLinks`, so each rule is testable on its own.
 *
 * A line whose data the hub does not load is left out, never made up:
 *   - the quiz's length and difficulty (the quiz's own config; the hub reads
 *     neither), so the Quiz box's line is the concept count alone;
 *   - saved flashcard sets, so the Flashcards box's row names the scope;
 *   - how far a guide has been read (the guides list carries no read
 *     sections), so the guide's progress bar and "Not started" wait for
 *     `readSections`.
 */
import React from "react";
import { buildQuizHref } from "@/lib/quiz/source";
import type { AttemptSummary } from "@/lib/quiz/types";
import { finishedAt, historyTitle, isOfCourse, movedConcepts, quizV2SessionHref, scorePercent } from "@/lib/quizV2/history";
import type { QuizV2HistoryRow } from "@/lib/quizV2/types";
import { plural } from "@/lib/plural";
import type { StudyNext } from "@/lib/studyApi";
import type { GuideCard } from "@/lib/studyGuide/types";
import { flashcardsHref, studyGuideHref, studyGuideReaderHref, studyHref } from "@/lib/toolHrefs";
import { dateText, sortGuides, statusText } from "../../studyGuide/home/guidesModel";
import { focusLabel } from "../../studyGuide/shared/labels";
import { widestBar } from "../../studyGuide/shared/SpaceBar";
import { cardsFor, quickReviewEstimate } from "../hubModel";
import { fmtWhen, type Assessment, type Concept, type ExamScope } from "../studyModel";
import type { ToolNav } from "../useToolNav";
import type { GuideTileProps } from "./GuideTile";
import type { ModeTileProps } from "./ModeTile";
import { QuizFigures } from "./tileParts";

/** A box's props, less the `onNavigate` the hub adds. */
export type ModeTileModel = Omit<ModeTileProps, "onNavigate">;
export type GuideTileModel = Omit<GuideTileProps, "onNavigate">;

// ── links ────────────────────────────────────────────────────────────────────

/** Where the boxes lead. `tileLinks` builds them from the hub's tool nav. */
export interface TileLinks {
  /** A quiz started on these concepts (ids); null: on the whole course. */
  quizStart: (conceptIds: string[] | null) => string;
  /** The quiz's own home for the course: its past quizzes. */
  quizHome: string;
  /** Flashcards started on these concepts' decks (names). */
  cardsStart: (conceptNames: string[]) => string;
  /** Flashcards opened with these concepts picked and nothing started. */
  cardsPick: (conceptNames: string[]) => string;
  /** The course's flashcards home: its decks and saved sets. */
  cardsHome: string;
  /** One guide, in the reader. */
  guideOpen: (guideId: string) => string;
  /** A new guide, for this exam when one is selected. */
  guideNew: (examId: string | null) => string;
  /** The Study Guides home. */
  guideHome: string;
}

/**
 * The boxes' links for one course, from the hub's tool nav and lib/toolHrefs.
 *
 * `buildQuizHref` names one concept or a course, never several. The quiz
 * reads a list as `concepts=a,b` (lib/quizV2/entry.ts `readEntry`), so an
 * exam's quiz is the course link with that parameter added.
 */
export function tileLinks(nav: Pick<ToolNav, "toolHome" | "cardsHref">, courseId: string): TileLinks {
  const courseQuiz = buildQuizHref({ course: courseId }, { kind: "link", returnTo: studyHref(courseId) }, { start: true });
  return {
    quizStart: ids => {
      if (!ids?.length) return courseQuiz;
      const [path, query] = courseQuiz.split("?");
      const params = new URLSearchParams(query);
      params.set("concepts", ids.join(","));
      return `${path}?${params.toString()}`;
    },
    quizHome: nav.toolHome("quiz"),
    cardsStart: nav.cardsHref,
    cardsPick: names => flashcardsHref(courseId, names),
    cardsHome: nav.toolHome("cards"),
    guideOpen: studyGuideReaderHref,
    // The Study Guides home opens its New guide dialog only for a course AND
    // an assignment; with no exam selected this is the home, on the course.
    guideNew: examId => studyGuideHref({ course: courseId, assignment: examId }),
    guideHome: nav.toolHome("guide"),
  };
}

// ── scope ────────────────────────────────────────────────────────────────────

/** The concepts the boxes are about: the selected exam's, else the course's. */
export const conceptsInScope = (topics: Concept[], scope: ExamScope | null): Concept[] =>
  scope ? topics.filter(t => scope.ids.has(t.id)) : topics;

// ── quiz ─────────────────────────────────────────────────────────────────────

/** The newest finished quiz in scope, as the Quiz box's row reads it. */
export interface LastQuiz {
  /** Epoch ms it finished. */
  at: number;
  /** "Today" / "Yesterday" / "Nov 26". */
  when: string;
  /** What it was on. */
  name: string;
  /** Whole percent; null when it kept no score. */
  score: number | null;
  /** Its biggest mastery change, in percentage points, and the concept it is
   *  on; null when it moved nothing (or recorded nothing). */
  delta: { points: number; concept: string } | null;
  /** Its summary, when it has one to open (a quiz v2 session). */
  href?: string;
}

/** Finished, scored attempts of the older quiz (the Tutor's quizzes still make them). */
function attemptRows(attempts: AttemptSummary[], inScope: (a: AttemptSummary) => boolean, today: Date): LastQuiz[] {
  return attempts
    .filter(a => a.status === "completed" && a.score != null && !!a.total && inScope(a))
    .map(a => {
      const ts = a.completed_at || a.created_at;
      const points = a.p_delta == null ? 0 : Math.round(a.p_delta * 100);
      return {
        at: Date.parse(ts), when: fmtWhen(ts, today),
        name: a.concept_name || "Quiz",
        score: Math.round((a.score! / a.total!) * 100),
        delta: points && a.concept_name ? { points, concept: a.concept_name } : null,
      };
    });
}

/** Finished quiz v2 sessions. The one figure a row has room for is the
 *  biggest change, as on a Recent Activity row. */
function sessionRows(sessions: QuizV2HistoryRow[], inScope: (s: QuizV2HistoryRow) => boolean, today: Date): LastQuiz[] {
  return sessions
    .filter(s => Number.isFinite(finishedAt(s)) && inScope(s))
    .map(s => {
      const moved = movedConcepts(s);
      const lead = moved.length ? moved.reduce((a, b) => (Math.abs(b.delta) > Math.abs(a.delta) ? b : a)) : null;
      return {
        at: finishedAt(s), when: fmtWhen(s.completed_at!, today),
        name: historyTitle(s),
        score: scorePercent(s),
        delta: lead ? { points: lead.delta, concept: lead.name } : null,
        href: quizV2SessionHref(s.id),
      };
    });
}

/**
 * The newest finished quiz in scope, of either kind; null when there is none.
 * On an exam it is a quiz on one of the exam's concepts; on the whole course,
 * one made for the course or on one of its concepts (Recent Activity's rule).
 */
export function lastQuiz(input: {
  topics: Concept[];
  scope: ExamScope | null;
  courseId: string;
  attempts: AttemptSummary[];
  sessions: QuizV2HistoryRow[];
  today: Date;
}): LastQuiz | null {
  const { scope, courseId, today } = input;
  const ids = new Set(conceptsInScope(input.topics, scope).map(t => t.id));
  const rows = [
    ...attemptRows(input.attempts, a => ids.has(a.concept_node_id) || (!scope && a.course_id === courseId), today),
    ...sessionRows(input.sessions, s => (scope ? s.concepts.some(c => ids.has(c.concept_id)) : isOfCourse(s, courseId, ids)), today),
  ];
  return rows.filter(r => Number.isFinite(r.at)).sort((a, b) => b.at - a.at)[0] ?? null;
}

function quizRow(last: LastQuiz | null): ModeTileModel["row"] {
  if (!last) return null;
  return {
    label: last.when ? `Last quiz · ${last.when}` : "Last quiz",
    name: last.name,
    trailing: last.score === null && !last.delta ? undefined : React.createElement(QuizFigures, {
      delta: last.delta?.points ?? null, deltaOf: last.delta?.concept, score: last.score,
    }),
    href: last.href,
  };
}

/** The Quiz box: a practice quiz on the scope, and the last one taken on it. */
export function quizTile(input: {
  /** Every concept of the course (the hub's `topics`). */
  topics: Concept[];
  /** The selected exam's part of them (the hub's `scope`); null: the whole course. */
  scope: ExamScope | null;
  courseId: string;
  /** The older quiz's attempts and finished quiz v2 sessions (the hub's records). */
  attempts: AttemptSummary[];
  sessions: QuizV2HistoryRow[];
  today: Date;
  links: Pick<TileLinks, "quizStart" | "quizHome">;
  /** Adjust: the quiz's setup, opened over the hub (the Quizzes page's own). */
  onAdjust: () => void;
}): ModeTileModel {
  const { scope, links } = input;
  const concepts = conceptsInScope(input.topics, scope);
  return {
    tool: "quiz",
    title: "Practice quiz",
    meta: concepts.length ? plural(concepts.length, "concept") : "No concepts yet",
    tag: { label: "Moves mastery", tone: "accent" },
    row: quizRow(lastQuiz(input)),
    primary: { label: "Start quiz", href: links.quizStart(scope ? concepts.map(t => t.id) : null) },
    secondary: { label: "Adjust", onClick: input.onAdjust, testId: "study-quiz-adjust" },
    all: { label: "All quizzes", href: links.quizHome },
  };
}

// ── flashcards ───────────────────────────────────────────────────────────────

/** "~ 4 min" (hubModel's estimate, the one Quick Reviews shows) as "about 4 min". */
const aboutMinutes = (concepts: number) => quickReviewEstimate(concepts).replace(/^~\s*/, "about ");

/** The Flashcards box: the scope's cards, what is due, and what still has none. */
export function cardsTile(input: {
  topics: Concept[];
  scope: ExamScope | null;
  /** What the hub calls the course in a line of text (hubModel `courseLabel`). */
  courseLabel: string;
  /** Cards per concept name (the hub's `cardCount`). */
  cardCount: Map<string, number>;
  /** Learner-next, whose `due` are the reviews due. null (not read, or the
   *  read failed): nothing is called due. */
  learnerNext: StudyNext | null;
  links: Pick<TileLinks, "cardsStart" | "cardsPick" | "cardsHome">;
}): ModeTileModel {
  const { scope, cardCount, links } = input;
  const concepts = conceptsInScope(input.topics, scope);
  const withCards = concepts.filter(t => cardsFor(cardCount, t.name) > 0);
  const missing = concepts.filter(t => cardsFor(cardCount, t.name) === 0).map(t => t.name);
  const total = concepts.reduce((n, t) => n + cardsFor(cardCount, t.name), 0);
  const dueIds = new Set((input.learnerNext?.due ?? []).map(c => c.node_id));
  const due = concepts.filter(t => dueIds.has(t.id));

  const make = { label: "Make cards", href: links.cardsPick(missing) };
  const practice = { label: "Practice cards", href: links.cardsStart(withCards.map(t => t.name)) };
  const review = { label: "Review cards", href: links.cardsStart(due.map(t => t.name)) };
  // With no cards and nothing due there is nothing to practise: making them is the one action.
  const idle = total > 0 ? practice : make;
  const primary = due.length ? review : idle;
  const needs = missing.length === 1 ? "1 concept needs cards" : `${missing.length} concepts need cards`;
  return {
    tool: "cards",
    title: "Card review",
    meta: total ? [plural(total, "card"), missing.length ? needs : ""].filter(Boolean).join(" · ") : "No cards yet",
    tag: due.length ? { label: `${due.length} due · ${aboutMinutes(due.length)}`, tone: "info" } : null,
    row: {
      label: "Set",
      name: scope?.title || (input.courseLabel ? `All of ${input.courseLabel}` : "All concepts"),
      trailing: plural(total, "card"),
      // An exam's set opens Flashcards with its concepts picked; the course's, its home.
      href: scope ? links.cardsPick(concepts.map(t => t.name)) : links.cardsHome,
    },
    primary,
    secondary: primary === make ? null : make,
    all: { label: "All sets", href: links.cardsHome },
  };
}

// ── study guide ──────────────────────────────────────────────────────────────

const nameKey = (name: string) => name.trim().toLowerCase();

/**
 * The guide the box shows: the newest one made for the selected exam, else
 * the course's newest; null when the course has none.
 *
 * A guide on the list names what it is for by its label, not by an id, so
 * "made for the exam" is a guide for an exam or assignment whose label is the
 * exam's title (the label is that title when the guide is made).
 */
export function pickGuide(guides: GuideCard[], courseId: string, exam: Pick<Assessment, "title"> | null): GuideCard | null {
  const own = sortGuides(guides.filter(g => g.course_id === courseId), "recent");
  const forExam = exam && own.find(g => g.scope_kind !== "course" && nameKey(g.scope_label) === nameKey(exam.title));
  return forExam || own[0] || null;
}

/** "Made Nov 10", "Made today"; "" when the guide has no readable date. */
function madeLabel(guide: GuideCard, now: Date): string {
  const when = dateText(guide, now);
  if (!when) return "";
  return `Made ${when === "Today" ? "today" : when}`;
}

/** Where the guide stands: unfinished writing first, else how far it is read (when known). */
function guideStatus(guide: GuideCard, read: number | null): string {
  const writing = statusText(guide.status);
  if (writing || read === null) return writing;
  if (read <= 0) return "Not started";
  return read >= guide.counts.sections ? "Finished" : "In progress";
}

/**
 * The Study guide box. Its fields are read off the guide as a card of the
 * Study Guides home reads them: the date, the unfinished note, the scope and
 * focus labels, the section given the most room, the four counts.
 */
export function guideTile(input: {
  /** Every guide the student has (the hub's records). */
  guides: GuideCard[];
  courseId: string;
  /** The selected exam (the hub's `exam`); null: all concepts. */
  exam: Pick<Assessment, "id" | "title"> | null;
  now: Date;
  /**
   * How many of the picked guide's sections are marked read. The guides list
   * does not carry it (it is the reader's `GuideDetail.read_sections`), so
   * the hub has none to pass today: left out, the box draws no progress bar
   * and its status is only whether the guide finished writing.
   */
  readSections?: number | null;
  links: Pick<TileLinks, "guideOpen" | "guideNew" | "guideHome">;
}): GuideTileModel {
  const { exam, links } = input;
  const guide = pickGuide(input.guides, input.courseId, exam);
  const base = { newHref: links.guideNew(exam?.id ?? null), allHref: links.guideHome };
  if (!guide) return { guide: null, openHref: null, ...base };
  const read = input.readSections ?? null;
  const total = guide.counts.sections;
  return {
    guide: {
      title: guide.title,
      madeLabel: madeLabel(guide, input.now),
      statusLabel: guideStatus(guide, read),
      saved: guide.saved_at !== null,
      tags: [...new Set([guide.scope_label, focusLabel(guide.goal, guide.depth)].filter(Boolean))],
      sectionsDone: read === null ? 0 : Math.max(0, Math.min(read, total)),
      sectionsTotal: read === null ? 0 : total,
      mostRoom: widestBar(guide.bars)?.title ?? null,
      counts: guide.counts,
    },
    openHref: links.guideOpen(guide.id),
    ...base,
  };
}
