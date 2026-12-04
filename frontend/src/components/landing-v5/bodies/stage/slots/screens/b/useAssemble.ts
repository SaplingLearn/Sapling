'use client';

/**
 * The desk's one motion (screens variant b): an entrance. The sheets wait in
 * a neat stack in the middle of the desk, the top one square, the rest a
 * little off it and turned; when the desk is well into the window (its top
 * past 70% of the window's height) they are dealt onto the desk once, the
 * top sheet first, each on the tokens' ease-out over about a second
 * (--dur-slower + --dur-slow), a sheet's own delay (layout.ts) apart. Then
 * the desk is still. Nothing pins and nothing follows the scroll.
 *
 * Transforms only, written once for the stack and once for the deal (CSS
 * transitions run it, so a hover or a resize mid-deal never fights it).
 * A keyboard reaching a sheet before the deal puts every sheet at rest at
 * once (`deal(true)`), so its focus ring is drawn where the sheet lies.
 * Off (`active` false: reduced motion) each sheet is simply at rest.
 */
import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import { WINDOWS } from './layout';

/** A sheet's delay (a fraction, layout.ts) in milliseconds. */
const DELAY_MS = 1500;
const TRAVEL = 'transform calc(var(--dur-slower) + var(--dur-slow)) var(--ease-out)';

/** Where each sheet rests: its own slight turn, nothing else. */
function rest(wins: (HTMLElement | null)[], animate: boolean) {
  WINDOWS.forEach((w, i) => {
    const el = wins[i];
    if (!el) return;
    el.style.transition = animate ? `${TRAVEL} ${Math.round(w.delay * DELAY_MS)}ms` : '';
    el.style.transform = `translate3d(0px, 0px, 0) rotate(${w.rest}deg)`;
  });
}

/** The stack: every sheet moved onto the desk's middle, a little off it. */
function stack(desk: HTMLElement, wins: (HTMLElement | null)[]) {
  const W = desk.clientWidth;
  const H = desk.clientHeight;
  WINDOWS.forEach((w, i) => {
    const el = wins[i];
    if (!el) return;
    const dx = (0.5 - (w.rect.x + w.rect.w / 2)) * W + w.stack.dx;
    const dy = (0.5 - (w.rect.y + w.rect.h / 2)) * H + w.stack.dy;
    el.style.transition = '';
    el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) rotate(${w.stack.rot}deg)`;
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
    stack(desk, wins);
    const onResize = () => {
      if (!dealt.current) stack(desk, wins);
    };
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          deal();
        }
      },
      { rootMargin: '0px 0px -30% 0px' },
    );
    io.observe(desk);
    window.addEventListener('resize', onResize);
    return () => {
      io.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [deskRef, winsRef, active, deal]);

  return deal;
}
