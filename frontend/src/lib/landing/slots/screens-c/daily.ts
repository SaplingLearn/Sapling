/**
 * The Study hub's Daily Goal for the screens rail (variant c), as the daily
 * read returns it (lib/studyApi StudyDaily; backend services/study/daily.py):
 * the seven local days to Saturday 17 October, each ESTIMATED from what the
 * app records, by that module's rules:
 *
 *   quiz        each completed attempt's length, capped at 30 minutes;
 *   flashcards  half a minute per card reviewed that day;
 *   tutor       per session, first to last message that day, capped at 60;
 *
 * each part rounded half up (never 0 when it has time in it) and the day the
 * sum of its parts. The week follows the loop: Monday's map, Wednesday's
 * tutor session on Eigenvalues (the Ask step), Saturday's quiz (Check). The
 * goal is the server's default, 30 minutes.
 */
import type { StudyDaily, StudyDay } from '@/lib/studyApi';

/** A part's minutes as the backend shows them (`_whole_minutes`). */
const whole = (minutes: number) => (minutes <= 0 ? 0 : Math.max(1, Math.floor(minutes + 0.5)));

interface Studied {
  /** Each completed quiz attempt's minutes. */
  quizzes?: number[];
  /** Cards reviewed. */
  cards?: number;
  /** Each tutor session's first-to-last-message minutes that day. */
  sessions?: number[];
}

function day(date: string, { quizzes = [], cards = 0, sessions = [] }: Studied): StudyDay {
  const quiz = whole(quizzes.reduce((n, m) => n + Math.min(m, 30), 0));
  const flashcards = whole(cards * 0.5);
  const tutor = whole(sessions.reduce((n, m) => n + Math.min(m, 60), 0));
  return { date, minutes: quiz + flashcards + tutor, quiz, flashcards, tutor, quizzes: quizzes.length, cards, sessions: sessions.length };
}

export const DAILY_GOAL = 30;

export const DAILY: StudyDaily = {
  goal_minutes: DAILY_GOAL,
  // The rail's day (./semester TODAY).
  today: '2026-10-17',
  days: [
    day('2026-10-11', {}),
    day('2026-10-12', { cards: 24, sessions: [14.2] }),
    day('2026-10-13', { quizzes: [7.4, 5.1], cards: 40 }),
    day('2026-10-14', { cards: 12, sessions: [33.6] }),
    day('2026-10-15', { cards: 18 }),
    day('2026-10-16', { quizzes: [8.8], cards: 30 }),
    // Saturday: the loop's quiz on Eigenvalues, then a run of flashcards.
    day('2026-10-17', { quizzes: [6.2], cards: 32 }),
  ],
};

/** The days the sample student studied this week (for the dashboard's
 *  streak strip, which counts a day with any study). */
export const STUDIED_DAYS = DAILY.days.filter((d) => d.minutes > 0).map((d) => d.date);
