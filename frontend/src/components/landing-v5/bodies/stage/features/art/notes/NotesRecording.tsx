'use client';

/**
 * The Lecture 14 note in the app's own Notetaker (components/notetaker/
 * NotetakerPanes: the editor with its title, body and save footer, and the
 * detail rail with Linked concepts, Tags, Sapling actions and Note info),
 * played like a screen recording of a student using it (./reel): the note is
 * typed a word at a time and saved, Extract concepts links Eigenvalues,
 * Determinants and Null space with their tiers, Summarize note writes the
 * summary, and Generate quiz starts a quiz on it. Then it fades and starts
 * again.
 *
 * The panes are the page's own, on the sample note (lib/landing/features/
 * notes), the editor above the detail rail so both read at the card's size
 * (the page sets them side by side, beside the notes list, which is left
 * out), and the page scrolls down from one to the other. Every press is a click on the pane's own button, whose
 * handler here does what the page's does minus the request: the button says
 * it is busy, and the answer arrives on the reel's next act. Nothing leaves
 * the page and nothing is written to this device.
 */
import { useCallback, useReducer, useSyncExternalStore } from 'react';
import { NoteDetail, NoteEditor } from '@/components/notetaker/NotetakerPanes';
import { cn } from '@/lib/cn';
import { NOTE_COURSE } from '@/lib/landing/features/notes';
import { ONE_PALETTE } from '../../../ready/GuideLayer';
import { RecordingWindow } from '../recording/RecordingWindow';
import { useCardRecording } from '../recording/useCardRecording';
import { NOTES_REEL } from './reel';
import { done, fresh, noteOf, step } from './take';

export const NOTES_LABEL =
  'A recording of a lecture note on eigenvalues in Sapling: the note is typed, Extract concepts links Eigenvalues, Determinants and Null space with how well each is known, and a summary and a quiz are made from it.';

/** The page's scale in the card's window. */
const SCALE = '[zoom:0.6] sm:[zoom:0.72]';

/** A linked concept's row opens out as it is linked, from no height, so the
 *  cards under it slide down instead of jumping. */
const CONCEPTS_ARRIVE =
  '[&_[data-testid=note-concept]]:overflow-clip [&_[data-testid=note-concept]]:min-h-0 [&_[data-testid=note-concept]]:[transition:height_380ms_var(--ease-out),padding_380ms_var(--ease-out),opacity_300ms_var(--ease-out)] [&_[data-testid=note-concept]]:starting:h-0 [&_[data-testid=note-concept]]:starting:py-0 [&_[data-testid=note-concept]]:starting:opacity-0';
/** The summary opens out under the actions as it comes back. */
const SUMMARY_ARRIVES =
  '[&_[data-testid=note-summary]]:overflow-clip [&_[data-testid=note-summary]]:[transition:height_440ms_var(--ease-out),padding_440ms_var(--ease-out),margin_440ms_var(--ease-out),opacity_360ms_var(--ease-out)] [&_[data-testid=note-summary]]:starting:h-0 [&_[data-testid=note-summary]]:starting:py-0 [&_[data-testid=note-summary]]:starting:mt-0 [&_[data-testid=note-summary]]:starting:opacity-0';

/** The editor's body at the height a short note needs, not the page's
 *  320 px, so the save footer and the first card under it are in view
 *  while the note is typed. */
const SHORT_BODY = '[&_textarea]:min-h-56';

/** The action under way keeps the look of the button the student pressed
 *  (the ghost button's hover fill, its label in the text colour), so the
 *  press reads in the recording: on the page the pointer is still on it. */
const PRESSED =
  '[&[data-busy=extract]_[data-testid=note-extract]]:bg-bg-soft! [&[data-busy=extract]_[data-testid=note-extract]]:text-text! [&[data-busy=summarize]_[data-testid=note-summarize]]:bg-bg-soft! [&[data-busy=summarize]_[data-testid=note-summarize]]:text-text! [&[data-busy=quiz]_[data-testid=note-generate-quiz]]:bg-bg-soft! [&[data-busy=quiz]_[data-testid=note-generate-quiz]]:text-text!';

/** Whether the visitor asks for reduced motion (then the recording is a
 *  still of its last frame). */
const motionQuery = '(prefers-reduced-motion: reduce)';
const watchMotion = (onChange: () => void) => {
  const q = window.matchMedia(motionQuery);
  q.addEventListener('change', onChange);
  return () => q.removeEventListener('change', onChange);
};
const reducedNow = () => window.matchMedia(motionQuery).matches;
const reducedOnServer = () => false;

const still = () => {};

export function NotesRecording({ playing }: { playing: boolean }) {
  const [take, dispatch] = useReducer(step, null, () => fresh(new Date()));
  const onAct = useCallback((name: string) => dispatch({ kind: 'act', name, at: new Date() }), []);
  const onRestart = useCallback(() => dispatch({ kind: 'restart', at: new Date() }), []);
  const rec = useCardRecording({ reel: NOTES_REEL, playing, onAct, onRestart });
  // Under reduced motion the recording never plays: it stands at its last
  // frame, the note written, linked and summarized.
  const reduced = useSyncExternalStore(watchMotion, reducedNow, reducedOnServer);
  const shown = reduced ? done(take.savedAt) : take;
  const note = noteOf(shown);
  const press = (action: string) => () => dispatch({ kind: 'press', action });

  return (
    <RecordingWindow
      label={NOTES_LABEL}
      scale={SCALE}
      windowRef={rec.windowRef}
      pageRef={rec.pageRef}
      className="px-0"
      pageClassName={cn(CONCEPTS_ARRIVE, SUMMARY_ARRIVES, SHORT_BODY)}
      style={ONE_PALETTE}
    >
      <div key={rec.take} data-busy={shown.busy ?? undefined} className={cn('flex flex-col gap-4 bg-bg p-5 pb-16', PRESSED)}>
        <NoteEditor note={note} onChange={still} saveStatus={shown.save} onRetrySave={still} fullscreen={false} onToggleFullscreen={still} />
        <NoteDetail
          note={note}
          course={NOTE_COURSE}
          busy={shown.busy}
          onSummarize={press('summarize')}
          onExtract={press('extract')}
          onGenerateQuiz={press('quiz')}
          onSendToTutor={press('tutor')}
          onOpenConceptPicker={still}
          onUnlinkConcept={still}
          onAddTag={still}
          onRemoveTag={still}
          onDelete={still}
        />
      </div>
    </RecordingWindow>
  );
}
