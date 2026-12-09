'use client';

/**
 * The pinned stage's rail: the section's heading, then the four
 * steps as a real ordered list. Each step is a heading holding a button
 * (its whole row is the button's target) that scrolls the page to it; the
 * current one is `aria-current="step"`. Under each, an underline fills as
 * the scroll goes through the step (written by useLoopScroll, not here).
 *
 * All four names and lines are always shown; the current step is told by
 * its filled number, its darker name and line, and its underline. Each line
 * says what the step does ("Quiz yourself, no hints").
 *
 * Contrast on the stage's ground (moss-75): every line is moss-700 or
 * darker (8.5:1); a name not current is moss-500 (4.2:1), held at 24 px at
 * every width, so it is large text.
 * The rail has no entrance of its own: the act's hand-off uncovers it,
 * block by block in reading order (each `data-reveal` is its rank: the
 * heading, the steps' names, their lines), once the
 * act's card has left its column (useHandOff).
 * After that only its colours, its lines arriving and its underlines move.
 *
 * The heading and the steps are one block, set at one rhythm, and the block
 * stands in the middle of the frame's height (the bottom padding is the
 * empty caption row under the frame). It never spreads the steps down the
 * frame: on a tall window that left a fifth of a screen between two steps
 * (owner, 2026-12-08). The rhythm and the type grow a little with the
 * window's height, so a tall window's rail is not a small block in a lot of
 * air. On a laptop's short window (820 px tall or less) it closes up so all
 * of it fits beside the frame: the heading takes the D3 step's small end
 * and the steps their least air. Elsewhere the heading stops at 40 px; it
 * is one line, in the rail's column.
 */
import type { RefObject } from 'react';
import { D3, fitOneLine } from '../../kit';
import { cn } from '@/lib/cn';
import { RAIL_FOOT } from './checkFit';
import { STEP_LINE, STEP_NAME, STEP_NUMBER } from './stepType';

/** The rail's names at 24 px or more at every width (large text on the
 *  ground), up to 30 px on a tall window; its lines up to 19 px. */
const RAIL_NAME = 'text-[length:clamp(1.5rem,_2.9svh,_1.875rem)]';
const RAIL_LINE = 'text-[length:clamp(15px,_1.9svh,_19px)]';
import { LOOP_STATEMENT, LOOP_STEPS, inline, lineFor } from './steps';

/** A line's colour follows the step. */
const LINE_MOTION = '[transition:opacity_520ms_var(--ease-out),color_var(--dur-slow)_var(--ease-out)] starting:opacity-0 motion-reduce:transition-none';

export interface LoopRailProps {
  /** The step the frame shows. */
  active: number;
  /** The underline fills, one per step, for the scroll to write. */
  fillsRef: RefObject<(HTMLSpanElement | null)[]>;
  /** The step buttons, for focus to land on. */
  buttonsRef: RefObject<(HTMLButtonElement | null)[]>;
  onPick: (i: number) => void;
  /** The frame the steps change. */
  frameId: string;
  /** No transitions: the scroll is above the stage, where its steps snap
   *  back to Map unseen (PinnedLoop). */
  cut?: boolean;
}

export function LoopRail({ active, fillsRef, buttonsRef, onPick, frameId, cut }: LoopRailProps) {
  return (
    // Under the act's card in the hand-off, uncovered as it passes (useHandOff).
    <div className={cn('flex h-full min-h-0 flex-col justify-center', RAIL_FOOT, cut && '[&_*]:![transition:none]')}>
      <h2
        id="loop-title"
        data-reveal="1"
        ref={fitOneLine}
        className={cn(D3, 'text-[length:clamp(2rem,_3.6vw,_2.5rem)] [@media(max-height:820px)]:text-[length:clamp(2rem,_3.6vw,_2.25rem)]')}
      >
        {LOOP_STATEMENT}
      </h2>
      <ol className="m-0 mt-[clamp(24px,_4.4svh,_52px)] flex list-none flex-col gap-[clamp(20px,_3.8svh,_44px)] p-0 [@media(max-height:820px)]:mt-4 [@media(max-height:820px)]:gap-3">
        {LOOP_STEPS.map((step, i) => {
          const on = i === active;
          const line = inline(lineFor(step.key));
          return (
            // On a laptop's short window the steps close up, so all four fit.
            <li key={step.key} className="group relative">
              <h3 data-reveal="2" className="m-0">
                <button
                  ref={(el) => { buttonsRef.current[i] = el; }}
                  type="button"
                  aria-current={on ? 'step' : undefined}
                  aria-controls={frameId}
                  aria-describedby={`loop-line-${step.key}`}
                  data-testid={`landing-stage-step-${step.key}`}
                  onClick={() => onPick(i)}
                  className={cn(
                    'flex cursor-pointer items-center gap-3.5 border-0 bg-transparent p-0 text-left outline-none',
                    // The whole row is the target, and carries the focus ring.
                    "after:absolute after:inset-x-[-10px] after:inset-y-0 after:rounded-lg after:content-['']",
                    'focus-visible:after:outline-2 focus-visible:after:outline-offset-0 focus-visible:after:outline-brand-forest focus-visible:after:[outline-style:solid]',
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      STEP_NUMBER,
                      '[transition:background-color_var(--dur-slow)_var(--ease-out),color_var(--dur-slow)_var(--ease-out),border-color_var(--dur-slow)_var(--ease-out)]',
                      on ? 'border-moss-900 bg-moss-900 text-white' : 'border-moss-200 bg-transparent text-moss-700',
                    )}
                  >
                    {i + 1}
                  </span>
                  <span
                    className={cn(
                      STEP_NAME,
                      RAIL_NAME,
                      '[transition:color_var(--dur-slow)_var(--ease-out)]',
                      on ? 'text-moss-900' : 'text-moss-500 group-hover:text-moss-700',
                    )}
                  >
                    {step.name}
                  </span>
                </button>
              </h3>
              <div data-reveal="3">
                {/* Keyed on its words: a new line is a new node, fading in. */}
                <p key={line} id={`loop-line-${step.key}`} className={cn(STEP_LINE, RAIL_LINE, 'mt-1', LINE_MOTION, on ? 'text-moss-900' : 'text-moss-700')}>
                  {line}
                </p>
                {/* How far through the step the scroll is. */}
                <span aria-hidden className="ml-[42px] mt-[clamp(8px,_1.6svh,_14px)] block h-0.5 overflow-hidden rounded-full bg-moss-200/70 [@media(max-height:820px)]:mt-1.5">
                  <span
                    ref={(el) => { fillsRef.current[i] = el; }}
                    className="block h-full origin-left bg-brand-forest [transform:scaleX(0)]"
                  />
                </span>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
