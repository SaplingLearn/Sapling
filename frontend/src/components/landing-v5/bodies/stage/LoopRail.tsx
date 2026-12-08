'use client';

/**
 * The pinned stage's rail: the section's label and heading, then the four
 * steps as a real ordered list. Each step is a heading holding a button
 * (its whole row is the button's target) that scrolls the page to it; the
 * current one is `aria-current="step"`. Under each, an underline fills as
 * the scroll goes through the step (written by useLoopScroll, not here).
 *
 * All four names and lines are always shown; the current step is told by
 * its filled number, its darker name and line, and its underline. The lines
 * are the sample student's week, in its own voice ("Exam 2 is next
 * Tuesday"), and the stake under the heading counts down with it. Grow's
 * line is the recording's result ("Two right and one wrong move Eigenvalues
 * to learning") until the visitor submits a quiz, then theirs: the new line
 * fades in where the old one was (its room is two lines whichever it is,
 * so nothing moves).
 *
 * Contrast on the stage's ground (moss-75): every line is moss-700 or
 * darker (8.5:1); a name not current is moss-500 (4.2:1), held at 24 px at
 * every width, so it is large text.
 * The rail has no entrance of its own: the act's hand-off uncovers it,
 * block by block in reading order (each `data-reveal` is its rank: the
 * label, the heading, the chip, the steps' names, their lines), once the
 * act's card has left its column (useHandOff).
 * After that only its colours, its lines arriving and its underlines move.
 *
 * The rail runs the frame's height: its steps spread down to the frame's
 * foot (the bottom padding is the empty caption row under the frame), and it
 * hangs from the frame's top edge. On a laptop's short window (820 px tall
 * or less) it closes up so all of it fits beside the frame: the stake moves
 * up beside the label, the heading takes the D3 step's small end and the
 * steps their least air.
 */
import type { RefObject } from 'react';
import { D3, LABEL } from '../../kit';
import { useThreadMastery } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';
import { RAIL_FOOT } from './checkFit';
import { StakeChip } from './StageCaption';
import { STEP_LINE, STEP_NAME, STEP_NUMBER } from './stepType';

/** The rail's names at 24 px at every width (large text on the ground). */
const RAIL_NAME = 'text-[length:1.5rem]';
import { LOOP_LABEL, LOOP_STATEMENT, LOOP_STEPS, inline, lineFor } from './steps';

/** A line's colour follows the step; a new line (Grow's, once the visitor
 *  has a result) fades in where the old one was. */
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
  const mastery = useThreadMastery();
  return (
    // Under the act's card in the hand-off, uncovered as it passes (useHandOff).
    <div className={cn('flex h-full min-h-0 flex-col', RAIL_FOOT, cut && '[&_*]:![transition:none]')}>
      <div className="flex flex-wrap items-center gap-x-4">
        <p data-reveal="1" className={cn(LABEL, 'basis-full [@media(max-height:820px)]:basis-auto')}>{LOOP_LABEL}</p>
        <h2
          id="loop-title"
          data-reveal="2"
          className={cn(D3, 'order-2 mt-4 max-w-[13ch] basis-full [@media(max-height:820px)]:mt-3 [@media(max-height:820px)]:text-[length:clamp(2rem,_3.6vw,_2.25rem)]')}
        >
          {LOOP_STATEMENT}
        </h2>
        <StakeChip reveal={3} days={LOOP_STEPS[active].days} className={cn('order-3 mt-4 [@media(max-height:820px)]:order-1 [@media(max-height:820px)]:mt-0')} />
      </div>
      <ol className={cn('m-0 mt-[clamp(16px,_3svh,_44px)] flex flex-1 list-none flex-col justify-between p-0 [@media(max-height:820px)]:mt-2')}>
        {LOOP_STEPS.map((step, i) => {
          const on = i === active;
          const line = inline(lineFor(step.key, mastery));
          return (
            // On a laptop's short window the steps close up, so all four fit.
            <li key={step.key} className="group relative py-[clamp(6px,_1.2svh,_18px)] last:pb-0 [@media(max-height:820px)]:py-1">
              <h3 data-reveal="4" className="m-0">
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
              <div data-reveal="5">
                {/* Keyed on its words: a new line is a new node, fading in. */}
                <p key={line} id={`loop-line-${step.key}`} className={cn(STEP_LINE, 'mt-1', LINE_MOTION, step.key === 'grow' && 'min-h-[3em]', on ? 'text-moss-900' : 'text-moss-700')}>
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
