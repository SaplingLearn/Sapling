'use client';

/**
 * The line under the window: what the page on show does for the student,
 * its lead in the heading ink, then the rest. Every page's line is laid in
 * the same grid cell and only the current one is shown, so the cell is as
 * tall as the longest line at any width: the page below never moves when
 * the tour turns a page (on a phone some lines take three rows). The
 * current line fades in; the last one goes at once. Then Pause or Play, for
 * as long as the tour can play (never under reduced motion).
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
    <div className="mt-4 flex items-start justify-between gap-6 lg:mt-5">
      <div className="grid max-w-[88ch] flex-1 lg:pt-1.5">
        {pages.map((page, i) => (
          <p
            key={page.href}
            aria-hidden={i !== index || undefined}
            className={cn(
              'col-start-1 row-start-1 m-0 font-sans text-[length:clamp(15px,_1.15vw,_17px)] leading-[1.55] text-moss-700 text-pretty',
              i === index
                ? 'opacity-100 transition-opacity duration-200 ease-[var(--ease-out)] motion-reduce:transition-none'
                : 'invisible opacity-0',
            )}
          >
            <span className="font-semibold text-moss-900">{page.lead}</span> {page.rest}
          </p>
        ))}
      </div>
      {control && (
        <button
          type="button"
          onClick={control.toggle}
          aria-label={control.playing ? 'Pause the tour' : 'Play the tour'}
          className="-mr-3 min-h-11 shrink-0 cursor-pointer rounded-md border-0 bg-transparent px-3 font-sans text-base font-semibold text-brand-forest underline-offset-4 touch-manipulation hover:underline focus-visible:outline-2 focus-visible:outline-brand-forest"
        >
          {control.playing ? 'Pause' : 'Play'}
        </button>
      )}
    </div>
  );
}
