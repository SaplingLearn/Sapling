'use client';

/**
 * Step 1, upload: the upload modal's own drop area and list (components/
 * DocumentUploadModal), inline. Its one change: the syllabus is dragged in
 * (the file itself, as the system draws a dragged file: its icon and name,
 * not app chrome) and held over the drop area, which shows its own "Drop to
 * add files" state; then it is dropped and its row lands in the list,
 * queued for MA 242. No footer here: the next step carries the modal's.
 * The row's room is held by an unseen copy, so nothing moves but the row.
 *
 * On a wide window the three steps' frames are one height; the drop area
 * takes the room this one has spare, as a large drop target.
 */
import { UploadDropArea } from '@/components/DocumentUploadModal';
import { Icon } from '@/components/Icon';
import { START_FILE } from '@/lib/landing/slots/start-b/upload';
import { cn } from '@/lib/cn';
import { EVENTS, uploadAt } from './timeline';
import { useStepTime } from './useSequence';
import { FileRow } from './parts';
import { BODY_PAD, GHOST, STACK, useSeeWhenVisible, type PieceProps } from './piece';

const noop = () => {};

/** The row drops in from the drop area above it. */
const LAND = '[transition:opacity_var(--dur-slow)_var(--ease-out),translate_var(--dur-slower)_var(--ease-out)] starting:-translate-y-4 starting:opacity-0 motion-reduce:transition-none';

/** The drop area grows into the frame's spare room, its words centred. */
const FILL = 'relative flex min-h-[236px] flex-1 flex-col [&>div]:flex [&>div]:flex-1 [&>div]:flex-col [&>div]:items-center [&>div]:justify-center';

/** The dragged file: off to the upper right before, over the drop area's
 *  lower half while dragged, gone into the list once dropped. */
const DRAGGED = {
  before: 'translate-x-10 -translate-y-8 opacity-0',
  over: 'translate-x-0 translate-y-0 opacity-100',
  dropped: 'translate-y-6 scale-95 opacity-0',
} as const;

function DraggedFile({ at }: { at: keyof typeof DRAGGED }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
      <div
        className={cn(
          'flex -rotate-3 items-center gap-2 rounded-md border border-border bg-bg-panel py-2 pl-2.5 pr-3.5 shadow-md',
          '[transition:opacity_var(--dur-slow)_var(--ease-out),translate_var(--dur-slower)_var(--ease-out),scale_var(--dur-slow)_var(--ease-out)] motion-reduce:transition-none',
          DRAGGED[at],
        )}
      >
        <span className="flex h-7 w-6 items-center justify-center rounded-xs bg-accent-soft text-accent">
          <Icon name="doc" size={12} />
        </span>
        <span className="text-sm font-medium text-text">{START_FILE.name}</span>
      </div>
    </div>
  );
}

export function UploadPiece(props: PieceProps) {
  const { stage, phase, startedAt } = props;
  useSeeWhenVisible(props);
  const t = useStepTime(stage === 'static' ? 'done' : phase, startedAt, EVENTS.upload);
  const { dragging, dropped } = uploadAt(t);
  return (
    <div className={cn(BODY_PAD, 'flex flex-1 flex-col gap-4')}>
      <div className={FILL}>
        <UploadDropArea dragging={dragging} onDragging={noop} onFiles={noop} />
        <DraggedFile at={dropped ? 'dropped' : dragging ? 'over' : 'before'} />
      </div>
      <div className={cn(STACK, '[&_[data-testid^="upload-modal-file-row"]]:mb-0')}>
        <div className={GHOST}>
          <FileRow state={{ status: 'pending' }} />
        </div>
        {dropped && (
          <div className={LAND}>
            <FileRow state={{ status: 'pending' }} />
          </div>
        )}
      </div>
    </div>
  );
}
