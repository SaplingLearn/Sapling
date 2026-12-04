'use client';

/**
 * Step 1, upload: the upload modal's own drop area and file list
 * (components/DocumentUploadModal), inline. Its one change: three files are
 * dragged over the drop area (its "Drop to add files" state), then dropped,
 * and land in the list, queued for MA 242. The list's room is held by an
 * unseen copy of its finished state, so nothing below it moves.
 */
import { UploadDropArea, UploadFileRow } from '@/components/DocumentUploadModal';
import { START_COURSE, START_FILES } from '@/lib/landing/slots/start-b/upload';
import { cn } from '@/lib/cn';
import { EVENTS, uploadAt } from './timeline';
import { useStepTime } from './useSequence';
import { GHOST, PIECE_PAD, STACK, useSeeWhenVisible, type PieceProps } from './piece';

const noop = () => {};
const COURSES = [START_COURSE];

/** Each row drops in from the drop area above it, a little after the row
 *  before (shrinking steps). */
const LAND = [
  '[transition:opacity_420ms_var(--ease-out),translate_420ms_var(--ease-out)]',
  '[transition:opacity_420ms_var(--ease-out)_90ms,translate_420ms_var(--ease-out)_90ms]',
  '[transition:opacity_420ms_var(--ease-out)_150ms,translate_420ms_var(--ease-out)_150ms]',
] as const;

function Rows({ landing }: { landing?: boolean }) {
  return START_FILES.map((f, i) => (
    <div key={f.name} className={cn(landing && [LAND[i], 'starting:-translate-y-3 starting:opacity-0 motion-reduce:transition-none'])}>
      <UploadFileRow
        item={{ file: { name: f.name, size: f.size }, status: 'pending', courseId: START_COURSE.course_id }}
        index={i}
        courses={COURSES}
        onRemove={noop}
        onCourse={noop}
        onCategory={noop}
        onReanalyze={noop}
        onRetry={noop}
        onCopyRequestId={noop}
      />
    </div>
  ));
}

export function UploadPiece({ stage, phase, startedAt, onSee }: PieceProps) {
  useSeeWhenVisible(stage, onSee);
  const t = useStepTime(stage === 'static' ? 'done' : phase, startedAt, EVENTS.upload);
  const { dragging, dropped } = uploadAt(t);
  return (
    <div className={PIECE_PAD}>
      <UploadDropArea dragging={dragging} onDragging={noop} onFiles={noop} />
      <div className={cn(STACK, 'mt-5')}>
        <div className={GHOST}>
          <Rows />
        </div>
        {dropped && (
          <div>
            <Rows landing />
          </div>
        )}
      </div>
    </div>
  );
}
