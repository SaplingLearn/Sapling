/**
 * What the Study hub's tool cards say under their purpose (the status line:
 * "Last score 50%", "5 to review · 24 cards", "Section 2 of 3"; Ask Clov's is
 * the Clov module's own, ./setup/clovActivity.ts), and where each tool's own page is ("All quizzes", "All sets",
 * "All guides"), derived from what the hub has already loaded: its concepts
 * and the selected exam's part of them, quiz history (both kinds), flashcard
 * counts, learner-next and the study guides. Nothing
 * here fetches or keeps state, so each rule is testable on its own.
 *
 * A line whose data the hub does not load is left out, never made up. Copy
 * rule (owner): nothing is "due"; cards waiting are "to review".
 */
import { buildQuizHref } from "@/lib/quiz/source";
import type { AttemptSummary } from "@/lib/quiz/types";
import { finishedAt, historyTitle, isOfCourse, movedConcepts, quizV2SessionHref, scorePercent } from "@/lib/quizV2/history";
import type { QuizV2HistoryRow } from "@/lib/quizV2/types";
import { plural } from "@/lib/plural";
import type { StudyNext } from "@/lib/studyApi";
import type { GuideCard } from "@/lib/studyGuide/types";
import { flashcardsHref, studyGuideHref, studyGuideReaderHref, studyHref } from "@/lib/toolHrefs";
import { sortGuides, statusText } from "../../studyGuide/home/guidesModel";
import { cardsFor } from "../hubModel";
import { fmtWhen, type Assessment, type Concept, type ExamScope } from "../studyModel";
import type { ToolNav } from "../useToolNav";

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


/** How far a guide has been read: its sections read, of how many, and the next one. */
export function guideProgress(guide: Pick<GuideCard, "bars">): { done: number; total: number; next: string | null } {
  const total = guide.bars.length;
  const done = guide.bars.filter(bar => bar.read).length;
  return { done, total, next: guide.bars.find(bar => !bar.read)?.title ?? null };
}

/** What the guide's button says: where the student is in it. */
export function readAction(done: number, total: number): string {
  if (total > 0 && done >= total) return "Read again";
  return done > 0 ? "Continue reading" : "Start reading";
}

// ── the cards' status lines ──────────────────────────────────────────────────

/** The Quiz card: the last quiz in scope ("Last score 50%"), else how many concepts it would cover. */
export function quizStatus(last: LastQuiz | null, conceptCount: number): string {
  if (last?.score != null) return `Last score ${last.score}%`;
  if (last) {
    const when = /^(Today|Yesterday)$/.test(last.when) ? last.when.toLowerCase() : last.when;
    return when ? `Last quiz ${when}` : "Last quiz taken";
  }
  return conceptCount ? `${plural(conceptCount, "concept")}, no quiz yet` : "No concepts yet";
}

/**
 * The Flashcards card: what is waiting for review in scope, then how many
 * cards there are, or how many concepts still have none.
 * "5 to review · 24 cards", "24 cards · 3 concepts need cards", "No cards yet".
 */
export function cardsStatus(input: {
  topics: Concept[];
  scope: ExamScope | null;
  cardCount: Map<string, number>;
  /** Learner-next; its `due` are the reviews waiting. null: none is claimed. */
  learnerNext: StudyNext | null;
}): string {
  const concepts = conceptsInScope(input.topics, input.scope);
  const total = concepts.reduce((n, t) => n + cardsFor(input.cardCount, t.name), 0);
  const missing = concepts.filter(t => cardsFor(input.cardCount, t.name) === 0).length;
  const dueIds = new Set((input.learnerNext?.due ?? []).map(c => c.node_id));
  const waiting = concepts.filter(t => dueIds.has(t.id)).length;
  if (total === 0) return waiting ? `${waiting} to review · no cards yet` : "No cards yet";
  const cards = plural(total, "card");
  if (waiting) return `${waiting} to review · ${cards}`;
  return missing ? `${cards} · ${plural(missing, "concept")} ${missing === 1 ? "needs" : "need"} cards` : cards;
}

/** The Study guide card: the picked guide's state ("Section 2 of 3", "Read",
 *  "Not finished"), or that there is none for the exam yet. */
export function guideStatus(guide: GuideCard | null, exam: Pick<Assessment, "title"> | null): string {
  if (!guide) return exam ? `No guide for ${exam.title} yet` : "No guides yet";
  const unfinished = statusText(guide.status);
  if (unfinished) return unfinished;
  const { done, total } = guideProgress(guide);
  if (total === 0) return "Ready to read";
  if (done >= total) return "Read through";
  return done === 0 ? `${plural(total, "section")}, not started` : `Section ${done + 1} of ${total}`;
}

/** Each tool's own page, for the "All ..." links (Clov's is its Change link). */
export function toolPages(links: Pick<TileLinks, "quizHome" | "cardsHome" | "guideHome">): { quiz: ToolPage; cards: ToolPage; guide: ToolPage } {
  return {
    quiz: { label: "All quizzes", href: links.quizHome },
    cards: { label: "All sets", href: links.cardsHome },
    guide: { label: "All guides", href: links.guideHome },
  };
}

export interface ToolPage {
  label: string;
  href: string;
}
