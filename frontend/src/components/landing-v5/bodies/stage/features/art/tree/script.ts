/**
 * The Knowledge tree card's script (TreeRecording): where a student's
 * pointer goes on MA 242's tree, as beats in time, and the reel the card's
 * engine plays (../recording/reel) made from them.
 *
 * Each beat glides the pointer to a spot within `move` seconds and rests
 * there `hold` seconds, clicking once if it says so. Arriving on a concept is
 * the pointer entering it (the graph lights its neighbours and peeks its
 * card, as hovering does in the app); setting off again is the pointer
 * leaving it. A beat may also land Saturday's quiz (`result`).
 *
 * The story: the pointer goes to Eigenvalues, struggling, and the graph
 * lights what it builds on and what builds on it; a click opens its card
 * (26%, its first quiz, Wednesday's tutor session); the pointer reads the
 * quizzes and presses Quiz; the quiz lands, and Eigenvalues turns from
 * struggling to learning on the tree and in its card (47%, the new quiz on
 * top); the card is closed, and the pointer rests on Diagonalization, which
 * Eigenvalues leads to: what to study next.
 *
 * Pure, so the timing is tested without a page.
 */
import { THREAD_CONCEPT_ID } from '@/lib/landing/thread';
import { TREE_NEXT_ID } from '@/lib/landing/features/tree';
import { reelOf, type Act, type Shot } from '../recording/reel';

export type Spot =
  /** Where the pointer rests between takes: open paper under the tree. */
  | { kind: 'rest' }
  /** A concept's node on the tree. */
  | { kind: 'node'; id: string }
  /** The open card's recent quizzes. */
  | { kind: 'quizzes' }
  /** One of the open card's study actions (`tree-node-action-<key>`). */
  | { kind: 'action'; key: 'quiz' }
  /** The open card's mastery bar. */
  | { kind: 'mastery' }
  /** The open card's close button. */
  | { kind: 'close' };

export interface Beat {
  to: Spot;
  /** Seconds the glide takes. */
  move: number;
  /** Seconds at rest once there. */
  hold: number;
  /** A click, this many seconds into the hold. */
  click?: number;
  /** Saturday's quiz lands, this many seconds into the hold. */
  result?: number;
  /** As the pointer sets off, the tree glides left to make room for the
   *  card beside the beat's concept, keeping its far side in view (`in`)
   *  or letting it slip out (`past`), or back to the middle (`out`). */
  pan?: 'in' | 'past' | 'out';
}

const REST: Spot = { kind: 'rest' };

/** About 13 seconds. The tree is read first; the card holds long enough to
 *  read its head and quizzes; the change holds long enough to be seen on the
 *  tree and in the card; the next concept's card is read at the end. */
export const BEATS: readonly Beat[] = [
  { to: REST, move: 0, hold: 0.9 },
  { to: { kind: 'node', id: THREAD_CONCEPT_ID }, move: 1.0, hold: 1.25, click: 0.85, pan: 'in' },
  { to: { kind: 'quizzes' }, move: 0.6, hold: 1.1 },
  { to: { kind: 'action', key: 'quiz' }, move: 0.55, hold: 0.55, click: 0.25 },
  { to: { kind: 'mastery' }, move: 0.55, hold: 2.0, result: 0.05 },
  { to: { kind: 'close' }, move: 0.6, hold: 0.45, click: 0.2 },
  { to: { kind: 'node', id: TREE_NEXT_ID }, move: 0.9, hold: 1.5, pan: 'past' },
  { to: REST, move: 0.9, hold: 0.4, pan: 'out' },
];

/** Spots the pointer enters and leaves (the app answers both). */
export const hoverable = (s: Spot) => s.kind === 'node';

/** The engine's named steps: `go` sets off for a beat, `land` arrives on a
 *  hoverable spot, `leave` sets off from one, `click` presses, `result`
 *  lands the quiz. Each carries its beat's index. */
export type TreeStep = { kind: 'go' | 'land' | 'leave' | 'click'; beat: number } | { kind: 'result' };

export const stepName = (s: TreeStep) => (s.kind === 'result' ? 'result' : `${s.kind}:${s.beat}`);

export function parseStep(name: string): TreeStep | null {
  if (name === 'result') return { kind: 'result' };
  const [kind, beat] = name.split(':');
  const i = Number(beat);
  if (!Number.isInteger(i) || i < 0 || i >= BEATS.length) return null;
  return kind === 'go' || kind === 'land' || kind === 'leave' || kind === 'click' ? { kind, beat: i } : null;
}

/** One shot per beat: nothing scrolls (the tree fills the window); the
 *  pointer's glide is the beat's `go`, then its landing, click and result. */
function shotOf(b: Beat, i: number): Shot {
  const acts: Act[] = [];
  const before = BEATS[i - 1];
  if (before && b.move > 0 && hoverable(before.to)) acts.push({ at: 0, call: stepName({ kind: 'leave', beat: i - 1 }) });
  if (b.move > 0) acts.push({ at: 0, call: stepName({ kind: 'go', beat: i }) });
  if (hoverable(b.to)) acts.push({ at: b.move, call: stepName({ kind: 'land', beat: i }) });
  if (b.click !== undefined) acts.push({ at: b.move + b.click, call: stepName({ kind: 'click', beat: i }) });
  if (b.result !== undefined) acts.push({ at: b.move + b.result, call: stepName({ kind: 'result' }) });
  return { to: null, move: 0, hold: b.move + b.hold, acts };
}

export const TREE_SHOTS: readonly Shot[] = BEATS.map(shotOf);
export const TREE_REEL = reelOf(TREE_SHOTS);

/** A glide's curve: away from rest, under way within a fifth of its time,
 *  then a long soft landing (the dashboard recording's, reel/script). */
export const GLIDE_EASING = 'cubic-bezier(0.3, 0, 0.15, 1)';
