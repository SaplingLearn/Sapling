'use client';

/**
 * "Everything else", variant C: rapid-fire lines with real pieces (after
 * Jeton's display stack of question-and-answer lines, Awwwards SOTD Jan
 * 2025, and Wispr Flow's list beside one held demo card). One label, then
 * four display lines, each a question and its answer, each a fact the app
 * backs (c/lines.ts says where in the code), each with a 1:1 crop of the
 * real component that proves it (c/Crop.tsx).
 *
 * Wide windows (lg and up), native scroll, nothing pinned:
 *
 *   Also in Sapling
 *   ┌──────────────────────────┐   ┌──────────────────────────┐
 *   │ Exam dates?              │   │                          │
 *   │ Read off your syllabus.  │   │  the active line's crop  │  sticky:
 *   ├──────────────────────────┤   │  (one at a time, held at │  the window's
 *   │ Study guides?      muted │   │  the window's middle)    │  middle
 *   │ More room where …        │   │                          │
 *   ├──────────────────────────┤   └──────────────────────────┘
 *   │ Flashcards?        muted │
 *   ├──────────────────────────┤
 *   │ Notes?             muted │
 *   └──────────────────────────┘
 *
 * Each line stands in a block about two fifths of a window tall, the
 * blocks edge to edge; the block holding the window's middle is the active line
 * (c/useActiveLine). The active line is moss-900; the others recede to
 * moss-500 (4.6:1 on the page, so still text anyone can read; never an
 * opacity dim). The crops stand in one cell of the sticky column; the active
 * one is shown. A change is one gesture: the leaving crop goes the way the
 * page is moving (up when scrolling down) and fades in --dur, the arriving
 * one comes from the other side 80 ms later and settles over --dur-slower,
 * both on --ease-out, as CSS transitions, so a fast scroll retargets them
 * instead of queueing. Reduced motion: no travel, only the fade (and the
 * app-wide reset shortens that), and the flashcard does not turn.
 *
 * Phones: every line in full colour, each followed by its crop in the flow.
 */
import { useRef } from 'react';
import { D3, ENTER, LABEL, SECTION_Y_TIGHT, WRAP, useEntrance } from '@/components/landing-v5/kit';
import { cn } from '@/lib/cn';
import type { SlotProps } from '../types';
import { Crop } from './c/Crop';
import { LINES } from './c/lines';
import { useActiveLine } from './c/useActiveLine';

const LINE = cn(D3, '[transition:color_var(--dur-slow)_var(--ease-out)]');

/** A line's block on a wide window. The sticky box the crops are centred in
 *  is as tall (its h-[clamp(…)] below), so the box's middle meets the first
 *  line's at the start and the last line's at the end; a crop taller than
 *  the box runs past it evenly above and below. */
const BLOCK = 'lg:min-h-[clamp(240px,_38svh,_360px)]';

const HIDDEN = 'pointer-events-none opacity-0 motion-reduce:translate-y-0 [transition:opacity_var(--dur)_var(--ease-out),_translate_var(--dur)_var(--ease-out)]';

/** Where a stacked crop is relative to the active one. */
const POSITION = {
  before: cn(HIDDEN, '-translate-y-4'),
  active: 'opacity-100 translate-y-0 [transition:opacity_var(--dur-slow)_var(--ease-out)_80ms,_translate_var(--dur-slower)_var(--ease-out)_80ms]',
  after: cn(HIDDEN, 'translate-y-4'),
} as const;

const positionOf = (i: number, active: number): keyof typeof POSITION =>
  i < active ? 'before' : i > active ? 'after' : 'active';

export function Variant(_props: SlotProps) {
  const { active, block } = useActiveLine(LINES.length);
  const labelRef = useRef<HTMLDivElement>(null);
  useEntrance(labelRef);

  return (
    <section id="also" aria-labelledby="also-title" className={cn('relative z-1', SECTION_Y_TIGHT)} data-testid="landing-more-c">
      <div className={WRAP}>
        <div ref={labelRef} className={ENTER.group}>
          <h2 id="also-title" className={cn(LABEL, ENTER.label)}>
            Also in Sapling
          </h2>
        </div>
        <div className="mt-8 grid grid-cols-[minmax(0,1fr)] lg:mt-0 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-x-12">
          <ul className="m-0 flex list-none flex-col gap-16 p-0 lg:gap-0">
            {LINES.map((line, i) => (
              <li
                key={line.key}
                ref={block(i)}
                data-active={i === active || undefined}
                className={cn(BLOCK, 'flex flex-col gap-6 lg:justify-center')}
              >
                <p className={cn(LINE, i !== active && 'lg:text-moss-500')}>
                  <span className="block">{line.question}</span>
                  <span className="block">{line.answer}</span>
                </p>
                <div className="lg:hidden">
                  <Crop line={line} placement="flow" shown />
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden lg:block">
            <div className="sticky top-[calc(50svh_-_clamp(120px,_19svh,_180px))] grid h-[clamp(240px,_38svh,_360px)] grid-rows-[minmax(0,1fr)] items-center">
              {LINES.map((line, i) => {
                const position = positionOf(i, active);
                return (
                  <div key={line.key} data-position={position} className={cn('[grid-area:1/1]', POSITION[position])}>
                    <Crop line={line} placement="stack" shown={position === 'active'} />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
