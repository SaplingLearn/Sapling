'use client';

import { useEffect, useState, type RefObject } from 'react';

/** True while the element is on screen and the visitor allows motion: the
 *  landing's looping pieces (the study guide recording, the squirrel) play
 *  only then. `threshold`: how much of it must show (0..1; by default any
 *  of it). */
export function useOnScreenMotion(ref: RefObject<Element | null>, threshold = 0): boolean {
  const [running, setRunning] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    let seen = false;
    const decide = () => setRunning(seen && !reduce.matches);
    const io = new IntersectionObserver(
      ([entry]) => {
        seen = entry.isIntersecting && entry.intersectionRatio >= threshold;
        decide();
      },
      { threshold },
    );
    io.observe(el);
    reduce.addEventListener('change', decide);
    return () => {
      io.disconnect();
      reduce.removeEventListener('change', decide);
    };
  }, [ref, threshold]);
  return running;
}
