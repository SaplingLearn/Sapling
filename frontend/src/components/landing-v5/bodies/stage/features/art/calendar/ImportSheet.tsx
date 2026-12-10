/**
 * The syllabus being read, as the app's upload dialog shows a file it is
 * processing (components/DocumentUploadModal: its header, one file's row
 * with its status chip, course and category, the stream's progress line,
 * then the document's summary; its footer). DRAWN, not the dialog itself:
 * the dialog is a portal over the whole page that only moves when a real
 * file streams through the backend, so the recording draws that one piece
 * in the dialog's own classes and words, over the calendar it came from.
 *
 * `phase`: reading (processing), read (done, with what it found), gone (it
 * has closed and fades out). Its pieces arrive with `starting:` transitions.
 */
import { Icon } from '@/components/Icon';
import { CALENDAR_COURSE, SYLLABUS_FILE, syllabusSummary } from '@/lib/landing/features/calendar';
import { cn } from '@/lib/cn';

export type UploadPhase = 'none' | 'reading' | 'read' | 'gone';

/** A select's closed look in the dialog's row (CustomSelect, small). */
function Picked({ children }: { children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-bg-input px-2 py-1 text-sm text-text">
      {children}
      <Icon name="caret" size={12} />
    </span>
  );
}

const ARRIVE = '[transition:opacity_320ms_var(--ease-out),translate_320ms_var(--ease-out)] starting:opacity-0 starting:translate-y-1';

export function ImportSheet({ phase }: { phase: UploadPhase }) {
  if (phase === 'none') return null;
  const done = phase !== 'reading';
  return (
    <div
      className={cn(
        'absolute inset-0 z-10 flex items-start justify-center bg-scrim px-6 pt-20',
        '[transition:opacity_360ms_var(--ease-out)] starting:opacity-0',
        phase === 'gone' && 'opacity-0',
      )}
    >
      <div
        className={cn(
          'card flex w-full max-w-[560px] flex-col overflow-hidden p-0 shadow-lg',
          '[transition:translate_420ms_var(--ease-out),scale_420ms_var(--ease-out)] starting:translate-y-4 starting:scale-[0.98]',
          phase === 'gone' && 'translate-y-2 scale-[0.98]',
        )}
      >
        <div className="flex items-center justify-between border-b border-b-border px-5 py-4">
          <div>
            <div className="label-micro">Upload</div>
            <div className="h-serif text-xl">Add course materials</div>
          </div>
          <span className="btn btn--ghost btn--sm">
            <Icon name="x" size={14} />
          </span>
        </div>
        <div className="p-5">
          <div className="card flex flex-col gap-2.5 p-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-7 items-center justify-center rounded-xs bg-accent-soft text-accent">
                <Icon name="doc" size={14} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-md font-medium">{SYLLABUS_FILE.name}</div>
                <div className="text-xs text-text-muted">
                  {SYLLABUS_FILE.size} · {SYLLABUS_FILE.type}
                </div>
              </div>
              {done ? (
                <span key="done" className={cn('chip chip--accent text-2xs', ARRIVE)}>done</span>
              ) : (
                <span key="processing" className="chip chip--info text-2xs">processing…</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-text-muted">Course:</span>
              <Picked>{CALENDAR_COURSE.course_code}</Picked>
              {done && (
                <span className={cn('inline-flex items-center gap-2', ARRIVE)}>
                  <span className="text-xs text-text-muted">Category:</span>
                  <Picked>Syllabus</Picked>
                </span>
              )}
            </div>
            {done ? (
              <div className={cn('text-sm leading-normal text-text-dim', ARRIVE)}>{syllabusSummary()}</div>
            ) : (
              <div className="text-sm italic leading-snug text-text-muted">Document received. Processing...</div>
            )}
          </div>
        </div>
        <div className="flex items-center justify-between border-t border-t-border px-5 py-3">
          <div className="text-sm text-text-muted">1 file queued{done ? '' : ' · 1 uploading'}</div>
          {done ? (
            <span className="btn btn--sm btn--primary">Done</span>
          ) : (
            <span className="btn btn--sm btn--primary opacity-50">
              <Icon name="upload" size={12} /> Start upload
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
