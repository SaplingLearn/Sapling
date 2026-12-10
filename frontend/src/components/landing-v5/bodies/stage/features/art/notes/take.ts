/**
 * The Notes recording's own state through one take (./NotesRecording): how
 * much of the note is typed, what the autosave footer says, which Sapling
 * action is busy, how many concepts are linked and whether the summary is
 * back. The reel's acts and the panes' own button handlers move it; `noteOf`
 * is the note the panes are handed. Pure, so a take is tested without a page.
 */
import type { Note } from '@/components/notetaker/NotetakerPanes';
import { NOTE_CONCEPTS, NOTE_START, NOTE_SUMMARY, NOTE_WORDS } from '@/lib/landing/features/notes';
import type { AutosaveStatus } from '@/lib/notes/useNoteAutosave';
import { NOTES_ACT } from './reel';

export interface Take {
  words: number;
  save: AutosaveStatus;
  savedAt: Date;
  /** The Sapling action under way (NoteDetail's `busy`). */
  busy: string | null;
  concepts: number;
  summary: string | null;
}

export type Step =
  /** One of the reel's `call` acts (NOTES_ACT). */
  | { kind: 'act'; name: string; at: Date }
  /** A Sapling action's button was pressed. */
  | { kind: 'press'; action: string }
  | { kind: 'restart'; at: Date };

/** The note open and empty, before the take. */
export const fresh = (at: Date): Take => ({ words: 0, save: 'saved', savedAt: at, busy: null, concepts: 0, summary: null });

/** Everything done: typed, saved, linked and summarized (the still, under
 *  reduced motion). */
export const done = (at: Date): Take => ({
  words: NOTE_WORDS.length,
  save: 'saved',
  savedAt: at,
  busy: null,
  concepts: NOTE_CONCEPTS.length,
  summary: NOTE_SUMMARY,
});

function act(take: Take, name: string, at: Date): Take {
  switch (name) {
    case NOTES_ACT.word:
      return { ...take, words: Math.min(NOTE_WORDS.length, take.words + 1), save: 'unsaved' };
    case NOTES_ACT.saving:
      return { ...take, save: 'saving' };
    case NOTES_ACT.saved:
      return { ...take, save: 'saved', savedAt: at };
    case NOTES_ACT.concept:
      return { ...take, busy: null, concepts: Math.min(NOTE_CONCEPTS.length, take.concepts + 1) };
    case NOTES_ACT.summary:
      return { ...take, busy: null, summary: NOTE_SUMMARY };
    default:
      return take;
  }
}

export function step(take: Take, s: Step): Take {
  if (s.kind === 'restart') return fresh(s.at);
  // As on the page, one action at a time: the buttons are off while one runs.
  if (s.kind === 'press') return take.busy ? take : { ...take, busy: s.action };
  return act(take, s.name, s.at);
}

/** The note as the panes are handed it at this point of the take. */
export function noteOf(take: Take): Note {
  return {
    ...NOTE_START,
    body: NOTE_WORDS.slice(0, take.words).join(''),
    updatedAt: take.savedAt,
    linkedConcepts: NOTE_CONCEPTS.slice(0, take.concepts),
    lastSummary: take.summary,
  };
}
