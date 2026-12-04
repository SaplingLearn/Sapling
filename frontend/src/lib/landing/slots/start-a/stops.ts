/**
 * The semester timeline's stops, in term order: its week (from the stop's
 * day, ./term), its name (two to five words), its one line, and the frame's
 * name and text alternative. Every line is a thing the app does:
 *
 *   syllabus  a syllabus upload dates its exams and deadlines on the
 *             calendar (the week body says the same of the Agenda);
 *   map       an upload's concepts go on the knowledge graph, unexplored
 *             until a quiz is submitted on them;
 *   quizzes   mastery moves when a quiz is submitted, and only then;
 *   guide     a study guide for an exam gives the most room to the concepts
 *             the student knows least (the stage's guide: Eigenvalues);
 *   finals    flashcards come due again on a spaced schedule (the kit's
 *             index: "Scheduled to come back before you forget them").
 */
import { growTarget, tierWord } from '@/lib/landing/bodies/stage/story';
import { STOP_DAY, weekOf, type StopKey } from './term';

export interface Stop {
  key: StopKey;
  /** "Week 1". */
  week: string;
  name: string;
  line: string;
  /** The frame's accessible name: the app surface on it. */
  frame: string;
}

const week = (key: StopKey) => `Week ${weekOf(STOP_DAY[key])}`;

export const STOPS: readonly Stop[] = [
  { key: 'syllabus', week: week('syllabus'), name: 'Syllabus in', line: 'Every date in it lands on your calendar.', frame: 'Calendar' },
  { key: 'map', week: week('map'), name: 'The map fills in', line: 'Each lecture you add puts its concepts on the map.', frame: 'Knowledge graph' },
  { key: 'quizzes', week: week('quizzes'), name: 'Weekly quizzes', line: 'Mastery moves when you submit one, and only then.', frame: 'Study hub' },
  { key: 'guide', week: week('guide'), name: 'Exam 2’s guide', line: 'Three days out, with the most room for Eigenvalues.', frame: 'Study guides' },
  { key: 'finals', week: week('finals'), name: 'Finals', line: 'Old cards come back before you forget them.', frame: 'Flashcards' },
];

/** Each frame's one sentence for a reader who cannot see it. The guide's
 *  follows the stage's quiz (`store`, the thread store's mastery). A phone's
 *  frames (`compact`) show less: the calendar and the graph MA 242 alone,
 *  the guides the newest, the decks the first two. */
export function stopSummary(key: StopKey, store: number, compact = false): string {
  switch (key) {
    case 'syllabus':
      return compact
        ? 'The calendar’s agenda on the first day of class, with the dates read off MA 242’s syllabus: a problem set next week, then Exam 1, Exam 2 and the final exam.'
        : 'The calendar’s Semester view on the first day of class, week by week: the dates read off three syllabi, Exam 1 in MA 242 at the end of September, and the week of Exam 2 and the CS 112 midterm marked as the busiest.';
    case 'map':
      return compact
        ? 'MA 242 on the knowledge graph after three weeks of lectures: three concepts, two of them quizzed and learning, one unexplored.'
        : 'The knowledge graph after three weeks of lectures: nine concepts across three courses, five of them quizzed and learning, the rest unexplored.';
    case 'quizzes':
      return 'The Study hub for MA 242 on the Friday of week 5: Exam 2 selected, readiness for it at 42 percent, up 11 points this week, and the three latest quizzes with the mastery each moved.';
    case 'guide': {
      const first = `the Exam 2 guide written that day, with the most room for Eigenvalues, ${tierWord(growTarget(store))}`;
      return compact
        ? `The study guides home on the Saturday before Exam 2: ${first}.`
        : `The study guides home on the Saturday before Exam 2: ${first}, then a CS 112 midterm guide and the Exam 1 guide.`;
    }
    default:
      return compact
        ? 'The flashcards home for MA 242 on the first day of finals: 14 cards due today, and all 52 cards.'
        : 'The flashcards home for MA 242 on the first day of finals: 14 cards due today, all 52 cards, a final review set with the exam in 3 days, and the set made for Exam 2.';
  }
}
