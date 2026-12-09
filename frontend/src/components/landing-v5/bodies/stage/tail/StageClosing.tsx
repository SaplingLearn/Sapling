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
 *
 * The call to action is a screen of its own (owner, 2026-12-09: "the CTA
 * should be its own page frame, the questions are going into it"): it and
 * the page's footer fill the window at least, the footer at the bottom
 * and the section's words in the middle of the rest, so at the page's end
 * none of the questions above show.
 */
import { useState, type ReactNode } from 'react';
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
 *  line that spans a phone's width (14vw) and stops at 8.75rem (--hd, set
 *  on the column, which the squirrel's size reads too). */
const HEADLINE = `m-0 font-display font-semibold tracking-[-0.03em] text-moss-900 text-[length:var(--hd)] leading-[0.94] ${ONE_LINE}`;
const HD = '[--hd:clamp(2.9rem,_14vw,_8.75rem)]';

/**
 * The button's column: right under the heading (owner, 2026-12-09: "move
 * it up right below the actual title", like the hero's button), centred,
 * with the squirrel in the room on the button's left, its frame's right
 * edge 12 px short of it, pointing at it.
 *
 * The squirrel is as tall (--sq) as that leaves room for. Its frame (point
 * and cheer together, Squirrel `frameOf`) is 0.919 as wide as it is tall,
 * its pointing hand's middle 0.695 of the way down and its tail's top
 * 0.0574 down, so with its hand 42 px down the button (33 px on a phone's
 * 56 px one) its tail's top is 0.6376 --sq above that. The heading's
 * letters stand 0.1685 of its size (--hd) above its box's foot, so the
 * tallest squirrel whose tail stays 6 px under the letters is
 * (gap + hand + 0.1685 --hd - 6 px) / 0.6376: about 170 px on a wide
 * window. Under 960 px it is also no wider than the room beside the button
 * (half the window less half the button, 112 px or 71 px on a phone, less
 * 18 px). The heading is drawn over the squirrel, so a hop or a cheer's
 * arms go behind its letters.
 */
const COLUMN = [
  'relative mt-[clamp(28px,_3.4vw,_48px)] flex flex-col items-center',
  '[--sq:calc((clamp(28px,_3.4vw,_48px)_+_42px_+_0.1685*var(--hd)_-_6px)/0.6376)]',
  'max-[959px]:[--sq:min(calc((clamp(28px,_3.4vw,_48px)_+_42px_+_0.1685*var(--hd)_-_6px)/0.6376),_calc((50vw_-_130px)/0.919))]',
  'max-sm:[--sq:min(calc((clamp(28px,_3.4vw,_48px)_+_33px_+_0.1685*var(--hd)_-_6px)/0.6376),_calc((50vw_-_89px)/0.919))]',
].join(' ');
const BESIDE =
  'absolute right-full top-[calc(42px_-_0.695*var(--sq))] mr-3 h-[var(--sq)] w-auto max-sm:top-[calc(33px_-_0.695*var(--sq))]';

export function StageClosing({ onBeta, ctaLabel, footer }: { onBeta: () => void; ctaLabel?: string; footer?: ReactNode }) {
  // The squirrel cheers while the button is hovered or focused.
  const [cheer, setCheer] = useState(false);
  const on = () => setCheer(true);
  const off = () => setCheer(false);

  return (
    <div className="flex min-h-svh flex-col">
      <section
        id="cta"
        aria-labelledby="cta-title"
        className="relative flex flex-1 flex-col justify-center px-[max(4.2vw,_22px)] py-[clamp(64px,_8vh,_112px)]"
      >
        <div className={cn(HD, 'mx-auto flex max-w-[1240px] flex-col items-center text-center')}>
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
      {footer}
    </div>
  );
}
