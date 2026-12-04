/**
 * The app tour's pages (stage slot "screens", variant a): which of the app's
 * main-nav destinations the window shows. The nav itself is the app's own
 * list (lib/navFeatures NAV_SECTIONS): its sections, order, labels and
 * icons, keeping only the destinations shown here.
 *
 * Every page is the app's own component on the sample semester (Fall 2026,
 * CS 112, MA 242, STAT 101; "today" Saturday 17 October, MA 242's Exam 2
 * on Tuesday 20), never a screenshot: the gallery's pictures predate the
 * redesign and carry another account's courses. What could not be shown
 * live and honestly is left out of the nav here: Social (a study room is
 * other students' words, fetched), Achievements (nothing earned in a sample
 * account), Course Planner (not built yet) and Notetaker (its editor and
 * actions live inside the page file and cannot be mounted on their own).
 *
 * Study is the app's per-course Study hub, its own view over fixtures in
 * the shapes its loaders return (lib/landing/slots/screens-a/study).
 *
 * Each caption says what the page does for the student, and only what the
 * app does (checked against the backend, file:line in the comments).
 */
import { NAV_SECTIONS, type NavSection } from '@/lib/navFeatures';

export type PageKind = 'dashboard' | 'tutor' | 'study' | 'library' | 'calendar' | 'grades';

export interface TourPage {
  /** The nav row this page is (NAV_SECTIONS href). */
  href: string;
  /** The nav row's label and icon, from the app's nav list. */
  label: string;
  icon: string;
  /** The caption: what the page does for the student, bold lead first. */
  lead: string;
  rest: string;
  /** What the picture shows, for a reader who cannot see it. */
  alt: string;
  /** Which live page it is. */
  kind: PageKind;
}

type PageCopy = Omit<TourPage, 'href' | 'label' | 'icon'>;

const PAGES: Record<string, PageCopy> = {
  '/dashboard': {
    // The graph shades each concept by its mastery tier (lib/graph/nodeStyle
    // TIER_OPACITY, or MASTERY_PALETTE with the key pressed); the plan and
    // the streak are the Today column's own (dashboard/TodayColumn).
    kind: 'dashboard',
    lead: 'Every course on one map.',
    rest: 'Each concept marked by how well you know it.',
    alt: 'The dashboard: Welcome back over the knowledge graph of CS 112, MA 242 and STAT 101, each a hub with its concepts around it, Eigenvalues ringed; on a wide screen, beside it a three-day streak and today’s plan, both items done.',
  },
  '/learn': {
    kind: 'tutor',
    lead: 'A tutor that asks before it tells.',
    rest: 'In Socratic mode it answers with a question of its own. This one is a recording.',
    alt: 'The tutor in Socratic mode on Eigenvalues, MA 242, marked Recorded session: it asks what a diagonal matrix does to (1, 0), and the student finds the eigenvalue herself.',
  },
  '/study': {
    // Readiness is the mean mastery of the concepts the course outline links
    // to the selected exam (components/study/studyModel readinessBand,
    // examScope); Up Next is the study queue over them, struggling first
    // (studyQueue, examQueue).
    kind: 'study',
    lead: 'Each exam, and how ready you are for it.',
    rest: 'With the concept to study next.',
    alt: 'MA 242’s Study hub: the exam tabs on Exam 2, in 3 days, Ready for Exam 2 with its four concepts, Up Next Eigenvalues with Start quiz and its flashcards, and the course’s roadmap below.',
  },
  '/library': {
    // The upload pipeline summarises each file and lists its concepts
    // (backend/services/documents/persistence.py).
    kind: 'library',
    lead: 'Everything you upload, read for you.',
    rest: 'Each file with a summary and the concepts in it.',
    alt: 'The library: MA 242’s lecture slides, notes, readings, a problem set and the syllabus as cards, each a miniature first page with its summary and first concept.',
  },
  '/calendar': {
    // Dates come off each syllabus (backend/agents/syllabus_extraction.py).
    kind: 'calendar',
    lead: 'Every date from your syllabi.',
    rest: 'Exams, quizzes and homework, soonest first.',
    alt: 'The calendar’s agenda on Saturday 17 October: MA 242’s Exam 2 on Tuesday the 20th, in 3 days, then CS 112’s PS 7, STAT 101’s Quiz 4 and MA 242’s PS 8.',
  },
  '/gradebook': {
    // Grading weights come off the syllabus (backend/agents/
    // syllabus_extraction.py grading_categories); the predictor is the
    // gradebook's own (components/Gradebook/GradePredictorPanel).
    kind: 'grades',
    lead: 'Your grade, by your syllabus’s weights.',
    rest: 'And what the rest of the term needs for the next letter.',
    alt: 'MA 242’s grade page: a B so far, a bar splitting the grade by the syllabus’s weights, and what the rest of the term needs for a B+; wide, the grade predictor with 44 of 50 tried on Exam 2.',
  },
};

/** The app's nav list, keeping only the destinations the tour shows. */
export const TOUR_SECTIONS: NavSection[] = NAV_SECTIONS.map((s) => ({
  ...s,
  items: s.items.filter((i) => i.href in PAGES),
})).filter((s) => s.items.length > 0);

/** The tour's pages, in the nav's order. */
export const TOUR_PAGES: TourPage[] = TOUR_SECTIONS.flatMap((s) =>
  s.items.map((i) => ({ href: i.href, label: i.label, icon: i.icon, ...PAGES[i.href] })),
);

/** The page the tour opens on: the calendar, the one every student reads
 *  first, and one the loop above has not shown. */
export const START_INDEX = Math.max(0, TOUR_PAGES.findIndex((p) => p.kind === 'calendar'));

/** How long the tour stays on a page while it plays by itself. */
export const DWELL_MS = 6500;
