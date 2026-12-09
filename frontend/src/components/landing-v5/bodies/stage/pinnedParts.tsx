'use client';

/**
 * The pinned stage's small parts (PinnedLoop): a view's layer in the frame,
 * the way on to the next step from the end of a view, the polite status that
 * names a step once it holds, and the skip link past the stage.
 */
import { useEffect, useId, useState, type MouseEvent, type ReactNode, type Ref } from 'react';
import { cn } from '@/lib/cn';
import { LOOP_STEPS } from './steps';

/** The arriving view: a beat after the leaving one starts, so they overlap
 *  only briefly; fades in and rises into place. */
const LAYER_ON = 'visible opacity-100 translate-y-0 [transition:opacity_520ms_var(--ease-out)_60ms,translate_620ms_var(--ease-out)_60ms,visibility_0s]';
/** The leaving view: fades where it is, quickly, then is hidden and moved
 *  down, ready to rise when it next arrives. */
const LAYER_OFF = 'invisible opacity-0 translate-y-2 [transition:opacity_240ms_var(--ease-out),visibility_0s_linear_240ms,translate_0s_linear_240ms]';

/** Shown only when focused, at the frame's foot, over the view. */
const FOCUS_ONLY =
  'sr-only focus:not-sr-only focus:absolute focus:bottom-4 focus:right-4 focus:z-30 focus:cursor-pointer focus:rounded-md focus:border focus:border-border focus:bg-bg-panel focus:px-3 focus:py-2 focus:text-base focus:font-semibold focus:text-moss-900 focus:shadow-md';

export interface LayerProps {
  on: boolean;
  name: string;
  summary: string;
  testid: string;
  layerRef?: Ref<HTMLDivElement>;
  /** The way on from the end of the view: the next step's name. */
  next?: { name: string; go: () => void };
  /** Shown or hidden at once (the act's hand-off: the frame at rest). */
  cut?: boolean;
  children: ReactNode;
}

/** One view of the frame. Not shown, it is inert and hidden from assistive
 *  technology. For a keyboard its last stops lead on: a "Next: <step>"
 *  button (shown when focused), then a stop that, the moment Tab reaches
 *  it, moves the stage on and focus into the next view. The view that is
 *  not current cannot be tabbed into, so Tab alone would otherwise leave the
 *  stage after the first view; with it, Tab walks Map, Ask, Check and Grow
 *  in turn, then leaves. */
export function Layer({ on, name, summary, testid, layerRef, next, cut = false, children }: LayerProps) {
  const summaryId = useId();
  return (
    <div
      ref={layerRef}
      role="group"
      aria-label={name}
      aria-describedby={summaryId}
      aria-hidden={!on || undefined}
      inert={!on || undefined}
      data-on={on || undefined}
      data-testid={testid}
      className={cn('absolute inset-0 flex flex-col', on ? LAYER_ON : LAYER_OFF, cut && '![transition:none]')}
    >
      <span id={summaryId} hidden>
        {summary}
      </span>
      {children}
      {next && (
        <>
          <button type="button" onClick={next.go} className={FOCUS_ONLY} data-testid="landing-stage-next">
            Next: {next.name}
          </button>
          {/* Tab past the view: into the next one (PinnedLoop moves focus
              there once the step has changed). */}
          <span tabIndex={0} onFocus={next.go} className="sr-only" data-testid="landing-stage-onward" />
        </>
      )}
    </div>
  );
}

/** How long a step holds before the status names it (a scroll passing
 *  through says nothing). */
const HOLD_MS = 500;

export function StepStatus({ index, jumping }: { index: number; jumping: boolean }) {
  const [said, setSaid] = useState(index);
  // Picked in the rail: named at once.
  if (jumping && said !== index) setSaid(index);
  useEffect(() => {
    if (said === index) return;
    const id = setTimeout(() => setSaid(index), HOLD_MS);
    return () => clearTimeout(id);
  }, [index, said]);
  return (
    <p className="sr-only" aria-live="polite" data-testid="landing-stage-status">
      Step {said + 1} of {LOOP_STEPS.length}: {LOOP_STEPS[said].name}
    </p>
  );
}

