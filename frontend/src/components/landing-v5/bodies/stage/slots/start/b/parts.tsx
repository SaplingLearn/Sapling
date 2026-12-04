'use client';

/**
 * The upload modal's own parts (components/DocumentUploadModal), as the
 * first two steps show them: the sample syllabus's file row in a given
 * state, and the modal's footer for that state. Inert: the frame is a
 * picture, so every handler is a no-op.
 */
import { UploadFileRow, UploadModalFooter } from '@/components/DocumentUploadModal';
import { START_COURSE, START_FILE } from '@/lib/landing/slots/start-b/upload';
import type { RowState } from './timeline';

const noop = () => {};
const COURSES = [START_COURSE];

/** The syllabus's row in `state`; nothing when it has not been dropped. */
export function FileRow({ state }: { state: RowState }) {
  return (
    <UploadFileRow
      item={{ file: { name: START_FILE.name, size: START_FILE.size }, courseId: START_COURSE.course_id, ...state }}
      index={0}
      courses={COURSES}
      onRemove={noop}
      onCourse={noop}
      onCategory={noop}
      onReanalyze={noop}
      onRetry={noop}
      onCopyRequestId={noop}
    />
  );
}

/** The modal's footer for the list as it stands: `files` rows, the one row
 *  at `status`. Its own rule, edge to edge, as in the modal. */
export function Footer({ files, status }: { files: number; status?: RowState['status'] }) {
  return (
    <UploadModalFooter
      count={files}
      uploading={status === 'uploading' ? 1 : 0}
      allFinished={status === 'processed'}
      canStart={status === 'pending'}
      onCancel={noop}
      onStart={noop}
      onDone={noop}
    />
  );
}
