'use client';

/**
 * Step 2, read: the same three rows of the upload modal's list
 * (components/DocumentUploadModal), uploading. Its one change: each row goes
 * from "processing…" through the lines the backend's stream sends, to
 * "done", with the summary and the first concepts Sapling pulled out. The
 * rows finish at their own pace, the syllabus last. A row that grows moves
 * the rows under it, as in the modal; they glide there (useGlide). The
 * list's room is held by its finished state, unseen.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { UploadFileRow } from '@/components/DocumentUploadModal';
import { START_COURSE, START_FILES } from '@/lib/landing/slots/start-b/upload';
import { cn } from '@/lib/cn';
import { EVENTS, rowAt } from './timeline';
import { useStepTime } from './useSequence';
import { GHOST, PIECE_PAD, STACK, useSeeWhenVisible, type PieceProps } from './piece';

const noop = () => {};
const COURSES = [START_COURSE];

/** A summary and its concepts arrive with a short fade, not a cut. */
const ARRIVE = '[&_.chip]:[transition:opacity_320ms_var(--ease-out)] [&_.chip]:starting:opacity-0 motion-reduce:[&_.chip]:transition-none';

function Rows({ t, glide }: { t: number; glide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const states = START_FILES.map((_, i) => rowAt(i, t));
  useGlide(ref, glide ? states.map((s) => s.status).join() : '');
  return (
    <div ref={ref} className={cn(glide && ARRIVE)}>
      {START_FILES.map((f, i) => (
        <div key={f.name}>
          <UploadFileRow
            item={{ file: { name: f.name, size: f.size }, courseId: START_COURSE.course_id, ...states[i] }}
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
      ))}
    </div>
  );
}

/** When `key` changes and a row's top moves, it glides from where it was
 *  (transform only, so the compositor runs it). Not under reduced motion. */
function useGlide(ref: RefObject<HTMLDivElement | null>, key: string) {
  const tops = useRef<number[]>([]);
  useLayoutEffect(() => {
    const rows = Array.from(ref.current?.children ?? []) as HTMLElement[];
    const now = rows.map((r) => r.offsetTop);
    const before = tops.current;
    tops.current = now;
    if (!key || before.length !== now.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    rows.forEach((row, i) => {
      const dy = before[i] - now[i];
      if (dy) row.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    });
  }, [ref, key]);
}

export function ReadPiece({ stage, phase, startedAt, onSee }: PieceProps) {
  useSeeWhenVisible(stage, onSee);
  const t = useStepTime(stage === 'static' ? 'done' : phase, startedAt, EVENTS.read);
  return (
    <div className={cn(STACK, PIECE_PAD)}>
      <div className={GHOST}>
        <Rows t={Infinity} />
      </div>
      <Rows t={t} glide />
    </div>
  );
}
