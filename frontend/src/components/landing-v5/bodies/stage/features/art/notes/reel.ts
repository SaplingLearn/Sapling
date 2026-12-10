/**
 * The Notes card's recording (./NotesRecording), as shots in time: what a
 * student does in the Notetaker with the Lecture 14 note.
 *
 *  1. The note is open and empty: its title, its course, nothing linked.
 *  2. The note is typed, a word at a time; the footer says the edits are
 *     unsaved, then saving, then saved, and counts the words.
 *  3. Extract concepts: the button says it is extracting, then Eigenvalues,
 *     Determinants and Null space are linked one by one, each with its tier.
 *  4. Summarize note: the summary is written under the actions.
 *  5. The page goes down to the summary, and Generate quiz (open now that
 *     the note has concepts) starts building a quiz on it.
 *
 * `click` acts press the Notetaker's own buttons (their data-testids);
 * `call` acts are the steps the recording does itself, named in
 * NOTES_ACT. Pure, so the timing is tested without a page.
 */
import { NOTE_CONCEPTS, NOTE_WORDS } from '@/lib/landing/features/notes';
import { reelOf, type Act, type Shot } from '../recording/reel';

/** The steps the recording does itself (NotesRecording's `onAct`). */
export const NOTES_ACT = {
  /** The next word of the note is typed. */
  word: 'word',
  /** The autosave sends the note. */
  saving: 'saving',
  /** The autosave is done. */
  saved: 'saved',
  /** Extract concepts links its next concept. */
  concept: 'concept',
  /** Summarize note's summary comes back. */
  summary: 'summary',
} as const;

/** The Notetaker's buttons the recording presses. */
export const NOTES_BUTTON = {
  extract: 'note-extract',
  summarize: 'note-summarize',
  quiz: 'note-generate-quiz',
} as const;

/** The detail rail's cards (NoteDetail): Linked concepts, then the
 *  Sapling actions. */
const linked = 'aside > .card';
const actions = 'aside > .card:has([data-testid="note-summarize"])';

/** Seconds the typing takes, from its first word to its last. */
export const TYPING = 3.2;
const TYPE_FROM = 0.2;

const typing: Act[] = NOTE_WORDS.map((_, i) => ({
  at: TYPE_FROM + (TYPING * i) / Math.max(1, NOTE_WORDS.length - 1),
  call: NOTES_ACT.word,
}));

/** About 14 seconds, both fades in. */
export const NOTES_SHOTS: readonly Shot[] = [
  { to: null, move: 0, hold: 0.7 },
  {
    to: null,
    move: 0,
    hold: TYPE_FROM + TYPING + 0.9,
    acts: [...typing, { at: TYPE_FROM + TYPING + 0.2, call: NOTES_ACT.saving }, { at: TYPE_FROM + TYPING + 0.7, call: NOTES_ACT.saved }],
  },
  {
    to: linked,
    move: 0.9,
    hold: 2.7,
    acts: [{ at: 0.4, click: NOTES_BUTTON.extract }, ...NOTE_CONCEPTS.map((_, i) => ({ at: 1.3 + i * 0.3, call: NOTES_ACT.concept }))],
  },
  {
    to: actions,
    move: 0.8,
    hold: 2.2,
    acts: [
      { at: 0.3, click: NOTES_BUTTON.summarize },
      { at: 1.2, call: NOTES_ACT.summary },
    ],
  },
  { to: null, move: 0, hold: 1.9, acts: [{ at: 0.4, click: NOTES_BUTTON.quiz }] },
];

export const NOTES_REEL = reelOf(NOTES_SHOTS);
