/**
 * Where the week leaves the thread concept (Eigenvalues), for the 'week'
 * body's Sunday and the Saturday guide before it.
 *
 * Sunday pays off for every visitor. A visitor who answered Thursday's quiz
 * sees their own result: the quiz writes it to the thread store
 * (lib/landing/thread). A visitor who did not sees a recorded week instead,
 * labelled as one: the recorded student's run of the same quiz, played
 * through the quiz's own fixture model (lib/landing/quizModel), so its
 * numbers are the ones the quiz itself gives (31% to 56%, struggling to
 * learning). The recording is written to the thread store when Sunday comes
 * near, and only once Thursday's quiz has read its own opening value, so
 * the quiz still opens where the week started. Any other write to the store
 * (an answer, "Start again") ends the replay.
 *
 * Saturday's guide is written from Thursday's quiz: the visitor's result,
 * or, while the recording stands in for it, where the week started.
 */
import { tierFor, TIER_LABEL } from '@/lib/graph/nodeStyle';
import { nextQuestion, startQuiz, submitAnswer } from '@/lib/landing/bodies/roundOneQuiz';
import { getThreadMastery, setThreadMastery, subscribeThreadMastery, THREAD_CONCEPT, THREAD_START_MASTERY } from '@/lib/landing/thread';

/** The recorded student's answers, in order: right, right, then a miss on
 *  the hard question. */
const RECORDED_PICKS: readonly boolean[] = [true, true, false];

function playRecordedWeek(): { before: number; after: number } {
  let model = startQuiz(THREAD_START_MASTERY);
  RECORDED_PICKS.forEach((right, i) => {
    if (i > 0) model = nextQuestion(model);
    const { question } = model;
    model = submitAnswer(model, right ? question.correct : (question.correct + 1) % question.options.length);
  });
  return { before: THREAD_START_MASTERY, after: model.mastery };
}

/** The recorded week: where the concept started and where it ended. */
export const RECORDED_WEEK = playRecordedWeek();

let replaying = false;
let writing = false;
let watching: (() => void) | null = null;

/** The store holds the recorded week, not the visitor's answers. */
export const isReplayingWeek = () => replaying;

/** Writes the recorded week to the thread store, if the visitor has not
 *  moved the concept. Returns whether the store now holds the recording. */
export function replayRecordedWeek(): boolean {
  if (replaying) return true;
  if (getThreadMastery() !== THREAD_START_MASTERY) return false;
  watching ??= subscribeThreadMastery(() => {
    if (!writing) replaying = false;
  });
  replaying = true;
  writing = true;
  try {
    setThreadMastery(RECORDED_WEEK.after);
  } finally {
    writing = false;
  }
  return true;
}

/** Ends the replay and puts the concept back where the week started (tests). */
export function resetWeekOutcome(): void {
  replaying = false;
  setThreadMastery(THREAD_START_MASTERY);
}

/** Thursday's result for `mastery` (the store's value): the visitor's
 *  answers, or the week's start while the recording stands in. */
export const thursdayMastery = (mastery: number) => (replaying ? THREAD_START_MASTERY : mastery);

const pct = (v: number) => `${Math.round(v * 100)}%`;
const tierWord = (v: number) => TIER_LABEL[tierFor(v)].toLowerCase();

/** Sunday's one line about the concept, from the store's value. */
export function outcomeLine(mastery: number): string {
  const before = THREAD_START_MASTERY;
  if (mastery === before) return `${THREAD_CONCEPT} is still ${tierWord(before)}, at ${pct(before)}.`;
  const tiers = tierFor(mastery) === tierFor(before) ? `still ${tierWord(mastery)}` : `${tierWord(before)} to ${tierWord(mastery)}`;
  const source = replaying ? 'replayed from a recorded week' : 'from your answers';
  return `${THREAD_CONCEPT}: ${tiers}, ${pct(before)} to ${pct(mastery)}, ${source}.`;
}
