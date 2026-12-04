'use client';

/**
 * Screens, variant c: "Everything a course needs." as a crop rail, after
 * Apple's caption-tile rails (research_notes/Award components catalog/
 * screens_showcase.md, P3 and rank 3), rebuilt so it fixes what sank the
 * first rail: no full-app screenshots shrunk to 62% with the sidebar in
 * every shot, no equal frames, no arrows as the only way across, no
 * name-only captions.
 *
 *   Around the loop
 *   Everything a course needs.          (D3)
 *   What to learn first, what to do today, your files read for you, …
 *   ┌──────────────────┐ ┌──────────┐ ┌────────────────────────┐ ┌──
 *   │ Roadmap, its two │ │  Today's │ │ Library cards, run off │ │
 *   │ columns whole    │ │  plan    │ │ the edges              │ │
 *   └──────────────────┘ └──────────┘ └────────────────────────┘ └──
 *   See what comes first. A plan for…   Upload once. …
 *   ━━━━━━━━──────────────────────────────────────────────  (‹) (›)
 *
 * Four corners of the app the page has not shown yet (the loop shows the
 * graph, tutor and quiz), each its one telling detail at the app's own
 * size, on the real component and the sample semester's Saturday 17
 * October, after the loop's quiz: the Study roadmap, the dashboard's plan,
 * the Library, the daily goal (lib/landing/slots/screens-c). The roadmap
 * (580 px) shows its two columns whole; the wide tile (696 px) holds a piece
 * of a page running off its edges; narrow ones (336 px) a column of cards in
 * the middle. The row starts on the page's measure and runs off the right
 * edge, two and a half tiles on a wide first screen; on a phone the tiles
 * are most of the screen wide, the next one peeking.
 *
 * Motion: only the reader's. Native scroll (snapping on touch), a mouse drag
 * that settles on a tile in its direction, paddles and arrow keys that bring the next tile to the
 * start (instant under reduced motion). The copy has the kit's one entrance.
 *
 * Accessibility: one h2; the row is a named, focusable scroll region holding
 * a list of figures, each named by its caption, its picture one image with a
 * sentence; the paddles say when there is nowhere to go (aria-disabled, so
 * focus never drops).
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
        <p className={cn(SENTENCE, ENTER.sentence, 'max-w-[48ch]')}>What to learn first, what to do today, your files read for you, and the time you put in.</p>
      </div>
      <div className="mt-[clamp(32px,_5vh,_56px)]">
        <Rail id={ID} />
      </div>
    </section>
  );
}
