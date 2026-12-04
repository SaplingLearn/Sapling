'use client';

/**
 * One step of the loop on the stacked page (StackedLoop), set in the pinned
 * rail's own type (stepType), so the stacked page reads like the rail and
 * the section's statement leads: the step's number in its circle and its
 * name as the heading ("Map"), its line under it ("Exam 2 is next Tuesday.
 * You're struggling with Eigenvalues."), the stake for its day, then its
 * frame. Wide, the copy stays beside the frame as the frame scrolls (sticky
 * under the bar), on the stage's 4.5fr | 7.5fr split (4fr | 8fr from 1280 px,
 * as the pinned stage); on a phone the copy
 * comes first and the frame runs the screen's width (FULL_BLEED).
 *
 * The copy enters once (the kit's entrance); the frame has none of its own.
 */
import { useRef, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { ENTER, useEntrance } from '../../kit';
import { StakeChip } from './StageCaption';
import { STEP_LINE, STEP_NAME, STEP_NUMBER } from './stepType';
import { inline } from './steps';

/** A frame on a phone runs the width of the screen: the app at the phone's
 *  own width, its content level with the page's 22 px gutter, no border
 *  (the tone step from the moss ground to the paper is the seam). */
export const FULL_BLEED = 'max-sm:-mx-[max(4.2vw,_22px)] max-sm:w-auto max-sm:rounded-none max-sm:border-0';

export interface StageChapterProps {
  id: string;
  n: number;
  name: string;
  /** The step's line ("\n" where it may break: read here as one run). */
  line: string;
  days: number;
  children: ReactNode;
  /** Under the frame, in its column. */
  below?: ReactNode;
  testid?: string;
}

export function StageChapter({ id, n, name, line, days, children, below, testid }: StageChapterProps) {
  const copyRef = useRef<HTMLDivElement>(null);
  useEntrance(copyRef);
  return (
    <li id={id} data-testid={testid} className="grid scroll-mt-24 items-start gap-x-14 gap-y-6 lg:grid-cols-[minmax(0,_4.5fr)_minmax(0,_7.5fr)] xl:grid-cols-[minmax(0,_4fr)_minmax(0,_8fr)] xl:gap-x-12">
      <div ref={copyRef} className={cn(ENTER.group, 'flex flex-col items-start gap-2 lg:sticky lg:top-28 lg:pt-2')}>
        <h3 id={`${id}-title`} tabIndex={-1} className={cn(ENTER.label, 'm-0 flex items-center gap-3.5 focus:outline-none')}>
          <span aria-hidden className={cn(STEP_NUMBER, 'border-moss-900 bg-moss-900 text-white')}>
            {n}
          </span>
          <span className={cn(STEP_NAME, 'text-moss-900')}>{name}</span>
        </h3>
        <p className={cn(STEP_LINE, ENTER.statement, 'text-moss-700 max-sm:pl-0')} data-testid="landing-stage-chapter-line">
          {inline(line)}
        </p>
        <StakeChip days={days} className={cn(ENTER.sentence, 'mt-2 sm:ml-[42px]')} />
      </div>
      <div className="w-full min-w-0">
        {children}
        {below}
      </div>
    </li>
  );
}
