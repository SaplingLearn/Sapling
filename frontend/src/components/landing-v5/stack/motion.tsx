'use client';

/**
 * The stacked landing page's motion. The brand asks for motion that is slow
 * and purposeful (design-system/brand.md): things fade and rise into place,
 * nothing bounces or flashes. So there is little of it: a headline's words
 * rise once, the first time it is scrolled to, and the live pieces of the
 * product (the graph settling, the tutor answering) move as they do in the
 * app. Everything here is still, and complete, under reduced motion.
 */
import { Fragment, useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { observeOnce, prefersReducedMotion } from '@/components/landing/anim';

/**
 * Marks `ref` for a one-time entrance: `data-arrive="armed"` before the
 * first paint, `"in"` the first time it is scrolled into view. Classes on
 * its children (through the `group/arrive` class) do the rest. Written to
 * the node, like `FadeIn`: no state, so no re-render. Never armed under
 * reduced motion or without an IntersectionObserver, so nothing is ever
 * left hidden.
 */
export function useArrival<T extends HTMLElement>(ref: RefObject<T | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion() || typeof IntersectionObserver === 'undefined') return;
    el.dataset.arrive = 'armed';
    return observeOnce(el, () => {
      el.dataset.arrive = 'in';
    });
  }, [ref]);
}

/** The gap between one word's rise and the next, ms. */
const WORD_STAGGER_MS = 45;

/**
 * Text whose words rise out of the line, one after another, when the
 * `group/arrive` element they are in arrives. `from` continues the stagger
 * after an earlier run.
 */
export function Words({ text, from = 0 }: { text: string; from?: number }) {
  return text.split(' ').map((word, i) => (
    <Fragment key={`${word}-${i}`}>
      {/* The outer span is the mask; its padding keeps ascenders, descenders
          and an italic's lean from being cut at the tight line height. */}
      <span className="-mx-[0.05em] -my-[0.16em] inline-block overflow-hidden px-[0.05em] py-[0.16em] align-bottom">
        <span
          style={{ transitionDelay: `${(from + i) * WORD_STAGGER_MS}ms` }}
          className="inline-block [transition:translate_900ms_var(--ease-out),_opacity_500ms_ease] group-data-[arrive=armed]/arrive:translate-y-[115%] group-data-[arrive=armed]/arrive:opacity-0 group-data-[arrive=armed]/arrive:[transition:none]"
        >
          {word}
        </span>
      </span>
      {' '}
    </Fragment>
  ));
}

/** How many words `text` splits into, for continuing a stagger. */
export const wordCount = (text: string) => text.split(' ').length;

/**
 * True once `ref` has come within `margin` of the window (and from then on).
 * The page's live pieces mount on it, so their code and their work wait
 * until the reader is nearly there; with `margin` "0px" it says the piece is
 * on screen, which is when a replay should start. True at once where there
 * is no IntersectionObserver.
 */
export function useNearby<T extends HTMLElement>(ref: RefObject<T | null>, margin = '60% 0px') {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      const id = requestAnimationFrame(() => setNear(true));
      return () => cancelAnimationFrame(id);
    }
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setNear(true);
      io.disconnect();
    }, { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, margin]);
  return near;
}
