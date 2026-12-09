/**
 * The Tutor card's recording (./TutorRecording) as shots in time
 * (../recording/reel): the Tutor screen stays put, as the app's does, and
 * the conversation moves under it, its log easing to its end as the app's
 * does. Every shot holds where it is (`to: null`); its acts are the
 * student's and the tutor's:
 *
 *   - the student types a question into the composer and presses Send (a
 *     real click on the composer's own button);
 *   - "Thinking…", then the search of the student's files ("Searching your
 *     course files", then "Searched your course files · 1 file"), opened to
 *     show the file it found (a click on the trail's own row);
 *   - the reply streams in from the slides and ends on a question;
 *   - the student types the answer and sends it; the tutor follows up.
 *
 * Pure, so the timing is tested without a page.
 */
import { reelOf, type Shot } from '../recording/reel';

/** How long typing takes, and the pause between keystrokes (ms). */
export const TYPE_MS = { question: 1100, answer: 1250 } as const;
export const TYPE_TICK_MS = 45;
/** How long each reply takes to stream in, and how often a chunk lands (ms). */
export const REPLY_MS = { reply: 1900, followUp: 1500 } as const;
export const STREAM_TICK_MS = 70;

/** The recording's own steps (TutorRecording's `onAct`). */
export const TUTOR_ACTS = {
  typeQuestion: 'type-question',
  search: 'search',
  found: 'found',
  source: 'source',
  reply: 'reply',
  typeAnswer: 'type-answer',
  followUp: 'follow-up',
} as const;

/** The composer's Send, clicked as the student presses it. */
export const SEND = 'tutor-send';
/** The search's row in the activity trail: clicked open on the file. */
export const SOURCE_ROW = '[data-testid="tutor-activity-row-search"] > button';

const hold = (seconds: number, acts?: Shot['acts']): Shot => ({ to: null, move: 0, hold: seconds, acts });

/** About 14 seconds. */
export const TUTOR_SHOTS: readonly Shot[] = [
  // The chat as it stands: the opening exchange, the composer empty.
  hold(0.7),
  hold(1.4, [{ at: 0, call: TUTOR_ACTS.typeQuestion }]),
  // Sent: the question rises out of the composer and "Thinking…" shows.
  hold(0.55, [{ at: 0, click: SEND }]),
  hold(0.9, [{ at: 0, call: TUTOR_ACTS.search }]),
  // Found: the row opens on the file, and the reply streams in under it.
  hold(2.75, [
    { at: 0, call: TUTOR_ACTS.found },
    { at: 0.4, call: TUTOR_ACTS.source },
    { at: 0.7, call: TUTOR_ACTS.reply },
  ]),
  // Time to read the question it ends on.
  hold(1.3),
  hold(1.55, [{ at: 0, call: TUTOR_ACTS.typeAnswer }]),
  hold(0.7, [{ at: 0, click: SEND }]),
  hold(1.8, [{ at: 0, call: TUTOR_ACTS.followUp }]),
  // The follow-up's question, read before the fade.
  hold(1.7),
];

export const TUTOR_REEL = reelOf(TUTOR_SHOTS);
