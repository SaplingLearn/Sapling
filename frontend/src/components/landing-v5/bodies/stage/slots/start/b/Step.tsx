'use client';

/**
 * One step of "How it starts": its numeral and words, a rule that is the
 * step's clock, and its real piece in a frame.
 *
 *   wide (1280+)   the three steps side by side, one height, a row the eye
 *                  reads left to right; their rules line up into one track.
 *   middle         a step per row: numeral and words on the left, the
 *                  frame on the right.
 *   phone          numeral and words over the frame.
 *
 * No pin and no sticky: the page already has its two pinned moments.
 *
 * The numeral darkens when its step starts; the rule fills over the step's
 * play time (linear: it is the step's clock) and stands full once done.
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { STEP_NAME } from '../../../stepType';
import type { Phase } from './timeline';

export interface StepProps {
  index: number;
  words: string;
  phase: Phase;
  /** How long the step plays (ms): the rule's fill. */
  ms: number;
  /** The step's frame (kit ProductFrame). */
  children: ReactNode;
}

export function Step({ index, words, phase, ms, children }: StepProps) {
  const started = phase !== 'idle';
  return (
    <li
      className={cn(
        'm-0 flex min-w-0 flex-col gap-5 p-0',
        'sm:grid sm:grid-cols-[minmax(0,_2fr)_minmax(0,_5fr)] sm:items-start sm:gap-10',
        'xl:flex xl:items-stretch xl:gap-6',
        // A step not yet begun waits quietly (its frame at half strength), so
        // the eye goes to the one playing and the order reads.
        '[&>[data-stage]]:[transition:opacity_var(--dur-slower)_var(--ease-out)] motion-reduce:[&>[data-stage]]:transition-none',
        started ? '[&>[data-stage]]:opacity-100' : '[&>[data-stage]]:opacity-45',
      )}
    >
      <div className="flex flex-col gap-4 sm:pt-1 xl:pt-0">
        <div className="flex items-baseline gap-4 sm:flex-col sm:gap-3 xl:flex-row xl:gap-4">
          <span
            aria-hidden
            className={cn(
              'font-display text-[length:clamp(3rem,_4.4vw,_4rem)] font-semibold leading-[0.8] tracking-[-0.04em] tabular-nums',
              '[transition:color_var(--dur-slower)_var(--ease-out)] motion-reduce:transition-none',
              started ? 'text-moss-900' : 'text-moss-300',
            )}
          >
            {index + 1}
          </span>
          <h3 className={cn(STEP_NAME, 'm-0 text-moss-900 text-balance')}>{words}</h3>
        </div>
        <span aria-hidden className="block h-0.5 overflow-hidden rounded-full bg-moss-100">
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
      {children}
    </li>
  );
}
