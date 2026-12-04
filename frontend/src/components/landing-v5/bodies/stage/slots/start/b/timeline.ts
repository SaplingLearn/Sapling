/**
 * The three steps' timelines, as pure functions of the time since a step
 * began playing (ms). A piece renders the state at `t`; `EVENTS` lists the
 * moments its picture changes, so the clock wakes only then (no frame
 * loop). `t < 0` is before the step plays; `Infinity` is its end state (a
 * step finished, skipped, or shown under reduced motion).
 */
import { START_FILES, type StartFile } from '@/lib/landing/slots/start-b/upload';

export type Phase = 'idle' | 'play' | 'done';

/** The steps, in order, with the words each says (at most eight). */
export const STEPS = [
  { key: 'upload', words: 'Upload your syllabus and notes.' },
  { key: 'read', words: 'Sapling reads them.' },
  { key: 'map', words: 'Your map appears.' },
] as const;

export type StepKey = (typeof STEPS)[number]['key'];

/* Upload: files dragged over the drop area, then dropped; the rows land in
   the list. */
export const DRAG_AT = 250;
export const DROP_AT = 1050;

export function uploadAt(t: number): { dragging: boolean; dropped: boolean } {
  return { dragging: t >= DRAG_AT && t < DROP_AT, dropped: t >= DROP_AT };
}

/* Read: all three files upload at once (the modal's Start upload), each
   row stepping through its stream's lines at its own pace, the small notes
   first and the syllabus, the longest read, last. */
const LINE_MS = [430, 370, 390] as const;
/** After its last line, a row settles as processed. */
const SETTLE_MS = 160;

const doneAt = (i: number) => START_FILES[i].progress.length * LINE_MS[i] + SETTLE_MS;

export interface RowState {
  status: 'pending' | 'uploading' | 'processed';
  progress?: string;
  summary?: string;
  conceptNames?: string[];
  category?: StartFile['category'];
}

export function rowAt(i: number, t: number): RowState {
  const file = START_FILES[i];
  if (t < 0) return { status: 'pending' };
  if (t >= doneAt(i)) return { status: 'processed', summary: file.summary, conceptNames: [...file.concepts], category: file.category };
  const line = Math.min(file.progress.length - 1, Math.floor(t / LINE_MS[i]));
  return { status: 'uploading', progress: file.progress[line] };
}

/** How long each step plays (its progress rule fills over it). The read
 *  ends a beat after its last row; the map once its links are in. */
export const STEP_MS: Record<StepKey, number> = {
  upload: DROP_AT + 600,
  read: Math.max(...START_FILES.map((_, i) => doneAt(i))) + 340,
  map: 1300,
};

/** The moments each step's picture changes. */
export const EVENTS: Record<StepKey, readonly number[]> = {
  upload: [DRAG_AT, DROP_AT],
  read: START_FILES.flatMap((f, i) => [...f.progress.map((_, k) => k * LINE_MS[i]), doneAt(i)]).sort((a, b) => a - b),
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
