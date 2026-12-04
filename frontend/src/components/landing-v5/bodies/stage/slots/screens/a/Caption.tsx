'use client';

/**
 * The line under the window: what the page on show does for the student,
 * its lead in the heading ink, then the rest. Every page's line is laid in
 * the same grid cell and only the current one is shown, so the cell is as
 * tall as the longest line at any width: the page below never moves when
 * the tour turns a page (on a phone some lines take three rows). The
 * current line fades in; the last one goes at once.
 *
 * Wide, the row keeps the window's two columns: Pause or Play under the
 * rail, where the progress line runs, and the line under the page, from the
 * page's own left edge. Narrow, the line comes first and the control after
 * it. The control is there for as long as the tour can play (never under
 * reduced motion).
 */
import type { TourPage } from '@/lib/landing/slots/screens-a/pages';
import { cn } from '@/lib/cn';

export interface CaptionProps {
  pages: TourPage[];
  index: number;
  /** Null: no tour control (reduced motion). */
  control: { playing: boolean; toggle: () => void } | null;
}

export function Caption({ pages, index, control }: CaptionProps) {
  return (
    <div className="mt-4 flex items-start justify-between gap-6 lg:mt-5 lg:grid lg:grid-cols-[200px_minmax(0,_1fr)] lg:gap-0">
      <div className="grid max-w-[80ch] flex-1 lg:col-start-2 lg:row-start-1 lg:pl-px lg:pt-1.5">
        {pages.map((page, i) => (
          <p
            key={page.href}
            aria-hidden={i !== index || undefined}
            className={cn(
              'col-start-1 row-start-1 m-0 font-sans text-lg leading-[1.55] text-moss-700 text-pretty',
              i === index
                ? 'opacity-100 transition-opacity duration-(--dur) ease-(--ease-out) motion-reduce:transition-none'
                : 'invisible opacity-0',
            )}
          >
            <span className="font-semibold text-moss-900">{page.lead}</span> {page.rest}
          </p>
        ))}
      </div>
      {control && (
        <div className="shrink-0 lg:col-start-1 lg:row-start-1 lg:px-2.5">
          <button
            type="button"
            onClick={control.toggle}
            aria-label={control.playing ? 'Pause the tour' : 'Play the tour'}
            className="-mr-3 min-h-11 cursor-pointer rounded-md border-0 bg-transparent px-3 font-sans text-base font-semibold text-brand-forest underline-offset-4 touch-manipulation hover:underline focus-visible:outline-2 focus-visible:outline-brand-forest lg:mr-0"
          >
            {control.playing ? 'Pause' : 'Play'}
          </button>
        </div>
      )}
    </div>
  );
}
