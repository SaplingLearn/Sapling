'use client';

/**
 * Screens, variant c: "Everything a course needs." as a crop rail, after
 * Apple's caption-tile rails (research_notes/Award components catalog/
 * screens_showcase.md, rank 3), rebuilt so it fixes what sank the first
 * rail: no full-app screenshots shrunk to 62% with the sidebar in every
 * shot, no equal frames, no arrows as the only way across, no name-only
 * captions.
 *
 *   Around the loop
 *   Everything a course needs.          (D3)
 *   The same sample semester, on the app’s own pages.
 *   ┌────────────────────────┐ ┌──────────┐ ┌────────────────────────┐ ┌──
 *   │ Month view, Exam 2 ... │ │  50%     │ │ Library cards ...      │ │
 *   │ (runs off the edges)   │ │  ▪▪▪▪▪   │ │ (runs off the edges)   │ │
 *   └────────────────────────┘ └──────────┘ └────────────────────────┘ └──
 *   Calendar. Every exam ...   Study. How...  Library. Every file ...
 *   ━━━━━━━━──────────────────────────────────────────────  (‹) (›)
 *
 * Five pages, each its one telling detail at the app's own size, on the
 * real component and the sample semester's Saturday (after the loop's quiz,
 * so the readiness figure and the flashcard set have Eigenvalues where Grow
 * left it): the calendar's month, the study hub's readiness for Exam 2, the
 * Library's cards, the Exam 2 flashcard set, the grade projector. Wide
 * tiles (696 px) hold a piece of a page running off their edges; narrow ones
 * (372 px) a single component in the middle. The row starts on the page's
 * measure and runs off the right edge, the next tile peeking; on a phone
 * the tiles are most of the screen wide.
 *
 * Motion: only the reader's. The copy has the kit's one entrance; the tiles
 * none (the kit's rule: a piece beside the copy never enters on its own).
 * Native scroll, a mouse drag that settles on a tile, paddles that bring
 * the next tile to the start (instant under reduced motion).
 *
 * Accessibility: one h2; the row is a list of figures, each focusable and
 * named by its caption, its picture one image with a sentence; the arrows,
 * Home and End walk the tiles; the paddles say when there is nowhere to go
 * (aria-disabled, so focus never drops).
 */
import { useRef } from 'react';
import { ENTER, LABEL, SECTION_Y, SENTENCE, WRAP, D3, useEntrance } from '../../../../kit';
import { cn } from '@/lib/cn';
import { Rail } from './c/Rail';
import type { SlotProps } from '../types';

const ID = 'screens';

export function Variant(_props: SlotProps) {
  const copyRef = useRef<HTMLDivElement>(null);
  useEntrance(copyRef);
  return (
    <section id={ID} aria-labelledby={`${ID}-title`} className={cn('relative z-1', SECTION_Y)} data-testid="landing-screens-c">
      <div ref={copyRef} className={cn(WRAP, ENTER.group, 'flex flex-col items-start gap-4')}>
        <p className={cn(LABEL, ENTER.label)}>Around the loop</p>
        <h2 id={`${ID}-title`} className={cn(D3, ENTER.statement, 'max-w-[26ch]')}>
          Everything a course needs.
        </h2>
        <p className={cn(SENTENCE, ENTER.sentence, 'max-w-[44ch]')}>The same sample semester, on the app’s own pages.</p>
      </div>
      <div className="mt-[clamp(32px,_5vh,_56px)]">
        <Rail id={ID} />
      </div>
    </section>
  );
}
