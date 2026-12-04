'use client';

/**
 * One step of "How it starts": its numeral and words, its station on the
 * track, and its real piece in a frame.
 *
 *   wide (1280+)   the three steps side by side, the map's column the
 *                  widest (it is the payoff); the three tracks meet across
 *                  the gaps into one line, a station at each step, that
 *                  fills from the first to the last as the steps play.
 *   middle         a step per row: numeral, words and track on the left,
 *                  centred against the frame on the right.
 *   phone          numeral and words over the frame.
 *
 * No pin and no sticky: the page already has its two pinned moments.
 *
 * The numeral darkens and the station fills when its step starts; the line
 * after it fills over the step's play time (linear: it is the step's
 * clock) and stands full once done. A step not yet begun waits quietly,
 * its frame at half strength, so the eye goes to the one playing.
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { STEP_NAME } from '../../../stepType';
import type { Phase } from './timeline';

export interface StepProps {
  index: number;
  /** The last step's track ends at its station's line; the others run on
   *  across the gap to the next station. */
  last: boolean;
  words: string;
  phase: Phase;
  /** How long the step plays (ms): the line's fill. */
  ms: number;
  /** The step's frame (kit ProductFrame). */
  children: ReactNode;
}

function Track({ started, playing, ms, last }: { started: boolean; playing: boolean; ms: number; last: boolean }) {
  return (
    <span aria-hidden className={cn('flex items-center', !last && 'xl:-mr-6')}>
      <span
        className={cn(
          'h-2.5 w-2.5 shrink-0 rounded-full border-2',
          '[transition:background-color_var(--dur-slow)_var(--ease-out),border-color_var(--dur-slow)_var(--ease-out)] motion-reduce:transition-none',
          started ? 'border-brand-forest bg-brand-forest' : 'border-moss-300 bg-transparent',
        )}
      />
      <span className="block h-0.5 flex-1 overflow-hidden bg-moss-100">
        <span
          className={cn(
            'block h-full origin-left bg-brand-forest',
            started ? 'scale-x-100' : 'scale-x-0',
            playing && 'transition-[scale] ease-linear motion-reduce:transition-none',
          )}
          style={playing ? { transitionDuration: `${ms}ms` } : undefined}
        />
      </span>
    </span>
  );
}

export function Step({ index, last, words, phase, ms, children }: StepProps) {
  const started = phase !== 'idle';
  return (
    <li
      className={cn(
        'm-0 flex min-w-0 flex-col gap-5 p-0',
        'sm:grid sm:grid-cols-[minmax(0,_2fr)_minmax(0,_5fr)] sm:items-center sm:gap-10',
        // Wide: each step is a two-row subgrid of the list, so the three
        // headings share one row (however their words wrap) and the three
        // frames start and end level.
        'xl:row-span-2 xl:grid-cols-1 xl:grid-rows-subgrid xl:items-stretch xl:gap-6',
        '[&>[data-stage]]:[transition:opacity_var(--dur-slower)_var(--ease-out)] motion-reduce:[&>[data-stage]]:transition-none',
        started ? '[&>[data-stage]]:opacity-100' : '[&>[data-stage]]:opacity-45',
      )}
    >
      <div className="flex flex-col gap-4 xl:justify-end">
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
        <Track started={started} playing={phase === 'play'} ms={ms} last={last} />
      </div>
      {children}
    </li>
  );
}
