'use client';

/**
 * The desk's one motion (screens variant b): an entrance. The sheets wait in
 * a neat stack in the middle of the desk, the top one square, the rest a
 * little off it and turned; when the desk's top reaches the middle of the
 * window they are dealt onto the desk once, the top sheet first, each on
 * the tokens' ease-out over about a second (--dur-slower + --dur-slow),
 * 100 ms behind the one above it (layout.ts `delay`). Then the desk is
 * still. Nothing pins and nothing follows the scroll.
 *
 * Transforms only, written once for the stack and once for the deal (CSS
 * transitions run it, so a hover or a resize mid-deal never fights it).
 * A keyboard reaching a sheet before the deal puts every sheet at rest at
 * once (`deal(true)`), so its focus ring is drawn where the sheet lies.
 * Off (`active` false: reduced motion) each sheet is simply at rest.
 */
import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import { DESK_H, DESK_W, WINDOWS } from './layout';

const TRAVEL = 'transform calc(var(--dur-slower) + var(--dur-slow)) var(--ease-out)';

/** Where each sheet rests: in its place (its own turn is its sheet's class,
 *  look.ts ROT). */
function rest(wins: (HTMLElement | null)[], animate: boolean) {
  WINDOWS.forEach((w, i) => {
    const el = wins[i];
    if (!el) return;
    el.style.transition = animate ? `${TRAVEL} ${w.delay}ms` : '';
    el.style.transform = 'translate3d(0px, 0px, 0) rotate(0deg)';
  });
}

/** The stack: every sheet moved onto the desk's middle, a little off it
 *  (the desk is a fixed size, so this is arithmetic, not a measurement). */
function stack(wins: (HTMLElement | null)[]) {
  WINDOWS.forEach((w, i) => {
    const el = wins[i];
    if (!el) return;
    const dx = DESK_W / 2 - (w.rect.x + w.rect.w / 2) + w.stack.dx;
    const dy = DESK_H / 2 - (w.rect.y + w.rect.h / 2) + w.stack.dy;
    el.style.transition = '';
    el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) rotate(${w.stack.rot - w.rest}deg)`;
  });
}

export function useAssemble(
  deskRef: RefObject<HTMLElement | null>,
  winsRef: RefObject<(HTMLElement | null)[]>,
  active: boolean,
): (instant?: boolean) => void {
  const dealt = useRef(false);

  const deal = useCallback(
    (instant = false) => {
      if (dealt.current) return;
      dealt.current = true;
      rest(winsRef.current, !instant);
    },
    [winsRef],
  );

  useLayoutEffect(() => {
    const desk = deskRef.current;
    const wins = winsRef.current;
    if (!desk) return;
    if (!active || dealt.current || typeof IntersectionObserver === 'undefined') {
      dealt.current = true;
      rest(wins, false);
      return;
    }
    stack(wins);
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          deal();
        }
      },
      { rootMargin: '0px 0px -50% 0px' },
    );
    io.observe(desk);
    return () => io.disconnect();
  }, [deskRef, winsRef, active, deal]);

  return deal;
}
