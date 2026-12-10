'use client';

/**
 * Smooth scrolling on the landing (Lenis, lenis.dev; owner, 2026-12-08): a
 * wheel or a trackpad glides the page instead of stepping it. Lenis moves
 * the window's own scroll position, so every sticky pin, scroll-driven CSS
 * timeline and scroll listener on the page works unchanged. Touch keeps the
 * platform's own scrolling (Lenis's default), and with reduced motion asked
 * for Lenis leaves the wheel alone (`respectReducedMotion`, its default).
 *
 * The page locks its scroll with overflow hidden on <body> (the intro, the
 * explore mode, every dialog's useScrollLock). Lenis stops while that lock
 * is on, so a wheel over a dialog's backdrop moves nothing behind it. A
 * dialog's own content (aria-modal) and anything scrollable inside the page
 * scroll natively (`prevent`, `allowNestedScroll`).
 */
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { useEffect } from 'react';

function locked() {
  const style = document.body.style;
  return style.overflowY === 'hidden' || style.overflow === 'hidden';
}

export function useSmoothScroll() {
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const lenis = new Lenis({
      autoRaf: true,
      anchors: true,
      allowNestedScroll: true,
      prevent: (node) => node.getAttribute('aria-modal') === 'true',
    });
    const sync = () => (locked() ? lenis.stop() : lenis.start());
    const watch = new MutationObserver(sync);
    watch.observe(document.body, { attributes: true, attributeFilter: ['style'] });
    sync();
    return () => {
      watch.disconnect();
      lenis.destroy();
    };
  }, []);
}
