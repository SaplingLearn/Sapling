'use client';

/**
 * One spec group's entrance: armed before first paint, then "in" the first
 * time it is scrolled to (the kit's contract: the server HTML is the
 * finished sheet; nothing hides without an IntersectionObserver to reveal
 * it). Under reduced motion it is never armed, so the sheet is simply there:
 * a still, complete version. Written to the node's data attribute, not
 * React state, so it costs no render.
 */
import { useLayoutEffect, type RefObject } from 'react';
import { observeOnce, prefersReducedMotion } from '@/components/landing/anim';

export function useSheetEntrance<T extends HTMLElement>(ref: RefObject<T | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined' || prefersReducedMotion()) return;
    el.dataset.enter = 'armed';
    return observeOnce(el, () => {
      el.dataset.enter = 'in';
    });
  }, [ref]);
}
