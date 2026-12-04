/**
 * The three steps' timelines, as pure functions of the time since a step
 * began playing (ms). A piece renders the state at `t`; `EVENTS` lists the
 * moments its picture changes, so the clock wakes only then (no frame
 * loop). `t < 0` is before the step plays; `Infinity` is its end state (a
 * step finished, skipped, or shown under reduced motion).
 *
 * The whole run is about 5.6 s, so (WCAG 2.2.2) the section offers a way
 * to stop it: while it plays its button reads "Skip to the end" and shows
 * every step finished; then it reads "Replay".
 */
import { START_FILE, type StartFile } from '@/lib/landing/slots/start-b/upload';

export type Phase = 'idle' | 'play' | 'done';

/** The steps, in order, with the words each says. */
export const STEPS = [
  { key: 'upload', words: 'Drop in your syllabus.' },
  { key: 'read', words: 'Sapling reads it.' },
  { key: 'map', words: 'Your map appears.' },
] as const;

export type StepKey = (typeof STEPS)[number]['key'];

/* Upload: the file is dragged in over the drop area, which holds its "Drop
   to add files" state while the file sits over it; then it is dropped and
   its row lands in the list, queued. */
export const DRAG_AT = 120;
export const DROP_AT = 800;

export function uploadAt(t: number): { dragging: boolean; dropped: boolean } {
  return { dragging: t >= DRAG_AT && t < DROP_AT, dropped: t >= DROP_AT };
}

/** When each progress line comes up, from the step's start. */
const LINE_AT: readonly number[] = START_FILE.progress.map((_, i) => START_FILE.progress.slice(0, i).reduce((sum, [, ms]) => sum + ms, 0));
/** The row settles as processed once its last line has had its time. */
const DONE_AT = START_FILE.progress.reduce((sum, [, ms]) => sum + ms, 0);

/** The line up at `t` (the last that has come up). */
function lineAt(t: number): number {
  let line = 0;
  LINE_AT.forEach((at, i) => {
    if (at <= t) line = i;
  });
  return line;
}

export interface RowState {
  status: 'pending' | 'uploading' | 'processed';
  progress?: string;
  summary?: string;
  conceptNames?: string[];
  category?: StartFile['category'];
}

export function rowAt(t: number): RowState {
  if (t < 0) return { status: 'pending' };
  if (t >= DONE_AT) return { status: 'processed', summary: START_FILE.summary, conceptNames: [...START_FILE.concepts], category: START_FILE.category };
  return { status: 'uploading', progress: START_FILE.progress[lineAt(t)][0] };
}

/** How long each step plays (its rule fills over it): the upload a beat
 *  after its row lands, the read a beat after done, the map once its
 *  spokes are in. */
export const STEP_MS: Record<StepKey, number> = {
  upload: DROP_AT + 300,
  read: DONE_AT + 160,
  map: 960,
};

/** The moments each step's picture changes. */
export const EVENTS: Record<StepKey, readonly number[]> = {
  upload: [DRAG_AT, DROP_AT],
  read: [...LINE_AT, DONE_AT],
  map: [0],
};

/** The time a piece draws in `phase`, given when its step began. */
export function timeIn(phase: Phase, startedAt: number | null, now: number): number {
  if (phase === 'done') return Infinity;
  if (phase === 'idle' || startedAt === null) return -1;
  return now - startedAt;
}

/** The first event after `t`, or null when the picture is final. */
export function nextEvent(events: readonly number[], t: number): number | null {
  for (const e of events) if (e > t) return e;
  return null;
}
