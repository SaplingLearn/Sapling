'use client';

/**
 * The navbar's two colour states, and the scroll rule that picks between them.
 *
 * Every value here is lifted verbatim from `renderVals()` in
 * `Sapling Landing v5.dc.html`, which builds the full two-theme table —
 * and then never uses the dark half, because the scroll handler hardwires
 * `const wantDark = false`.
 *
 * We wired it up while the graph act sat on a dark ground. That act moved
 * onto the light ground, so the page now pins `NAV_LIGHT` and nothing calls
 * `useNavDark` — the table and the scroll rule are kept here, working, for
 * whenever a full-bleed dark section returns. The rule: whichever section
 * owns the vertical centre of the viewport decides the theme.
 *
 * Do not wire it to the stage body's guardrails band (slots/trust, the one
 * dark slab). That band is inset from the window's edges, so an inverted
 * bar would hang past it, and a clear bar over it failed AA (the wordmark
 * 1.52:1, Sign In 2.09:1 on leaf-800) and ran into its label. Past the hero
 * the bar stands on its own solid ground instead (`useNavSolid`), so the
 * light theme is right wherever the bar is shown.
 */

import { useEffect, useState, type RefObject } from 'react';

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

/** The three sections that sit on the dark ground. */
const DARK_SECTIONS = ['act-graph', 'act-ingest', 'act-tutor'];

/**
 * True while the viewport's vertical centre sits inside a dark act.
 *
 * Reads layout on scroll, but only `getBoundingClientRect()` on at most
 * three elements and only when the flag would actually change — the
 * transitions themselves are CSS, so there is no per-frame work here.
 */
export function useNavDark(enabled = true): boolean {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let raf = 0;

    const read = () => {
      raf = 0;
      const mid = window.innerHeight / 2;
      const inDark = DARK_SECTIONS.some((id) => {
        const el = document.getElementById(id);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.top <= mid && r.bottom >= mid;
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

/**
 * True once the hero has scrolled out from under the bar. From there the
 * bar stands on its own solid ground (Navbar: the page's colour and a
 * hairline, no glass, no blur) wherever it is shown, so nothing that
 * scrolls beneath it shows through when it comes back on a scroll up: not
 * the guardrails band's dark slab, not a section's label. Over the hero it
 * stays clear, as the hero is drawn for it.
 *
 * The hero is the first section in the bar's own parent (the landing
 * root); without one, most of a screen scrolled stands in for it. One rect
 * read per frame while scrolling; state changes only when the answer does.
 */
export function useNavSolid(navRef: RefObject<HTMLElement | null>): boolean {
  const [solid, setSolid] = useState(false);

  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      const nav = navRef.current;
      const hero = nav?.parentElement?.querySelector(':scope > section');
      const next = hero
        ? hero.getBoundingClientRect().bottom <= (nav?.offsetHeight ?? 0)
        : window.scrollY > window.innerHeight * 0.6;
      setSolid((was) => (was === next ? was : next));
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    queue();
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', queue);
    };
  }, [navRef]);

  return solid;
}
