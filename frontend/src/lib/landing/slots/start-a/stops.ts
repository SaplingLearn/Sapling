/**
 * The semester timeline's stops, in term order: its week (from the stop's
 * day, ./term), the day itself, its name (two to four words), its one line,
 * and the frame's name and text alternative. Every line is a thing the app
 * does (file:line in the variant's report):
 *
 *   syllabus  a syllabus upload saves its dated exams and deadlines, which
 *             the calendar shows (services/documents/persistence.py);
 *   map       an upload's concepts are merged into the knowledge graph, new
 *             ones at mastery 0 (agents/document.py `_step_apply_graph`);
 *   quizzes   a submitted quiz writes the concept's new mastery
 *             (services/quiz/submission.py `mastery_after`). The line does
 *             not say "only": the tutor may adjust mastery too;
 *   guide     a guide's sections take room by tier, struggling the most
 *             (5 to learning's and unexplored's 3, mastered's 1:
 *             services/study_guides/plan.py:16 TIER_ROOM);
 *   finals    flashcards are written from the student's own course
 *             material (routes/flashcards.py `generate`), and a saved set
 *             can be tied to an exam, whose countdown its deck shows.
 */
import { growTarget, tierWord } from '@/lib/landing/bodies/stage/story';
import { STOP_DAY, weekOf, type StopKey } from './term';

export interface Stop {
  key: StopKey;
  /** "Week 1". */
  week: string;
  /** The day the frame shows, "Tue, Sep 8". */
  day: string;
  name: string;
  line: string;
  /** The frame's accessible name: the app surface on it. */
  frame: string;
}

const week = (key: StopKey) => `Week ${weekOf(STOP_DAY[key])}`;
const DAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
/** A day as the stops write it, "Fri, Sep 25". */
export const dayOf = (d: Date) => DAY.format(d);
const stop = (key: StopKey, name: string, line: string, frame: string): Stop => ({
  key,
  week: week(key),
  day: DAY.format(STOP_DAY[key]),
  name,
  line,
  frame,
});

export const STOPS: readonly Stop[] = [
  stop('syllabus', 'Syllabi in', 'Their exams and deadlines land on one calendar.', 'Calendar'),
  stop('map', 'The map fills in', 'Each lecture you add puts its concepts on the map.', 'Knowledge graph'),
  stop('quizzes', 'Weekly quizzes', 'Each quiz you submit updates your mastery.', 'Study hub'),
  stop('guide', 'Exam 2’s guide', 'A guide per exam, with the most room where you struggle.', 'Study guides'),
  stop('finals', 'Finals', 'Cards for the final, written from your own lectures.', 'Flashcards'),
];

/** Each frame's one sentence for a reader who cannot see it. The guide's
 *  follows the stage's quiz (`store`, the thread store's mastery). A phone's
 *  frames (`compact`) show less: the calendar and the graph MA 242 alone,
 *  the guides the newest, the decks the first two. */
export function stopSummary(key: StopKey, store: number, compact = false): string {
  switch (key) {
    case 'syllabus':
      return compact
        ? 'The calendar’s agenda on the first day of class, with MA 242’s September read off its syllabus: a problem set due each Wednesday, and Exam 1 on Tuesday the 29th.'
        : 'The calendar’s Semester view on the first day of class, eight weeks of dates read off three syllabi, one row per course. The week of MA 242’s Exam 2, with a CS 112 problem set and a STAT 101 quiz, is already marked as the busiest.';
    case 'map':
      return compact
        ? 'MA 242 on the knowledge graph, filling in a week at a time: by week 3, four concepts, two learning, one struggling and one not yet quizzed.'
        : 'The knowledge graph, filling in a week at a time: five concepts after week 1, nine after week 2, and twelve across three courses after week 3, five learning, five struggling and two not yet quizzed.';
    case 'quizzes':
      return compact
        ? 'The Study hub for MA 242 on the Friday of week 5: Exam 2 selected, readiness for it at 42 percent, up 14 points this week, and the three latest quizzes with the mastery each moved.'
        : 'The Study hub for MA 242 on the Friday of week 5: Exam 2 selected, readiness for it at 42 percent, up 14 points this week, Eigenvalues up next, and the three latest quizzes with the mastery each moved.';
    case 'guide': {
      const first = `the Exam 2 guide written that day, with the most room for Eigenvalues, ${tierWord(growTarget(store))}`;
      return compact
        ? `The study guides home on the Saturday before Exam 2: ${first}.`
        : `The study guides home on the Saturday before Exam 2: ${first}, then a STAT 101 Quiz 4 guide from that morning and the Exam 1 guide from September.`;
    }
    default:
      return compact
        ? 'The flashcards home for MA 242 on the first day of finals: all 52 cards, and a Final review set of 33 with the exam in 3 days.'
        : 'The flashcards home for MA 242 on the first day of finals: all 52 cards, a Final review set with the exam in 3 days, and the set made for Exam 2.';
  }
}
