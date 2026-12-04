/**
 * What the 'stage' body says about the thread concept (Eigenvalues in
 * MA 242) at each step of the loop, as pure functions of its mastery, so the
 * rail, the graph's foot, the callout and the text alternatives never
 * disagree, and the rules are tested without a browser.
 *
 * The stage tells one sample student's week before MA 242's Exam 2 (on the
 * Tuesday after), in the week body's register: Monday the map (Eigenvalues
 * struggling), Wednesday the tutor, Saturday the quiz and the map it moves.
 * The study guide under the stage (./guide) is that same Saturday's, written
 * after the quiz, so time only runs forward. Map is always Monday: where the
 * sample semester has the concept. Grow is where the quiz
 * left it: the visitor's own quiz once they have submitted one (the thread
 * store), and until then a recorded run of the same quiz; both scored by the
 * app's own rule (./bkt, the backend's knowledge tracing on the quiz's
 * evidence), and the recording said to be one. A quiz that did not lift the
 * concept a tier gets an honest next step, never "watch it grow".
 */
import { TIER_LABEL, tierFor, type MasteryTier } from '@/lib/graph/nodeStyle';
import { THREAD_CONCEPT, THREAD_COURSE_CODE, THREAD_START_MASTERY } from '@/lib/landing/thread';
import { masteryAfterSubmit } from './bkt';

const pct = (v: number) => `${Math.round(v * 100)}%`;
/** A tier in running text: sentence case ("struggling"). */
export const tierWord = (mastery: number) => TIER_LABEL[tierFor(mastery)].toLowerCase();

/** The recorded student's quiz: the two easy questions right, the medium
 *  one missed (a struggling concept's mix: easy, easy, medium). */
export const RECORDED_OUTCOMES: readonly boolean[] = [true, true, false];

/** The recording Grow replays until the visitor has a result of their own:
 *  31% to 61%, struggling to learning, by the app's rule. */
export const RECORDED_RUN = {
  before: THREAD_START_MASTERY,
  after: masteryAfterSubmit(THREAD_START_MASTERY, RECORDED_OUTCOMES),
} as const;

/** The visitor has submitted a quiz (the store has moved; Start again puts
 *  it back, and the recording with it). No quiz lands back on 31%. */
export const hasAnswered = (mastery: number) => Math.abs(mastery - THREAD_START_MASTERY) > 1e-9;

/** Where Grow takes the concept: the visitor's result, or the recording's. */
export const growTarget = (mastery: number) => (hasAnswered(mastery) ? mastery : RECORDED_RUN.after);

/**
 * What happened at Grow:
 *   recording  the visitor has not submitted a quiz: the recorded run.
 *   gained     their quiz lifted the concept a tier or more.
 *   raised     it moved up, but not out of its tier.
 *   slipped    it moved down (a quiz mostly missed: the app lowers it).
 */
export type GrowCase = 'recording' | 'gained' | 'raised' | 'slipped';

const RANK: readonly MasteryTier[] = ['unexplored', 'struggling', 'learning', 'mastered'];

export function growCase(mastery: number): GrowCase {
  if (!hasAnswered(mastery)) return 'recording';
  if (RANK.indexOf(tierFor(mastery)) > RANK.indexOf(tierFor(THREAD_START_MASTERY))) return 'gained';
  return mastery > THREAD_START_MASTERY ? 'raised' : 'slipped';
}

/** The rail's lines, in the week's voice: each step's day, and what the
 *  student does on it. "\n" marks where a line may break on the stacked
 *  page; the rail reads it as one run. */
export const STEP_LINES = {
  map: `Exam 2 is next Tuesday.\nYou’re struggling with ${THREAD_CONCEPT}.`,
  ask: 'Wednesday, you ask the tutor.\nIt searches your course files first.',
  check: 'Saturday, three questions.\nTake them yourself.',
} as const;

/** Grow's line: the recording's Saturday, or the visitor's own result. A
 *  quiz that did not lift the concept a tier points back round the loop, to
 *  what the page can show: the tutor's recorded explanation, then another
 *  go at the quiz (the visitor cannot ask the recording anything). */
const SEE_TUTOR = 'See how the tutor explains it, then try again.';

export function growLine(mastery: number): string {
  const to = tierWord(growTarget(mastery));
  switch (growCase(mastery)) {
    case 'recording':
      return `Three days out,\n${THREAD_CONCEPT} moves to ${to}.`;
    case 'gained':
      return `Your quiz moved it\nto ${to}.`;
    case 'raised':
      return `Up, but still ${to}.\n${SEE_TUTOR}`;
    default:
      return `Still ${to}.\n${SEE_TUTOR}`;
  }
}

/** What Grow writes beside the concept on the graph, in sentence case:
 *  "Struggling to learning", or "Still struggling". */
export function growCallout(mastery: number): { from: MasteryTier; to: MasteryTier; text: string } {
  const from = tierFor(THREAD_START_MASTERY);
  const to = tierFor(growTarget(mastery));
  const text = from === to ? `Still ${TIER_LABEL[to].toLowerCase()}` : `${TIER_LABEL[from]} to ${TIER_LABEL[to].toLowerCase()}`;
  return { from, to, text };
}

/** The next steps Grow offers: the visitor's own quiz (until they have
 *  taken one); back to the tutor and another go (when theirs did not lift it
 *  a tier); or none. */
export type GrowAction = 'your-turn' | 'ask-tutor' | 'try-again';

export interface GrowFoot {
  /** "Eigenvalues, now learning". */
  title: string;
  /** Where the numbers come from, and the numbers. */
  detail: string;
  actions: readonly GrowAction[];
}

/** The words at the graph's foot at Grow. */
export function growFoot(mastery: number): GrowFoot {
  const kind = growCase(mastery);
  const after = growTarget(mastery);
  const moved = kind === 'recording' || kind === 'gained';
  const numbers = `${pct(THREAD_START_MASTERY)} to ${pct(after)}`;
  return {
    title: `${THREAD_CONCEPT}, ${moved ? 'now' : 'still'} ${tierWord(after)}`,
    detail: kind === 'recording' ? `Replayed from a recorded quiz: ${numbers}.` : `From your quiz: ${numbers}.`,
    actions: kind === 'recording' ? ['your-turn'] : moved ? [] : ['ask-tutor', 'try-again'],
  };
}

/** The graph's one-sentence text alternative. */
export function graphSummary(view: 'semester' | 'course' | 'neighbourhood', shown: number): string {
  const where =
    view === 'semester'
      ? 'The knowledge graph of a sample semester, three courses'
      : view === 'course'
        ? `The knowledge graph of ${THREAD_COURSE_CODE} in a sample semester`
        : `${THREAD_CONCEPT} and its neighbours on the knowledge graph of ${THREAD_COURSE_CODE}`;
  return `${where}, colored by mastery; ${THREAD_CONCEPT} is ${tierWord(shown)}, at ${pct(shown)}.`;
}

/** Days to Exam 2 on each step's day: Monday's map, Wednesday's tutor,
 *  Saturday's quiz and the map it moves (the exam is the Tuesday after).
 *  The study guide under the stage (./guide, "Exam 2 in 3 days") is the same
 *  Saturday's, written after the quiz. */
export const STAKE_DAYS = { map: 8, ask: 6, check: 3, grow: 3 } as const;

/** Under the stage: what the visitor is looking at, true of every view (the
 *  graph, the tutor's recording, the quiz). */
export const SCOPE_LINE = 'Sample data. Yours is built from your own files.';
