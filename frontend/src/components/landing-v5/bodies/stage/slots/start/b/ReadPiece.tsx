'use client';

/**
 * Step 2, read: the same row of the upload modal's list (components/
 * DocumentUploadModal), after Start upload. Its one change: the row goes
 * from "processing…" through four of the lines it really shows (the
 * backend stream's, lib/landing/slots/start-b/upload), to "done",
 * with the category the classifier picked, the summary and the first four
 * concepts. The footer counts the upload, then offers Done, as the modal's
 * does. The row's and the footer's largest rooms are held by unseen
 * copies, so the frame never grows.
 */
import { cn } from '@/lib/cn';
import { EVENTS, rowAt } from './timeline';
import { useStepTime } from './useSequence';
import { FileRow, Footer } from './parts';
import { BODY_PAD, GHOST, STACK, useSeeWhenVisible, type PieceProps } from './piece';

/** Each new line, the summary and the concepts arrive with a short fade,
 *  not a cut (the row re-renders them; @starting-style fades them in). */
const ARRIVE = cn(
  '[&_[aria-live]]:[transition:opacity_var(--dur-slow)_var(--ease-out)] [&_[aria-live]]:starting:opacity-0',
  '[&_.chip--accent]:[transition:opacity_var(--dur-slow)_var(--ease-out)] [&_.chip--accent]:starting:opacity-0',
  '[&_.text-text-dim]:[transition:opacity_var(--dur-slow)_var(--ease-out)] [&_.text-text-dim]:starting:opacity-0',
  'motion-reduce:[&_*]:transition-none',
);

export function ReadPiece(props: PieceProps) {
  const { stage, phase, startedAt } = props;
  useSeeWhenVisible(props);
  const t = useStepTime(stage === 'static' ? 'done' : phase, startedAt, EVENTS.read);
  const row = rowAt(t);
  return (
    <div className="flex flex-1 flex-col">
      <div className={cn(BODY_PAD, 'flex-1', STACK, '[&_[data-testid^="upload-modal-file-row"]]:mb-0')}>
        <div className={GHOST}>
          <FileRow state={rowAt(Infinity)} />
        </div>
        <div className={cn('self-start', ARRIVE)}>
          <FileRow key={row.progress ?? row.status} state={row} />
        </div>
      </div>
      {/* The footer's tallest state (uploading: on a narrow frame its
          buttons wrap to a line of their own) holds its room. */}
      <div className={STACK}>
        <div className={GHOST}>
          <Footer files={1} status="uploading" />
        </div>
        <Footer files={1} status={row.status} />
      </div>
    </div>
  );
}
