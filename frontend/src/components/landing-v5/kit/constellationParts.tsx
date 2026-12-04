'use client';

/**
 * The act's small parts (kit/Constellation): the names the scene moves, and
 * the skip link past the pinned scroll.
 */
import type { MouseEvent, RefObject } from 'react';
import type { Constellation as Scene } from '@/lib/landing/engine/constellation/scene';
import { cn } from '@/lib/cn';

/** What the act hands a page that moves its finished map into a frame
 *  (Constellation `handoff="frame"`, `port`): its section, its pinned
 *  screen (the picture and its names), the parts round the picture (the
 *  progress ticks, the captions' foot) and the scene once it has loaded. */
export interface ActPort {
  section: HTMLElement;
  screen: HTMLElement;
  ticks: HTMLElement | null;
  foot: HTMLElement | null;
  scene: Scene | null;
}

/** The names the scene moves (course codes, then a few concepts); the scene
 *  writes their place and opacity. A phone's frame has room for the course
 *  codes only. Names in `skip` are never shown (their places crowd a
 *  course code or another name). With `twins` (a frame hand-off) each name
 *  has a twin the scene sets in the real graph's face, centred on it, to
 *  take over as the name moves onto the real one. */
export function ConstellationLines({
  labels,
  refs,
  skip,
  twins = false,
}: {
  labels: readonly { text: string; hub: boolean }[];
  refs: RefObject<(HTMLSpanElement | null)[]>;
  skip?: ReadonlySet<string>;
  twins?: boolean;
}) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {labels.map((label, i) => (
        <span
          key={label.text}
          ref={(el) => { refs.current[i] = el; }}
          className={cn(
            'absolute left-0 top-0 whitespace-nowrap opacity-0 [text-shadow:0_0_6px_var(--ld-page),_0_0_2px_var(--ld-page)] [will-change:transform,opacity]',
            label.hub ? 'text-base font-semibold text-moss-900 sm:text-lg' : 'hidden text-base text-moss-700 sm:inline',
            skip?.has(label.text) && 'hidden sm:hidden',
          )}
        >
          {twins ? (
            <>
              <span data-own>{label.text}</span>
              <span data-twin className="absolute left-1/2 top-0 -translate-x-1/2 opacity-0">
                {label.text}
              </span>
            </>
          ) : (
            label.text
          )}
        </span>
      ))}
    </div>
  );
}

/**
 * "Skip the animation": hidden until focused, it moves focus (and the view)
 * past the act, to `skipTo` or else to whatever follows the section.
 */
export function SkipLink({ sectionRef, skipTo }: { sectionRef: RefObject<HTMLElement | null>; skipTo?: string }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    const target = skipTo ? document.getElementById(skipTo) : sectionRef.current?.nextElementSibling;
    if (!(target instanceof HTMLElement)) return;
    e.preventDefault();
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.scrollIntoView({ block: 'start' });
    target.focus({ preventScroll: true });
  };
  return (
    <a
      href={skipTo ? `#${skipTo}` : '#'}
      onClick={onClick}
      className="sr-only focus:not-sr-only focus:absolute focus:left-[max(4.2vw,_22px)] focus:top-24 focus:z-30 focus:rounded-md focus:bg-bg-panel focus:px-3 focus:py-2 focus:text-base focus:font-semibold focus:text-moss-900 focus:shadow-md"
    >
      Skip the animation
    </a>
  );
}
