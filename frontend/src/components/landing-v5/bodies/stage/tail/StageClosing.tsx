'use client';

/**
 * The page's closing call to action, kept simple (owner, 2026-12-09: "make
 * this intuitive and simple", "center everything", "make the squirrel big,
 * make it point to the button"; then "the button should still be
 * centered, the squirrel to the left of it"): "Start growing", one line
 * and the page's biggest type, the button centred under it with "Free
 * during the beta" right under the button, and Sapling's squirrel on the
 * button's left, pointing at it. Nothing else: the map, sprouts and dots
 * that stood here before are gone.
 *
 *   ┌──────────────────────────────────────────────────────────────┐
 *   │                      Start growing                           │
 *   │            🐿                                                │
 *   │            🐿 ➜ [ Join the beta ]                            │
 *   │            🐿   Free during the beta                         │
 *   └──────────────────────────────────────────────────────────────┘
 *
 * The squirrel's hand is level with the button's middle; while the button
 * is hovered or focused it cheers, hopping with its arms up (its eyes
 * follow the pointer and a click makes it jump, as every squirrel's do).
 * It is decorative (aria-hidden); the section is the heading, the button
 * and its line, in that order.
 */
import { useState } from 'react';
import { Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import { SENTENCE } from '../../../kit/typography';
import { ONE_LINE, fitOneLine } from '../../../kit/oneLine';
import { CHEER } from '../../../squirrel/poses/cheer';
import { POINT } from '../../../squirrel/poses/point';
import { Squirrel } from '../../../squirrel/Squirrel';

/** The squirrel beside the button: it points at it, and cheers for it. */
const SQUIRREL = { point: POINT, cheer: CHEER };

/** Bigger than D1 (6rem at most): the page's last and largest words, one
 *  line that spans a phone's width (14vw) and stops at 8.75rem. */
const HEADLINE = `m-0 font-display font-semibold tracking-[-0.03em] text-moss-900 text-[length:clamp(2.9rem,_14vw,_8.75rem)] leading-[0.94] ${ONE_LINE}`;

/**
 * The button's column, centred, and the squirrel's height (--sq). The
 * squirrel stands in the room left of the button, its frame's right edge
 * 12 px short of it. Its frame (point and cheer together, Squirrel
 * `frameOf`) is 0.919 as wide as it is tall with the pointing hand's
 * middle 0.695 of the way down, so it stands 0.695 --sq above the
 * button's middle (36 px down it, 28 px on a phone). The column's top
 * margin puts the frame's top 0.05 --sq above the heading's box, which
 * keeps the tail just under the heading's letters (owner, 2026-12-09:
 * "move the button up"); the heading is drawn over the squirrel, so a hop
 * goes behind its letters. Under 960 px it is as big as the room beside the button
 * allows (half the window less half the button, 112 px or 71 px on a
 * phone, less 18 px), at most 240 px (150 px on a phone).
 */
const COLUMN =
  'relative mt-[calc(0.645*var(--sq)_-_36px)] flex flex-col items-center [--sq:clamp(232px,_22vw,_320px)] max-[959px]:[--sq:clamp(96px,_calc((50vw_-_130px)/0.919),_240px)] max-sm:mt-[calc(0.645*var(--sq)_-_28px)] max-sm:[--sq:clamp(80px,_calc((50vw_-_89px)/0.919),_150px)]';
const BESIDE = 'absolute right-full top-[calc(50%_-_0.695*var(--sq))] mr-3 h-[var(--sq)] w-auto';

export function StageClosing({ onBeta, ctaLabel }: { onBeta: () => void; ctaLabel?: string }) {
  // The squirrel cheers while the button is hovered or focused.
  const [cheer, setCheer] = useState(false);
  const on = () => setCheer(true);
  const off = () => setCheer(false);

  return (
    <section
      id="cta"
      aria-labelledby="cta-title"
      className="relative px-[max(4.2vw,_22px)] pb-[clamp(88px,_9vw,_136px)] pt-[clamp(108px,_15vh,_176px)] max-[959px]:pt-[72px]"
    >
      <div className="mx-auto flex max-w-[1240px] flex-col items-center text-center">
        <h2 id="cta-title" ref={fitOneLine} className={cn(HEADLINE, 'relative z-1')}>
          Start growing
        </h2>

        <div className={COLUMN}>
          <span className="relative inline-flex">
            <Squirrel pose={cheer ? 'cheer' : 'point'} poses={SQUIRREL} className={BESIDE} />
            <Button
              variant="primary"
              size="xl"
              onClick={onBeta}
              onPointerEnter={on}
              onPointerLeave={off}
              onFocus={on}
              onBlur={off}
              data-testid="final-cta"
              className={cn(
                'h-[72px] justify-center rounded-md px-12 text-2xl shadow-none',
                '[transition:transform_160ms_var(--ease-out),filter_160ms_var(--ease-out)] active:scale-[0.97] active:brightness-95 active:duration-[60ms]',
                'focus-visible:outline-[3px] focus-visible:outline-offset-4 focus-visible:outline-brand-forest',
                'max-sm:h-14 max-sm:px-6 max-sm:text-lg',
              )}
            >
              {ctaLabel ?? 'Join the beta'}
            </Button>
          </span>
          <p className={cn(SENTENCE, 'mt-3 whitespace-nowrap')}>Free during the beta</p>
        </div>
      </div>
    </section>
  );
}
