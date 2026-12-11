'use client';

/**
 * The pinned stage's rail: the five steps as a real ordered list, and
 * the section's opening over it (LoopHeader, below). Each step is a heading
 * holding a button (its whole row is the button's target) that scrolls the
 * page to it; the current one is `aria-current="step"`. Under each, an
 * underline fills as the scroll goes through the step (written by
 * useLoopScroll, not here).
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
 * opening, the steps' names, their lines), once the act's card has passed
 * them (useHandOff).
 * After that only its colours, its lines arriving and its underlines move.
 *
 * The steps start at the frame's top and never spread down it: on a tall
 * window that left a fifth of a screen between two steps (owner,
 * 2026-12-08). Their rhythm and type grow a little with the window's
 * height, so a tall window's rail is not a small block in a lot of air. On
 * a laptop's short window (820 px tall or less) they close up so all of it
 * fits beside the frame, with the opening over them.
 */
import type { RefObject } from 'react';
import { D2, LABEL, SENTENCE, fitOneLine } from '../../kit';
import { cn } from '@/lib/cn';
import { RAIL_FOOT } from './checkFit';
import { STEP_LINE, STEP_NAME, STEP_NUMBER } from './stepType';

/** The rail's names at 24 px or more at every width (large text on the
 *  ground), up to 30 px on a tall window; its lines up to 19 px. */
const RAIL_NAME = 'text-[length:clamp(1.5rem,_2.9svh,_1.875rem)]';
const RAIL_LINE = 'text-[length:clamp(15px,_1.9svh,_19px)]';
import { LOOP_LABEL, LOOP_LINE, LOOP_STATEMENT, LOOP_STEPS, inline, lineFor } from './steps';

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
    <div className={cn('flex h-full min-h-0 flex-col justify-start [grid-area:rail]', RAIL_FOOT, cut && '[&_*]:![transition:none]')}>
      <ol className="m-0 flex list-none flex-col gap-[clamp(20px,_3.8svh,_44px)] p-0 pt-1 [@media(max-height:820px)]:gap-3">
        {LOOP_STEPS.map((step, i) => {
          const on = i === active;
          const line = inline(lineFor(step.key));
          return (
            // On a laptop's short window the steps close up, so all five fit.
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

/** The section's opening (owner, 2026-12-09: the loop is the page's main
 *  idea and must read as a section of its own): its label, its statement
 *  at the size of every section's (D2, as "One place to study") and its
 *  line, set as the Features section's header is. On a window taller than
 *  820 px it runs the width of the stage above the steps and the frame
 *  (PinnedLoop's grid, area `head`); on a shorter one the frame needs the
 *  height, so it stands over the steps in their column, its line left out.
 *  Under the act's card in the hand-off: its words come in as the card
 *  lands below them (useHandOff, the top gate). */
export function LoopHeader({ cut }: { cut?: boolean }) {
  return (
    <header
      className={cn(
        'flex min-w-0 flex-col gap-3 [grid-area:head]',
        // On the stage's columns: the statement in the steps' column, the
        // line in the frame's, so the statement never reaches over the
        // frame (owner, 2026-12-09). A subgrid's own gap would size its
        // columns apart from the stage's, so it takes the stage's.
        '[@media(min-height:821px)]:grid [@media(min-height:821px)]:grid-cols-subgrid [@media(min-height:821px)]:gap-x-[var(--stage-gap)] [@media(min-height:821px)]:items-end',
        cut && '[&_*]:![transition:none]',
      )}
    >
      {/* The steps' column, no wider: the statement ends where the steps'
          underlines do, the stage's whole gap clear before the frame
          (owner, 2026-12-09). Where it would not fit, oneLine brings its
          size down. */}
      <div className="flex min-w-0 flex-col gap-3 [@media(max-height:820px)]:gap-2">
        <p data-reveal="1" className={LABEL}>
          {LOOP_LABEL}
        </p>
        <h2 id="loop-title" data-reveal="1" ref={fitOneLine} className={cn(D2, '[@media(max-height:820px)]:text-[length:clamp(2.25rem,_3.8vw,_2.75rem)]')}>
          {LOOP_STATEMENT}
        </h2>
      </div>
      <p data-reveal="1" className={cn(SENTENCE, 'max-w-[36ch] shrink-0 [@media(max-height:820px)]:hidden [@media(min-height:821px)]:mb-1.5 [@media(min-height:821px)]:justify-self-end')}>
        {LOOP_LINE}
      </p>
    </header>
  );
}
