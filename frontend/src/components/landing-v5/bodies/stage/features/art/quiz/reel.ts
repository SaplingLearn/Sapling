/**
 * The Quizzes card's recording as shots (../recording/reel): a student
 * takes a three-question quiz on Eigenvalues in the app's own quiz screen,
 * then reads the results.
 *
 *   1. The first question (Easy): B is picked, "Sure" is chosen, Submit; the
 *      page goes down to the marked answer and its explanation; Next.
 *   2. The second (Easy, a typed number): 1 and 2 are typed, Submit, it is
 *      marked right; Next.
 *   3. The third (Medium): B is picked and missed; the page goes down to the
 *      right answer and why; See results, and the quiz scores.
 *   4. The results: Eigenvalues grows from 26% to 47%, two of three right,
 *      and the question worth another look.
 *
 * Every click is on the screen's own buttons (their data-testids); `key`
 * and `score` are the recording's own steps (./useFeatureQuiz).
 */
import { reelOf, type Shot } from '../recording/reel';

const META = '[data-testid="quiz-question-meta"]';
const OPTIONS = '[data-testid="quiz-answer-options"]';
const STEM = '#quiz-question-stem';
const RESULTS = '[data-testid="quiz-results"]';

const option = (letter: string) => `quiz-answer-option-${letter}`;
const SUBMIT = 'quiz-submit-answer';
/** Next, and See results on the last question: one button. */
const NEXT = 'quiz-next';

/** About 16.5 seconds, fades included. */
export const QUIZ_SHOTS: readonly Shot[] = [
  // 1. The quiz page's top, then the first question's answers.
  { to: null, move: 0, hold: 0.5 },
  {
    to: META,
    move: 0.7,
    hold: 1.5,
    acts: [
      { at: 0.45, click: option('B') },
      { at: 0.8, click: 'quiz-confidence-sure' },
      { at: 1.2, click: SUBMIT },
    ],
  },
  { to: OPTIONS, move: 0.6, hold: 1.6, acts: [{ at: 1.45, click: NEXT }] },
  // 2. A typed answer.
  {
    to: META,
    move: 0.6,
    hold: 2.0,
    acts: [
      { at: 0.4, call: 'key' },
      { at: 0.6, call: 'key' },
      { at: 0.95, click: SUBMIT },
      { at: 1.85, click: NEXT },
    ],
  },
  // 3. A harder one, missed.
  { to: STEM, move: 0.5, hold: 1.2, acts: [{ at: 0.5, click: option('B') }, { at: 1.0, click: SUBMIT }] },
  { to: OPTIONS, move: 0.6, hold: 2.0, acts: [{ at: 1.85, click: NEXT }] },
  // 4. Scoring, then the results: the concept grown on its patch of the
  //    tree, the score, the question worth another look.
  { to: null, move: 0, hold: 0.5, acts: [{ at: 0.35, call: 'score' }] },
  { to: RESULTS, move: 0.7, hold: 2.2 },
];

export const QUIZ_REEL = reelOf(QUIZ_SHOTS);

/** The buttons the reel clicks (its test checks each is the screen's own). */
export const QUIZ_CLICKS = [option('B'), 'quiz-confidence-sure', SUBMIT, NEXT] as const;
