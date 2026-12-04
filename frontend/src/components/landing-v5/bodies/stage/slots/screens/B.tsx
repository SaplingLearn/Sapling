'use client';

/**
 * App screens, variant b: the desk. The app's pages shown as pictures, as
 * one composed picture: six sheets lying overlapped on a desk like papers,
 * each the top of one page at the page's own size (Study, Calendar, Library,
 * Flashcards, Study guides, Grades), cropped by the sheet's edge under a
 * strip with the page's name, all on the sample semester three days before
 * MA 242's Exam 2, the calendar in front. Rank 2 of research_notes/Award
 * components catalog/screens_showcase.md (§5), against the rail it replaces:
 * no sidebar in any sheet, nothing shrunk, mixed sizes, one front sheet.
 *
 *   More of the app                                (label)
 *   Everything a course needs.                     (D3)
 *   Six pages of the sample semester, …            (sentence)
 *   ┌Study───────┐                           ┌Library┐
 *   │      ┌Calendar (front)──────────────┐  │       │
 *   └──────│ Next week · Exam 2 · In 3 days│  └───────┘
 *   ┌Flashcards┐  ┌Study guides──┐┌Grades──────────┐
 *   └──────────┘  └──────────────┘└────────────────┘
 *
 * Motion (motion allowed): once, as the desk comes into view, the sheets
 * are dealt from a neat stack onto the desk (useAssemble), the top sheet first,
 * then the desk is still. Hover or focus lifts a sheet in place.
 * Reduced motion: the finished desk, still. Under 1024 px: the pile
 * (Pile.tsx), each page in its own phone layout.
 *
 * Honesty: every sheet is the app's own components on fixture data (no
 * screenshot: the gallery's are from before the redesign). Its words are
 * sample data, as the stage's are, and the sentence says so. The study
 * guide and the readiness figure follow the visitor's own quiz above (the
 * thread store), as Grow does.
 */
import { useRef } from 'react';
import { ENTER, LABEL, SENTENCE, WRAP, D3, useEntrance } from '@/components/landing-v5/kit';
import { cn } from '@/lib/cn';
import { useThreadMastery } from '@/lib/landing/thread';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import type { SlotProps } from '../types';
import { Desk } from './b/Desk';
import { DESK_BOX, FRAME } from './b/look';
import { Pile } from './b/Pile';

const ID = 'app-pages';

export function Variant(_props: SlotProps) {
  const copyRef = useRef<HTMLDivElement>(null);
  useEntrance(copyRef);
  const reducedMotion = usePrefersReducedMotion();
  const store = useThreadMastery();

  return (
    <section id={ID} aria-labelledby={`${ID}-title`} className="relative z-1" data-testid="screens-desk">
      <div className={FRAME}>
        <div ref={copyRef} className={cn(WRAP, ENTER.group, 'flex flex-col gap-4')}>
          <p className={cn(LABEL, ENTER.label)}>More of the app</p>
          <h2 id={`${ID}-title`} className={cn(D3, ENTER.statement, 'max-w-[20ch] lg:max-w-none')}>
            Everything a course needs.
          </h2>
          <p className={cn(SENTENCE, ENTER.sentence)}>Six pages of the sample semester, three days before Exam 2.</p>
        </div>
        <div className={cn(WRAP, DESK_BOX)}>
          <Desk active={!reducedMotion} store={store} className="h-full" />
        </div>
        <div className={cn(WRAP, 'lg:hidden')}>
          <Pile store={store} />
        </div>
      </div>
    </section>
  );
}
