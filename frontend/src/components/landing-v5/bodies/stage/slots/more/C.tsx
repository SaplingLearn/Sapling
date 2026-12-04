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
 *   ┌──────────────────────────┐   ┌──────────────────────────┐
 *   │ Also in Sapling          │   │                          │
 *   │ Exam dates?              │   │  the active line's crop  │  sticky,
 *   │ Read off your syllabus.  │   │  (one at a time; its top │  its top on
 *   ├──────────────────────────┤   │  on the active line's    │  the active
 *   │ Study guides?      muted │   │  band)                   │  line's band
 *   │ More room where …        │   │                          │
 *   ├──────────────────────────┤   └──────────────────────────┘
 *   │ Flashcards?        muted │
 *   ├──────────────────────────┤
 *   │ Notes?             muted │
 *   └──────────────────────────┘
 *
 * The label opens the first block and the crop column starts level with it,
 * so the picture never stands above the words it belongs to. Each line is
 * top-aligned in a block as tall as the crop's band (two fifths of a
 * window), the blocks edge to edge; the block holding the window's middle is
 * the active line (c/useActiveLine). The crop sticks with its top on the
 * band's top (the window's middle less half a band), so when the last line
 * becomes active and the section runs out, the crop lets go level with that
 * line and the two leave together: no trailing half-block of empty page
 * (the last block's own room under its line is the section's bottom air).
 * The active line is moss-900; the others recede to moss-500 (4.6:1 on the
 * page, still text anyone can read; never an opacity dim). The question is
 * the smaller, coloured half; the answer is the statement (D3).
 *
 * A change of crop is one gesture: the leaving crop goes the way the page is
 * moving (up when scrolling down) and fades in --dur, the arriving one comes
 * from the other side 80 ms later and settles over --dur-slower, both on
 * --ease-out, as CSS transitions, so a fast scroll retargets them instead of
 * queueing. Reduced motion: no travel, only the fade (and the app-wide reset
 * shortens that); the flashcard starts on its answer.
 *
 * Screen readers: each stacked crop is a group named by its line, so the
 * picture is tied to the words it proves; the flashcard, the one crop you
 * can use, brings its line in when it takes focus.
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

const FADE = '[transition:color_var(--dur-slow)_var(--ease-out)]';
const ANSWER = cn(D3, 'block', FADE);
const QUESTION = cn(
  'mb-2 block font-display text-[length:clamp(1.25rem,_1.9vw,_1.75rem)] font-semibold leading-[1.2] tracking-[-0.01em] text-brand-forest-bright',
  FADE,
);

/** A line's block on a wide window: one band tall (two fifths of a window,
 *  clamped), its line at the top, so the crop (its top on the band's top)
 *  lets go level with the last line. */
const BLOCK = 'lg:min-h-[clamp(240px,_38svh,_360px)]';

/** The crops' sticky band: the same height, centred on the window's middle
 *  (where the active line is decided); each crop hangs from its top. */
const BAND = 'sticky top-[calc(50svh_-_clamp(120px,_19svh,_180px))] grid h-[clamp(240px,_38svh,_360px)] grid-rows-[minmax(0,1fr)] items-start';

const HIDDEN = 'pointer-events-none opacity-0 motion-reduce:translate-y-0 [transition:opacity_var(--dur)_var(--ease-out),_translate_var(--dur)_var(--ease-out)]';

/** Where a stacked crop is relative to the active one. */
const POSITION = {
  before: cn(HIDDEN, '-translate-y-4'),
  active: 'opacity-100 translate-y-0 [transition:opacity_var(--dur-slow)_var(--ease-out)_80ms,_translate_var(--dur-slower)_var(--ease-out)_80ms] motion-reduce:[transition-delay:0ms]',
  after: cn(HIDDEN, 'translate-y-4'),
} as const;

const positionOf = (i: number, active: number): keyof typeof POSITION =>
  i < active ? 'before' : i > active ? 'after' : 'active';

const lineId = (key: string) => `also-line-${key}`;

export function Variant(_props: SlotProps) {
  const { active, block, bringIn } = useActiveLine(LINES.length);
  const labelRef = useRef<HTMLDivElement>(null);
  useEntrance(labelRef);

  return (
    <section id="also" aria-labelledby="also-title" className={cn('relative z-1', SECTION_Y_TIGHT, 'lg:pb-4')} data-testid="landing-more-c">
      <div className={cn(WRAP, 'grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-x-12')}>
        <div ref={labelRef} className={cn(ENTER.group, 'mb-8 lg:mb-6')}>
          <h2 id="also-title" className={cn(LABEL, ENTER.label)}>
            Also in Sapling
          </h2>
        </div>
        <ul className="m-0 flex list-none flex-col gap-16 p-0 lg:col-start-1 lg:gap-0">
          {LINES.map((line, i) => {
            const muted = i !== active && 'lg:text-moss-500';
            return (
              <li key={line.key} ref={block(i)} data-active={i === active || undefined} className={cn(BLOCK, 'flex flex-col gap-6')}>
                <p id={lineId(line.key)} className="m-0">
                  <span className={cn(QUESTION, muted)}>{line.question}</span>
                  <span className={cn(ANSWER, muted)}>{line.answer}</span>
                </p>
                <div className="lg:hidden">
                  <Crop line={line} placement="flow" shown />
                </div>
              </li>
            );
          })}
        </ul>
        <div className="hidden lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block">
          <div className={BAND}>
            {LINES.map((line, i) => {
              const position = positionOf(i, active);
              return (
                <div
                  key={line.key}
                  role="group"
                  aria-labelledby={lineId(line.key)}
                  data-position={position}
                  className={cn('[grid-area:1/1]', POSITION[position])}
                >
                  <Crop line={line} placement="stack" shown={position === 'active'} onFocus={() => bringIn(i)} />
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
