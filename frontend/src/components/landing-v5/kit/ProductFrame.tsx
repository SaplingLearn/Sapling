'use client';

/**
 * The frame every real app component sits in on the landing page. It owns
 * everything around the component that would otherwise differ per section:
 *
 *   - one solid surface (the app's own paper, a hairline border, the brand's
 *     largest radius), no glass, no wash, no entrance of its own;
 *   - a reserved box per breakpoint (`reserve`), so nothing shifts when the
 *     component's chunk arrives; with `size="grow"` the reserve is a floor
 *     and the box grows to its content (a transcript that reserves its own
 *     finished height);
 *   - a lazy mount: the component mounts the first time the frame comes
 *     within a screen, and when it is far again it is kept, state and all,
 *     but stopped (React's <Activity mode="hidden">: its effects, timers and
 *     replays stop), unless `offscreen="keep"`;
 *   - a touch policy: `interactive`, or `scroll-through`, where a finger on
 *     the frame scrolls the page and controls that need a fine pointer
 *     (the FINE_ONLY class) are hidden on touch screens;
 *   - a role: `operable` (in the accessibility tree, as a named group with a
 *     one-sentence description) or `illustrative` (one image with a name and
 *     a one-sentence description; the inside is inert and hidden);
 *   - the stage state (types.ts), handed to the component so it can start its
 *     one explanatory motion when the frame is half in view, and render its
 *     end state under reduced motion;
 *   - keyboard reach: an operable frame that has not mounted yet holds its
 *     place in the tab order with a stand-in ("Go to the quiz", shown when
 *     focused). Focusing it mounts the frame, brings it into view and hands
 *     focus to the frame's first control that is shown, enabled and not
 *     inert, once there is one; if none comes, focus stays on the stand-in.
 *     So Tab from the act's skip link reaches every frame in order.
 */
import { Activity, useId, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { useStage } from './stage';
import type { StageState } from './types';
import { useFocusHandOff } from './useFocusHandOff';

/** Hide a control on touch screens (a frame whose touch policy is
 *  scroll-through puts it on controls that need a fine pointer). */
export const FINE_ONLY = '[@media(pointer:coarse)]:hidden';

/** The frame's surface, for anything that must match it. */
export const FRAME_SURFACE = 'rounded-xl border border-border bg-bg shadow-sm';

export interface ProductFrameProps {
  /** The frame's accessible name: what the component is ("Knowledge graph"). */
  name: string;
  /** One sentence saying what is on it, for a reader who cannot see it. */
  summary: string;
  role: 'operable' | 'illustrative';
  touch: 'interactive' | 'scroll-through';
  /** Tailwind classes that size the box at every breakpoint before anything
   *  is in it: a height, a min-height or an aspect ratio, e.g.
   *  'h-[clamp(420px,_62svh,_620px)]' or 'aspect-[4/5] sm:aspect-[16/10]'. */
  reserve: string;
  /** `fixed` (default): the box is the reserve and the component fills it.
   *  `grow`: the reserve is a minimum (use min-h classes) and the box takes
   *  the component's own height. */
  size?: 'fixed' | 'grow';
  /** `pause` (default): far away, the component is hidden and stopped with
   *  its state kept (fixed frames only). `keep`: it stays mounted and
   *  running (a component that must not be re-laid-out on return, like the
   *  graph). */
  offscreen?: 'pause' | 'keep';
  /** Mount now, without waiting to be near (default false): a frame inside
   *  a horizontal rail, where the window's observer cannot see past the
   *  rail's clipped edge, mounts when its rail is near instead. */
  eager?: boolean;
  className?: string;
  /** Classes for the inner box the component fills (padding, flex). */
  innerClassName?: string;
  testid?: string;
  /** The real component, given the stage state. Not called while the frame
   *  has never been near. */
  children: (stage: StageState) => ReactNode;
}

export function ProductFrame({
  name,
  summary,
  role,
  touch,
  reserve,
  size = 'fixed',
  offscreen = 'pause',
  eager = false,
  className,
  innerClassName,
  testid,
  children,
}: ProductFrameProps) {
  const ref = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const { stage, seen } = useStage(ref);
  const summaryId = useId();
  const illustrative = role === 'illustrative';
  const [asked, setAsked] = useState(false);
  const mounted = seen || asked || eager;
  const { standInRef, pending, onStandInFocus, onStandInBlur } = useFocusHandOff(innerRef, mounted, () => setAsked(true));
  // A growing box takes its height from the component, so hiding it would
  // collapse the box: a grow frame always keeps its component shown (its
  // component pauses its own motion off screen through the stage state).
  const hidden = stage === 'far' && offscreen === 'pause' && size === 'fixed';

  return (
    <div
      ref={ref}
      data-testid={testid}
      data-stage={stage}
      data-touch={touch}
      role={illustrative ? 'img' : 'group'}
      aria-label={name}
      aria-describedby={summaryId}
      className={cn('relative overflow-hidden', size === 'grow' && 'flex flex-col', FRAME_SURFACE, reserve, className)}
    >
      <span id={summaryId} hidden>
        {summary}
      </span>
      {!illustrative && (!mounted || pending) && (
        <button
          ref={standInRef}
          type="button"
          data-frame-stand-in
          onFocus={onStandInFocus}
          onBlur={onStandInBlur}
          className="sr-only z-10 cursor-pointer border-0 focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:rounded-md focus:bg-bg-panel focus:px-3 focus:py-2 focus:text-base focus:font-semibold focus:text-moss-900 focus:shadow-md"
        >
          Go to the {name.toLowerCase()}
        </button>
      )}
      <div
        ref={innerRef}
        inert={illustrative || undefined}
        aria-hidden={illustrative || undefined}
        className={cn(
          size === 'fixed' ? 'absolute inset-0' : 'relative flex flex-1 flex-col',
          touch === 'scroll-through' && '[@media(pointer:coarse)]:pointer-events-none',
          innerClassName,
        )}
      >
        {mounted && <Activity mode={hidden ? 'hidden' : 'visible'}>{children(stage)}</Activity>}
      </div>
    </div>
  );
}
