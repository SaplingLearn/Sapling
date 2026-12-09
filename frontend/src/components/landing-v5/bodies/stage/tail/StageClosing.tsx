'use client';

/**
 * The page's closing call to action, kept simple (owner, 2026-12-09: "make
 * this intuitive and simple", "center everything", "make the squirrel big,
 * make it point to the button"): "Start growing", one line and the page's
 * biggest type, then Sapling's squirrel and the button, centred together
 * as one, the squirrel pointing at the button, and "Free during the beta"
 * right under the button. Nothing else: the map, sprouts and dots that
 * stood here before are gone.
 *
 *   ┌──────────────────────────────────────────────────────────────┐
 *   │                      Start growing                           │
 *   │                 🐿                                           │
 *   │                 🐿 ➜ [ Join the beta ]                       │
 *   │                 🐿   Free during the beta                    │
 *   └──────────────────────────────────────────────────────────────┘
 *
 * The squirrel stands on the button's left, its hand level with the
 * button's middle; while the button is hovered or focused it cheers,
 * hopping with its arms up. It is decorative (aria-hidden); the section is
 * the heading, the button and its line, in that order.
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
 * The squirrel and the button, centred together: the row makes room for
 * the squirrel on its left (its padding) and the column centres the row.
 * The squirrel is --sq tall; its frame (point and cheer together, Squirrel
 * `frameOf`) is 0.919 as wide as it is tall with the pointing hand's
 * middle 0.695 of the way down, so it stands 0.695 --sq above the
 * button's middle (36 px down a 72 px button, 28 px down a 56 px one) and
 * the row's top margin is what keeps its head clear of the heading.
 */
const ROW =
  'relative mt-[calc(0.695*var(--sq)_-_12px)] inline-flex items-start pl-[calc(0.919*var(--sq)_+_14px)] [--sq:clamp(232px,_22vw,_320px)] max-[959px]:[--sq:clamp(132px,_38vw,_176px)] max-sm:mt-[calc(0.695*var(--sq)_-_10px)]';
const BESIDE =
  'absolute left-0 top-[calc(36px_-_0.695*var(--sq))] h-[var(--sq)] w-auto max-sm:top-[calc(28px_-_0.695*var(--sq))]';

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
        <h2 id="cta-title" ref={fitOneLine} className={HEADLINE}>
          Start growing
        </h2>

        <div className={ROW}>
          <Squirrel pose={cheer ? 'cheer' : 'point'} poses={SQUIRREL} className={BESIDE} />
          <div className="flex flex-col items-center">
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
            <p className={cn(SENTENCE, 'mt-3 whitespace-nowrap')}>Free during the beta</p>
          </div>
        </div>
      </div>
    </section>
  );
}
