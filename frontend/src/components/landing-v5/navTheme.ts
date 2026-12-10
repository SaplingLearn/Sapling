'use client';

/**
 * The navbar's two colour states, and the scroll rule that picks between them.
 *
 * Every value here is lifted verbatim from `renderVals()` in
 * `Sapling Landing v5.dc.html`, which builds the full two-theme table —
 * and then never uses the dark half, because the scroll handler hardwires
 * `const wantDark = false`.
 *
 * We wired it up while the graph act sat on a dark ground; that act moved
 * onto the light ground and the page pinned `NAV_LIGHT` for a while. The
 * body's colour bands (bodies/stage/bands.module.css) are full-bleed dark
 * grounds again, so the page asks `useNavDark`. The rule: the ground under
 * the bar's own row decides (the bar is Sign In alone, held in the window's
 * corner; it used to be the window's centre, for a bar across the page).
 *
 * Do not wire it to the stage body's guardrails band (slots/trust, the one
 * dark slab). That band is inset from the window's edges, so an inverted
 * bar would hang past it, and a clear bar over it failed AA (the wordmark
 * 1.52:1, Sign In 2.09:1 on leaf-800) and ran into its label. The row now
 * stays at the top of the page (Navbar), over the hero only, so the light
 * theme is right wherever it is shown.
 */

import { useEffect, useState } from 'react';

export interface NavTheme {
  /** Resting link colour. */
  ink: string;
  /** Hover / current-page colour. */
  inkHi: string;
  /** CSS filter on the wordmark. Dark grounds flatten its two greens to one
   *  near-white; both values name the same two functions so the swap tweens. */
  logoFilter: string;
  rule: string;
  pillBorder: string;
  pillBg: string;
  pillFg: string;
  btnBg: string;
  btnFg: string;
  /** Box-shadow for the filled controls (Get Started, the Ko-fi pill). Ours, not the source's. */
  lift: string;
}

export const NAV_LIGHT: NavTheme = {
  ink: '#697062',
  inkHi: '#191F13',
  logoFilter: 'brightness(1) invert(0)',
  rule: 'rgba(25,31,19,0.14)',
  pillBorder: 'rgba(25,31,19,0.14)',
  pillBg: 'rgba(253,252,249,0.72)',
  pillFg: '#191F13',
  btnBg: '#445D22',
  btnFg: '#fff',
  lift: '0 1px 2px rgba(25,31,19,0.14), 0 6px 16px -4px rgba(25,31,19,0.28)',
};

export const NAV_DARK: NavTheme = {
  ink: 'rgba(223,232,213,0.62)',
  inkHi: '#F5F9F2',
  logoFilter: 'brightness(0) invert(0.93)',
  rule: 'rgba(223,232,213,0.2)',
  pillBorder: 'rgba(223,232,213,0.2)',
  pillBg: 'rgba(255,255,255,0.06)',
  pillFg: '#EDF2E9',
  btnBg: '#EDF2E9',
  btnFg: '#1F2D0D',
  lift: '0 1px 2px rgba(0,0,0,0.3), 0 6px 16px -4px rgba(0,0,0,0.5)',
};

/** The page's dark grounds (the body's colour bands mark themselves). */
const DARK_GROUNDS = '[data-band="dark"]';

/** The bar's held row (Navbar HELD): Sign In, in the window's corner. The
 *  ground under its middle is the one it is read on. */
const NAV_ROW = '.ld-nav-actions';
/** That middle, down from the window's top (px), where the row is not on
 *  the page to be measured. */
export const NAV_LINE = 40;

/**
 * True while a dark ground is under the bar's row.
 *
 * Reads layout on scroll, but only `getBoundingClientRect()` on the few
 * marked grounds and only when the flag would actually change — the
 * transitions themselves are CSS, so there is no per-frame work here.
 */
export function useNavDark(enabled = true): boolean {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let raf = 0;

    const read = () => {
      raf = 0;
      const row = document.querySelector(NAV_ROW)?.getBoundingClientRect();
      const line = row && row.height > 0 ? row.top + row.height / 2 : NAV_LINE;
      const inDark = [...document.querySelectorAll(DARK_GROUNDS)].some((el) => {
        const r = el.getBoundingClientRect();
        return r.top <= line && r.bottom >= line;
      });
      setDark((prev) => (prev === inDark ? prev : inDark));
    };

    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };

    read();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [enabled]);

  return dark;
}
