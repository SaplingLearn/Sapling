'use client';

/**
 * One step of "How it starts": a panel, as wide as the page's measure, with
 * the step's numeral and words on the left and its real piece on the right.
 * On a wide window the panels stack as the page scrolls (each sticks a
 * little lower than the one before, so the edges of the steps under it
 * show): no pin, plain sticky. On a phone they are in flow, words over the
 * piece.
 *
 * The numeral darkens when its step starts; under the words a rule fills
 * over the step's play time (linear: it is the step's clock), and stands
 * full once the step is done.
 */
import type { ReactNode } from 'react';
import { FRAME_SURFACE } from '../../../../../kit';
import { cn } from '@/lib/cn';
import { STEP_NAME } from '../../../stepType';
import type { Phase } from './timeline';

/** Where each panel sticks: a little lower each, so the deck shows. */
const STICK = ['lg:top-[clamp(16px,_4svh,_40px)]', 'lg:top-[calc(clamp(16px,_4svh,_40px)_+_16px)]', 'lg:top-[calc(clamp(16px,_4svh,_40px)_+_32px)]'] as const;

/** The panel's box on a wide window: short enough that the third, sticking
 *  lowest, clears the window; a floor, so a narrow one (1024 px) grows to
 *  the read's finished rows rather than cutting them. */
export const PANEL_H = 'lg:min-h-[clamp(540px,_calc(100svh_-_112px),_660px)]';

export interface PanelProps {
  index: number;
  words: string;
  phase: Phase;
  /** How long the step plays (ms): the rule's fill. */
  ms: number;
  /** The step's frame (kit ProductFrame). */
  children: ReactNode;
}

export function Panel({ index, words, phase, ms, children }: PanelProps) {
  const started = phase !== 'idle';
  return (
    <li className={cn('m-0 p-0 lg:sticky', STICK[index], index > 0 && 'mt-5 lg:mt-[18svh]')}>
      <div
        className={cn(
          FRAME_SURFACE,
          'grid gap-5 bg-bg-panel p-4 sm:p-7',
          'lg:grid-cols-[minmax(0,_3fr)_minmax(0,_9fr)] lg:gap-10 lg:p-8',
          PANEL_H,
        )}
      >
        <div className="flex items-end gap-5 lg:flex-col lg:items-start lg:justify-between">
          <span
            aria-hidden
            className={cn(
              'font-display text-[length:clamp(4rem,_7.5vw,_7rem)] font-semibold leading-[0.78] tracking-[-0.04em]',
              '[transition:color_var(--dur-slower)_var(--ease-out)] motion-reduce:transition-none',
              started ? 'text-moss-900' : 'text-moss-200',
            )}
          >
            {index + 1}
          </span>
          <div className="min-w-0 flex-1 pb-1 lg:w-full lg:flex-none lg:pb-0">
            <h3 className={cn(STEP_NAME, 'm-0 text-[length:clamp(1.375rem,_1.9vw,_1.75rem)] text-moss-900 text-balance')}>{words}</h3>
            <span aria-hidden className="mt-4 block h-0.5 overflow-hidden rounded-full bg-moss-100">
              <span
                className={cn(
                  'block h-full origin-left bg-brand-forest',
                  started ? 'scale-x-100' : 'scale-x-0',
                  phase === 'play' && 'transition-[scale] ease-linear motion-reduce:transition-none',
                )}
                style={phase === 'play' ? { transitionDuration: `${ms}ms` } : undefined}
              />
            </span>
          </div>
        </div>
        {children}
      </div>
    </li>
  );
}