/** Hidden until focused: past the stage, to what follows it. Shown in the
 *  air above the rail's heading (the ground's top edge, then the pin's top
 *  pad), level with it on the page's measure, never over it. */
export function SkipLink({ to }: { to: string }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    const target = document.getElementById(to);
    if (!target) return;
    e.preventDefault();
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.scrollIntoView({ block: 'start' });
    target.focus({ preventScroll: true });
  };
  return (
    <a
      href={`#${to}`}
      onClick={onClick}
      className="sr-only focus:not-sr-only focus:absolute focus:left-[calc(max(0px,_(100%_-_1400px)/2)_+_max(4.2vw,_22px))] focus:top-[calc(4svh_+_8px)] focus:z-30 focus:rounded-md focus:bg-bg-panel focus:px-3 focus:py-2 focus:text-base focus:font-semibold focus:text-moss-900 focus:shadow-md"
    >
      Skip the study loop
    </a>
  );
}

/** How far the stacked stage rises under the act's finished map (motion
 *  only: the act hands off its title card before its pin lets go, and the
 *  stage takes the room it leaves; under reduced motion the act is one
 *  screen with no hand-off). 30svh: once the pin lets go the stage's ground
 *  starts within a few lines of the act's last nodes (the act's foot and
 *  its captions are measured in svh). That close, the stage would cover the
 *  title card while it fades, so the stage fades in as the card fades out
 *  (useHandOff without parts). */
export const PULL_UP = 'motion-safe:-mt-[30svh]';
/** The pinned stage's top is where the act's pin ends: a screen up under
 *  the act (the pinned stage exists only with motion allowed). Its track
 *  starts FRAME_ZONE screens higher still (ZONE_TRACK), so the stage is
 *  pinned while the act is: the zone where the act's map moves into the
 *  frame (useHandOff). The section is its own formatting context, so the
 *  track's pull does not merge with its own. Body's placeholder uses it
 *  with TRACK_HEIGHT, the section's height. */
export const PIN_PULL_UP = 'motion-safe:-mt-[100vh]';
/** The pinned stage's track: the zone, then TRACK_HEIGHT (literals, for the
 *  class scanner; a test holds them to FRAME_ZONE and TRACK_HEIGHT). */
export const ZONE_TRACK = '-mt-[100vh] h-[530vh]';
/** The section over the act (its content and ground drawn above the act's
 *  fading foot). */
export const OVER_ACT = 'relative z-1';
/** The stage's ground, a band the width of the page in moss-75, a clear step
 *  from the page's paper and from the frames' panel paper on it. It starts
 *  a little below the section's top (motion only: under reduced motion the
 *  section's own top padding is the air above the heading). */
export const GROUND = cn(
  'pointer-events-none absolute inset-x-0 bottom-0 top-[4svh] bg-moss-75 motion-reduce:top-0',
  // Its top edge eases in from the paper, never a ruled line (owner).
  '[mask-image:linear-gradient(to_bottom,transparent,black_min(16svh,140px))]',
);

/** The moss at the band's foot, carried on under the section after it and
 *  thinned to nothing: the band ends in a long, eased fade into the page's
 *  paper, not a ruled line (owner, 2026-12-08: "it doesn't look good
 *  between the lines"). Eased stops, so no edge shows where the fade
 *  starts or ends. On the wrapper after the stage, under its content. */
export const GROUND_FADE = cn(
  '[background:linear-gradient(to_bottom,var(--color-moss-75),color-mix(in_srgb,var(--color-moss-75)_78%,transparent)_18%,color-mix(in_srgb,var(--color-moss-75)_45%,transparent)_45%,color-mix(in_srgb,var(--color-moss-75)_16%,transparent)_72%,transparent)_top/100%_min(56svh,520px)_no-repeat]',
);
