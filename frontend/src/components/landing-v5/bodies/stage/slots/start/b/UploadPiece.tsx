'use client';

/**
 * Step 1, upload: the upload modal's own body (components/
 * DocumentUploadModal), inline: its drop area, its list and its footer. Its
 * one change: the syllabus is dragged over the drop area (its "Drop to add
 * files" state), then dropped; its row lands in the list, queued for MA 242,
 * and the footer's Start upload comes on. The row's room is held by an
 * unseen copy, so nothing moves but the row.
 *
 * On a wide window the three steps' frames are one height; the drop area
 * takes the room this one has spare, as a large drop target.
 */
import { UploadDropArea } from '@/components/DocumentUploadModal';
import { cn } from '@/lib/cn';
import { EVENTS, uploadAt } from './timeline';
import { useStepTime } from './useSequence';
import { FileRow, Footer } from './parts';
import { BODY_PAD, GHOST, STACK, useSeeWhenVisible, type PieceProps } from './piece';

const noop = () => {};

/** The row drops in from the drop area above it. */
const LAND = '[transition:opacity_var(--dur-slow)_var(--ease-out),translate_var(--dur-slower)_var(--ease-out)] starting:-translate-y-4 starting:opacity-0 motion-reduce:transition-none';

/** The drop area grows into the frame's spare room, its words centred. */
const FILL = 'flex flex-1 flex-col [&>div]:flex [&>div]:flex-1 [&>div]:flex-col [&>div]:items-center [&>div]:justify-center';

export function UploadPiece(props: PieceProps) {
  const { stage, phase, startedAt } = props;
  useSeeWhenVisible(props);
  const t = useStepTime(stage === 'static' ? 'done' : phase, startedAt, EVENTS.upload);
  const { dragging, dropped } = uploadAt(t);
  return (
    <div className="flex flex-1 flex-col">
      <div className={cn(BODY_PAD, 'flex flex-1 flex-col gap-5')}>
        <div className={FILL}>
          <UploadDropArea dragging={dragging} onDragging={noop} onFiles={noop} />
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
      <Footer files={dropped ? 1 : 0} status={dropped ? 'pending' : undefined} />
    </div>
  );
}
