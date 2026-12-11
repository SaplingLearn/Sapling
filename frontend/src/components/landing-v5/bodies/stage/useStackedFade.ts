'use client';

/**
 * The stacked stage's entrance (StackedLoop, through useHandOff without
 * parts): no frame and no zone, so the stage simply fades in once the act's
 * title card has gone, over the first stretch of its rise.
 */
import { useEffect, type RefObject } from 'react';
import { clamp01 } from '../../kit/constellationBeats';
import { CARD_GONE, stackedShownAt } from './handOffTimeline';

export function useStackedFade(sectionRef: RefObject<HTMLElement | null>, on: boolean, actId: string) {
  useEffect(() => {
    const section = sectionRef.current;
    const act = document.getElementById(actId);
    if (!on || !section || !act) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0;
    const measure = () => {
      raf = 0;
      if (still.matches) {
        section.style.opacity = '';
        return;
      }
      const r = act.getBoundingClientRect();
      const span = Math.max(1, r.height - window.innerHeight);
      const past = -r.top - CARD_GONE * span;
      const p = clamp01(past / Math.max(1, section.getBoundingClientRect().top + past));
      const shown = stackedShownAt(clamp01(-r.top / span), p);
      section.style.opacity = shown >= 0.999 ? '' : shown.toFixed(3);
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    still.addEventListener('change', queue);
    queue();
    return () => {
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', queue);
      still.removeEventListener('change', queue);
      cancelAnimationFrame(raf);
      section.style.opacity = '';
    };
  }, [sectionRef, on, actId]);
}
