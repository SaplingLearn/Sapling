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
import { THREAD_CONCEPT, THREAD_CONCEPT_ID, THREAD_COURSE_CODE, THREAD_COURSE_ID, THREAD_START_MASTERY } from '@/lib/landing/thread';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { masteryAfterSubmit } from './bkt';

const pct = (v: number) => `${Math.round(v * 100)}%`;
/** A tier in running text: sentence case ("struggling"). */
export const tierWord = (mastery: number) => TIER_LABEL[tierFor(mastery)].toLowerCase();

/** The recorded student's quiz: the two easy questions right, the medium
 *  one missed (a struggling concept's mix: easy, easy, medium). */
export const RECORDED_OUTCOMES: readonly boolean[] = [true, true, false];

/** The recording Grow replays until the visitor has a result of their own:
 *  26% to 47%, struggling to learning, by the app's rule. */
export const RECORDED_RUN = {
  before: THREAD_START_MASTERY,
  after: masteryAfterSubmit(THREAD_START_MASTERY, RECORDED_OUTCOMES),
} as const;

/** The visitor has submitted a quiz (the store has moved; Start again puts
 *  it back, and the recording with it). No three-answer quiz lands back on
 *  26% (stage.test.ts checks every outcome). */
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

/** The rail's lines: what each step does, one short line each. Grow's
 *  result (the recording's, then the visitor's) is the graph's foot and
 *  callout, not the rail's. */
export const STEP_LINES = {
  map: 'See which topics you’re weak on',
  ask: 'The tutor explains, using your notes',
  check: 'Quiz yourself, no hints',
  grow: 'Your map updates with each answer',
  branch: 'Start the topic it leads to',
} as const;

/** The concept Eigenvalues leads to on the sample map (it builds on
 *  Eigenvalues): Branch's answer once Eigenvalues has moved up a tier
 *  (owner, 2026-12-09: a fifth step, what to study next). */
export const NEXT_CONCEPT_ID = `${THREAD_COURSE_ID}:Diagonalization`;
const nextNode = SAMPLE_GRAPH.nodes.find((n) => n.id === NEXT_CONCEPT_ID);
if (!nextNode) throw new Error(`The sample semester has no ${NEXT_CONCEPT_ID}`);
export const NEXT_CONCEPT = nextNode.name;

export interface NextPick {
  /** The concept Branch rings on the graph. */
  id: string;
  /** Eigenvalues moved up a tier: the branch grows out to the next concept
   *  and its card opens. Else the ring stays on Eigenvalues. */
  moved: boolean;
  /** "Next: Diagonalization". */
  title: string;
  /** Why it is next. */
  detail: string;
}

/** What comes after Grow (Branch), honestly: the concept that builds on
 *  Eigenvalues once Eigenvalues has moved up a tier (the recording's run,
 *  or the visitor's quiz that lifted it); else Eigenvalues again, still
 *  first. */
export function nextPick(mastery: number): NextPick {
  const kind = growCase(mastery);
  if (kind === 'recording' || kind === 'gained') {
    return {
      id: NEXT_CONCEPT_ID,
      moved: true,
      title: `Next: ${NEXT_CONCEPT}`,
      detail: `It builds on ${THREAD_CONCEPT}, and you haven’t started it`,
    };
  }
  return {
    id: THREAD_CONCEPT_ID,
    moved: false,
    title: `Next: ${THREAD_CONCEPT} again`,
    detail: `It’s still ${tierWord(growTarget(mastery))}, so it stays first`,
  };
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
    detail: kind === 'recording' ? `A recorded quiz took it from ${numbers}` : `Your quiz took it from ${numbers}`,
    actions: kind === 'recording' ? ['your-turn'] : moved ? [] : ['ask-tutor', 'try-again'],
  };
}

/** Branch's one-sentence text alternative. */
export function nextSummary(mastery: number): string {
  const pick = nextPick(mastery);
  const name = pick.id === NEXT_CONCEPT_ID ? NEXT_CONCEPT : THREAD_CONCEPT;
  return `${THREAD_CONCEPT} and its neighbours on the knowledge graph of ${THREAD_COURSE_CODE}, colored by mastery; ${name} is ringed as the next topic to study.`;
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
