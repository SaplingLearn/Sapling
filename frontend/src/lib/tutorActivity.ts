// The Tutor's activity trail (docs/design/tutor-activity-trail.md): what the
// tutor did while it answered — checked today's plan, remembered a past
// mix-up, read the course description and passages (or could not reach them),
// checked the student's mastery, checked their answer, searched their files,
// looked up related concepts, decided what to make and made it, thought — as
// quiet rows above its reply. The server builds every row (backend/services/tutor_activity.py;
// labels from a fixed table, never model text); this is its wire shape and the
// stream's `tool` event handler (lib/api.ts spreads it in, so api.ts stays
// under its size ceiling).
//
// - `tool` event: one row, sent when it starts (`status: "running"`) and again
//   when it ends (`"done"`, same `id`: it replaces the running one).
// - `done.activity` / a JSON turn's `activity`: the finished trail, as saved
//   with the reply; a session's messages read carries it on each reply too.
import type { StreamEventHandler } from '@/lib/api';

/** Something a row expands to. A `material` is one of the student's own
 *  documents (it opens beside the chat); a `source` is class material that is
 *  not theirs (named, never opened); a `concept` is one the tutor looked at,
 *  with the student's level on it ("Developing", the backend's words from
 *  lib/levels' cuts; a trail stored before them says "42%", shown as it is;
 *  never opened); an `artifact` is
 *  what the turn made. */
export type TutorActivityItem =
  | { kind: 'material'; id: string; name: string; detail: string | null }
  | { kind: 'source'; name: string; detail: string | null }
  | { kind: 'concept'; name: string; detail: string | null }
  | { kind: 'artifact'; id: string; artifact_kind: string; name: string }
  /** A screenshot the turn looked at (backend services/tutor_screenshots.py). */
  | { kind: 'screenshot'; id: string; name: string; detail: string | null };

export type TutorActivityKind =
  | 'plan' | 'mistake' | 'course' | 'passages' | 'files' | 'image' | 'mastery' | 'answer' | 'artifact'
  | 'thinking';

export interface TutorActivityRow {
  id: string;
  kind: TutorActivityKind;
  status: 'running' | 'done';
  /** The plain label ("Read your course files", "Thought for 4s"). */
  label: string;
  /** How many came back, and the muted words for it ("3 passages", "No results"). */
  count: number | null;
  detail: string | null;
  items: TutorActivityItem[];
  /** The model's reasoning (`thinking` rows only; "" when it may not be shown). */
  text?: string;
  /** While a `thinking` row runs: the last line of its reasoning so far ("" while it may not be shown). */
  latest?: string;
}

/** The handler a streamed turn's `tool` events reach. */
export interface TutorActivityHandlers {
  onTool?: (row: TutorActivityRow) => void;
}

/** A turn's answer (`done.data` / the JSON body): its trail, present only when it has rows. */
export interface WithTutorActivity {
  activity?: TutorActivityRow[];
}

export const TUTOR_ACTIVITY_EVENT_HANDLERS: [string, StreamEventHandler][] = [
  ['tool', (ev, _p, h) => h.onTool?.(ev.data as unknown as TutorActivityRow)],
];

/** `rows` with `row` in it: a row already there (its running form) is replaced in place. */
export function withActivityRow(rows: readonly TutorActivityRow[], row: TutorActivityRow): TutorActivityRow[] {
  const at = rows.findIndex((r) => r.id === row.id);
  return at < 0 ? [...rows, row] : rows.map((r, i) => (i === at ? row : r));
}

/** A row can be opened: it has items, or reasoning to read. */
export function expandable(row: TutorActivityRow): boolean {
  return row.status === 'done' && (row.items.length > 0 || !!row.text);
}
