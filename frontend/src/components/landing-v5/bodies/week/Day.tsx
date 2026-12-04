'use client';

/**
 * One day of the week: the day's name, one statement, one sentence, and the
 * product doing that day's job. The ruler's hairline divides the days (the
 * rows carry no rule of their own, so no second line ever runs under it).
 *
 * The kit's type (LABEL, D3, SENTENCE) on the week's own grid: the ruler's
 * seven columns (./WeekRule, --week-gap), so every edge in the week stands
 * on a ruler line. The copy takes three columns and the frame four, sides
 * alternating; beside a frame the copy sticks under the ruler while the
 * frame scrolls past, so the statement stays with its product. The last day
 * breaks the zigzag, its frame under the copy at the full measure. On a
 * phone every day stacks: name, statement, sentence, then the frame.
 *
 * The heading says the day too ("Monday: Exam 2 is next Tuesday."), so
 * heading navigation keeps the week; the visible name above it is the same
 * word and is hidden from assistive technology. No entrance of its own: the
 * ruler's mark is the week's one motion, and each frame keeps its own.
 * A jump from the ruler lands the row under it: the week sets the page's
 * scroll padding to the ruler's bottom edge (./weekWatch).
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { D3, LABEL, SENTENCE, WRAP } from '../../kit';

/** Where the frame stands: right of the copy, left of it, or under it. */
export type DaySide = 'right' | 'left' | 'below';

/** Beside a frame the copy sticks a little under the ruler (48 px). */
const STICKY = 'lg:sticky lg:top-[calc(var(--ruler-top,0px)_+_72px)]';

const COPY: Record<DaySide, string> = {
  right: cn('lg:col-span-3 lg:pt-2', STICKY),
  left: cn('lg:col-span-3 lg:col-start-5 lg:row-start-1 lg:pt-2', STICKY),
  below: 'lg:col-span-4',
};

const PIECE: Record<DaySide, string> = {
  right: 'lg:col-span-4',
  left: 'lg:col-span-4 lg:col-start-1 lg:row-start-1',
  below: 'lg:col-span-7',
};

export interface DayProps {
  /** The row's id (the ruler links to it); the heading is `${id}-title`. */
  id: string;
  /** "Monday" */
  day: string;
  statement: string;
  /** One sentence; a string is set in the kit's sentence style, a node
   *  brings its own (Sunday's line about the concept, with its mark). */
  sentence: ReactNode;
  side: DaySide;
  children: ReactNode;
}

export function Day({ id, day, statement, sentence, side, children }: DayProps) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} data-testid={`landing-${id}`} className="relative z-1 pb-[clamp(72px,_12vh,_144px)]">
      <div className={WRAP}>
        <div
          className={cn(
            'grid items-start gap-y-8 pt-[clamp(28px,_4.5vh,_48px)] lg:grid-cols-7 lg:gap-x-[var(--week-gap)]',
            side === 'below' && 'lg:gap-y-10',
          )}
        >
          <div data-week-sticky={side === 'below' ? undefined : ''} className={cn('flex flex-col gap-4', COPY[side])}>
            <p aria-hidden className={LABEL}>
              {day}
            </p>
            <h2 id={`${id}-title`} className={cn(D3, 'max-w-[16ch]')}>
              <span className="sr-only">{day}:</span> {statement}
            </h2>
            {typeof sentence === 'string' ? <p className={cn(SENTENCE, 'max-w-[34ch]')}>{sentence}</p> : sentence}
          </div>
          <div className={cn('w-full min-w-0', PIECE[side])}>{children}</div>
        </div>
      </div>
    </section>
  );
}
