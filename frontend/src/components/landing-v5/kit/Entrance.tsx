'use client';

/**
 * One entrance per section: the copy group (label, statement, sentence)
 * fades and rises once, the first time it is scrolled to. The frame beside
 * it never has an entrance of its own; its content's explanatory motion is
 * the section's second beat.
 *
 * The contract is FadeIn's (components/landing/anim): visible in the server
 * HTML, hidden only in the layout effect that schedules the reveal (before
 * first paint), never hidden without an IntersectionObserver. Under reduced
 * motion it is an opacity fade with no delay and no travel. Written to the
 * node's data attribute, not React state: no re-render. The CSS is in
 * Entrance.module.css.
 */
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { observeOnce } from '@/components/landing/anim';
import { cn } from '@/lib/cn';
import styles from './Entrance.module.css';

/** Classes for the group and its parts. Put `group` on the element
 *  `useEntrance` arms, and one part class on each child that moves. */
export const ENTER = {
  group: styles.group,
  /** Decoration: fades in place, with the statement. */
  label: cn(styles.part, styles.label),
  /** The lead: fades and rises 14 px over 600 ms. */
  statement: cn(styles.part, styles.statement),
  /** Support: 120 ms later, 8 px. */
  sentence: cn(styles.part, styles.sentence),
  /** Anything after the sentence (a link, a button): 200 ms later, 6 px. */
  after: cn(styles.part, styles.after),
} as const;

/** Arms `ref` (an element carrying ENTER.group) for its one entrance;
 *  `enabled` false leaves it as the server drew it. */
export function useEntrance<T extends HTMLElement>(ref: RefObject<T | null>, enabled = true) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el || typeof IntersectionObserver === 'undefined') return;
    el.dataset.enter = 'armed';
    return observeOnce(el, () => {
      el.dataset.enter = 'in';
    });
  }, [ref, enabled]);
}

/** A block that enters once: a div carrying ENTER.group, armed. Its
 *  children take ENTER's part classes. */
export function Entrance({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEntrance(ref);
  return (
    <div ref={ref} className={cn(ENTER.group, className)}>
      {children}
    </div>
  );
}
