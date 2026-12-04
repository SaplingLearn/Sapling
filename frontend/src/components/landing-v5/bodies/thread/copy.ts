/**
 * The Thread body's words, and its shared measures (bodies/thread/Body).
 *
 * Every sentence says what the component beside it does. The chapters are
 * the loop's own words (Map, Ask, Check). The map's sentence follows the
 * thread concept: once the quiz further down is submitted, it says where the
 * quiz left Eigenvalues, as the graph itself does. A tier mid-sentence is a
 * word in the sentence ("is struggling"); a tier that leads a line is
 * capitalised ("Struggling, 42%"). "Sample" is said once, under the map. The
 * page says "map" for the graph everywhere it speaks in its own words.
 */
import { TIER_LABEL, tierFor, type MasteryTier } from '@/lib/graph/nodeStyle';
import { THREAD_OPENING } from '@/lib/landing/bodies/thread/quiz';
import { THREAD_CONCEPT } from '@/lib/landing/thread';

/**
 * The page's one vertical line after the act: a chapter's copy in the 5fr
 * column, its frame from the 7fr line, so the map, the tutor, the quiz, the
 * study guide and the answers all start at one x (664 at 1440 wide).
 */
export const SPINE = 'grid lg:grid-cols-[5fr_7fr] lg:gap-x-16';

/** The chapters' air, top and bottom: closer than the kit's section air, so
 *  Map, Ask and Check read as one sequence (about 160 px between frames at
 *  1440×900, against the kit's 216). Literal classes, so Tailwind sees each. */
export const CHAPTER_Y = 'pt-[clamp(56px,_9vh,_112px)] pb-[clamp(56px,_9vh,_112px)]';

/** The page's one display step under D3 (the kit's D1 and D3 are the
 *  others): a chapter's number, the payoff's line and the coda's names, so
 *  the display face speaks at three sizes, never more. */
export const MARK = 'font-display text-[length:clamp(1.375rem,_1.9vw,_1.75rem)] font-semibold leading-[1.2] tracking-[-0.01em]';

/** The loop's ground: one solid band of the app's own moss under the three
 *  chapters (moss-100, a clear step under the frames' paper), so their
 *  frames stand off it, and the loop has an edge where the act hands off
 *  and another where the coda starts.
 *
 *  With motion, it rises over the act's empty tail: once the title card has
 *  gone, the act's pinned stage keeps its caption ground (the lower ~40%,
 *  blank) while the pin ends and as it scrolls away. Pulled up by part of
 *  that, the band's edge comes up the window as the title card fades (from
 *  ~0.9 of the pin: 12svh of a phone's 120svh pin, 17vh of 170vh from md),
 *  never over the card while it is held, and the first chapter arrives that
 *  much sooner. Its own layer (z 2) over the act's (z 1). Clipped
 *  sideways, so the frames that run off the window's right edge (LOOP_BLEED)
 *  never scroll the page sideways. Reduced motion has no pin and no tail. */
export const BAND = 'relative z-[2] overflow-x-clip border-y border-moss-200 bg-moss-100 motion-safe:-mt-[12svh] motion-safe:md:-mt-[17vh]';

/** A frame's lit edge: a crisp moss hairline and a lift off the ground
 *  (solid, no glow), for every frame on the page that can be used or read. */
export const FRAME_EDGE = 'border-moss-200 shadow-md';

/** Wide, a loop frame runs off the window's right edge (the page's measure
 *  is 1240 px; past it, half the spare width, plus the gutter), so the app
 *  is cropped by the window, not boxed beside the copy. The copy keeps the
 *  page's one left edge. */
export const LOOP_BLEED = `${FRAME_EDGE} lg:-mr-[calc(max(0px,_(100vw_-_1240px)/2)_+_max(4.2vw,_22px))] lg:rounded-r-none lg:border-r-0`;

/** A frame on a phone runs the width of the screen: the app at the phone's
 *  own width, its content level with the page's 22 px gutter. */
export const FULL_BLEED = 'max-sm:-mx-[max(4.2vw,_22px)] max-sm:rounded-none max-sm:border-x-0';

/** The exam the sample semester is studying for: the study guide further
 *  down (kit/GuideStrip) counts down to the same day. */
const EXAM = 'Exam 2 is in 3 days';

export const CHAPTERS = {
  map: {
    id: 'map',
    n: 1,
    label: 'Map',
    // What the frame shows: one red, ringed concept among green. It rhymes
    // with Check's statement; the sentence carries the stakes.
    statement: 'The map shows the weak spot.',
  },
  ask: {
    id: 'ask',
    n: 2,
    label: 'Ask',
    statement: 'It asks before it tells.',
    // The tutor searches the student's own course files before it explains
    // (backend agents/chat_tutor: search_course_materials).
    sentence: 'Stuck after the lecture, you work it through with a tutor that reads your own materials.',
  },
  check: {
    id: 'check',
    n: 3,
    label: 'Check',
    // True whichever way the quiz goes: two or three right take Eigenvalues
    // into learning; fewer leave it struggling, a few points lower.
    statement: 'The map follows your answers.',
    // Adaptive mode sets the mix by the concept's mastery when the quiz
    // opens (lib/landing/quizModel difficultyMix); mastery moves on submit.
    // "Shows the result", not "moves": a quiz that holds the tier leaves the
    // map's colour as it was.
    sentence: `Three questions at ${THREAD_CONCEPT}’ level; submit them and your map shows the result.`,
  },
} as const;

/** Under the map: the one place the page says it is a sample. */
export const SCOPE_LINE = 'A sample semester. Yours is built from your own files.';

const pct = (v: number) => `${Math.round(v * 100)}%`;
const word = (tier: MasteryTier) => TIER_LABEL[tier].toLowerCase();

/** The map's sentence with the thread concept at `mastery`: where the sample
 *  semester has it, or where the quiz left it. */
export function mapSentence(mastery: number): string {
  if (mastery === THREAD_OPENING) return `${EXAM}, and ${THREAD_CONCEPT} is still ${word(tierFor(mastery))}.`;
  return `${EXAM}, and after your quiz ${THREAD_CONCEPT} is ${word(tierFor(mastery))}, at ${pct(mastery)}.`;
}

/** The longest the map's sentence can be (the widest tier word, at 100%):
 *  it holds the sentence's room from a pseudo-element, never text on the
 *  page, so no line is added above the reader when the quiz changes it. */
export const MAP_SENTENCE_ROOM = `${EXAM}, and after your quiz ${THREAD_CONCEPT} is ${word('struggling')}, at 100%.`;

/** The map beside the quiz before it is submitted: where the concept
 *  stands ("Struggling, 42%"). */
export function standingLine(mastery: number): { tier: MasteryTier; text: string } {
  const tier = tierFor(mastery);
  return { tier, text: `${TIER_LABEL[tier]}, ${pct(mastery)}` };
}

/** The map beside the quiz, once it is submitted: from which tier to which,
 *  or, when the tier holds, by how much. Sentence case. */
export function payoffLine(before: number, after: number): { from: MasteryTier; to: MasteryTier; text: string } {
  const from = tierFor(before);
  const to = tierFor(after);
  const text = from === to ? `Still ${word(to)}, ${pct(before)} to ${pct(after)}` : `${TIER_LABEL[from]} to ${word(to)}`;
  return { from, to, text };
}

/** The quiet way back up to the map, once the quiz has moved it: "map",
 *  as every statement on the page says it. */
export const BACK_TO_MAP = 'Back to your map';

/** The ending closes the thread: the reader's own Eigenvalues, found before
 *  the exam finds it. */
export const ENDING = 'Find yours before the exam does.';
