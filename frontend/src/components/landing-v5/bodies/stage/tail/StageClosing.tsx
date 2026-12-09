'use client';

/**
 * The page's closing call to action: "Start growing", one line, its
 * line and its button, as the biggest type on the page, on the page's plain ground, and the page's
 * knowledge graph back one last time.
 *
 * The one motion (tail/closing): as the section comes up the window, the
 * old CTA's course clusters, PY 205 and HI 210, drift in from the edges;
 * their links draw outward from each course node; each concept grows and
 * takes its mastery colours as its link reaches it; HI 210's last link
 * reaches the button, the node the map grows toward. Scrubbed by the
 * scroll and eased, so it plays backwards going up, and a jump to the end
 * still plays it whole. On a fine pointer the button leans toward the
 * pointer and the link tied to it follows. Unlinked motes fill the room
 * the words leave, and every point gets out of the way of the mouse and
 * ripples away from a press or tap, then eases home.
 *
 *   ┌──────────────────────────────────────────────────────────────┐
 *   │                       Start growing          (the page's     │
 *   │                    Free during the beta       biggest type)  │
 *   │              🐿 ➜ [ Join the beta ]───────────●──● HI 210     │
 *   │   PY 205  ●───●                                     ●        │
 *   │         ●   ●                                                │
 *   └──────────────────────────────────────────────────────────────┘
 *
 * Sapling's squirrel stands beside the button, on its left, pointing at
 * it, its hand level with the button's middle; while the button is
 * hovered or focused it cheers, hopping with its arms up (owner,
 * 2026-12-09: "the squirrel pointing at the button, to the side, probably
 * the left"; then "make it bigger"). The button's row sits further under
 * the line to give it room. PY 205 sits low on the left, below and outside
 * it, with no link into the button, which would run through the squirrel.
 *
 * Narrow (under 960 px): PY 205 in the band above the headline, HI 210 in
 * the band under the button, no links into the button; the squirrel and
 * the button side by side, centred as one. Reduced motion: the finished
 * map, still. The map and the squirrel are decorative (aria-hidden); the
 * section is the heading, the line and the button, in that order.
 */
import { useRef, useState } from 'react';
import { Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import { SENTENCE } from '../../../kit/typography';
import { ONE_LINE, fitOneLine } from '../../../kit/oneLine';
import { CHEER } from '../../../squirrel/poses/cheer';
import { POINT } from '../../../squirrel/poses/point';
import { Squirrel } from '../../../squirrel/Squirrel';
import { ClosingMap } from './closing/ClosingMap';
import { useClosingMap } from './closing/useClosingMap';

/** The squirrel beside the button: it points at it, and cheers for it. */
const SQUIRREL = { point: POINT, cheer: CHEER };

/**
 * The squirrel's height (--sq) and where it stands. Its frame (point and
 * cheer together, Squirrel `frameOf`) is 0.919 as wide as it is tall, and
 * the pointing hand's middle is 0.695 of the way down, so the frame's top
 * sits that far above the button's middle; the row's top margin keeps that
 * top under the line above. Wide: in the room left of the button, its
 * fingertips 12 px short of it. Narrow: the row makes room for it on the
 * left (the row's padding), and the two are centred together.
 */
const ROW = 'relative mt-[clamp(84px,_8vw,_116px)] inline-flex [--sq:clamp(224px,_21vw,_304px)] max-[959px]:mt-[clamp(76px,_21vw,_100px)] max-[959px]:pl-[calc(0.919*var(--sq)_+_10px)] max-[959px]:[--sq:clamp(124px,_36vw,_168px)]';
const BESIDE = 'absolute right-full top-[calc(50%_-_0.695*var(--sq))] mr-3 h-[var(--sq)] w-auto max-[959px]:left-0 max-[959px]:right-auto max-[959px]:mr-0';

/** Bigger than D1 (6rem at most): the page's last and largest words, one
 *  line that spans a phone's width (14vw) and stops at 8.75rem. */
const HEADLINE = `m-0 font-display font-semibold tracking-[-0.03em] text-moss-900 text-[length:clamp(2.9rem,_14vw,_8.75rem)] leading-[0.94] ${ONE_LINE}`;

export function StageClosing({ onBeta, ctaLabel }: { onBeta: () => void; ctaLabel?: string }) {
  const section = useRef<HTMLElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const magnet = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  useClosingMap({ section, layer, magnet, button, label });
  // The squirrel cheers while the button is hovered or focused.
  const [cheer, setCheer] = useState(false);
  const on = () => setCheer(true);
  const off = () => setCheer(false);

  return (
    <section
      ref={section}
      id="cta"
      aria-labelledby="cta-title"
      className="relative isolate overflow-hidden px-[max(4.2vw,_22px)] pb-[clamp(250px,_23vw,_340px)] pt-[clamp(108px,_15vh,_176px)] max-[959px]:pb-[172px] max-[959px]:pt-[176px]"
    >
      <ClosingMap ref={layer} />

      <div className="relative z-1 mx-auto flex max-w-[1240px] flex-col items-center text-center">
        <h2 id="cta-title" ref={fitOneLine} data-keep-clear className={HEADLINE}>
          Start growing
        </h2>
        <p data-keep-clear className={cn(SENTENCE, 'relative z-1 mt-[clamp(20px,_2.2vw,_32px)] text-balance')}>Free during the beta</p>

        <div data-keep-clear className={ROW}>
          <Squirrel pose={cheer ? 'cheer' : 'point'} poses={SQUIRREL} className={BESIDE} />
          {/* The node the map grows toward: it leans, its link follows. */}
          <span ref={magnet} className="relative isolate inline-flex [will-change:transform]">
            <Button
              ref={button}
              variant="primary"
              size="xl"
              onClick={onBeta}
              onPointerEnter={on}
              onPointerLeave={off}
              onFocus={on}
              onBlur={off}
              data-testid="final-cta"
              className={cn(
                'h-16 justify-center rounded-md px-10 text-xl shadow-none',
                '[transition:transform_160ms_var(--ease-out),filter_160ms_var(--ease-out)] active:scale-[0.97] active:brightness-95 active:duration-[60ms]',
                'focus-visible:outline-[3px] focus-visible:outline-offset-4 focus-visible:outline-brand-forest',
                'max-sm:h-14 max-sm:px-6 max-sm:text-lg',
              )}
            >
              <span ref={label} className="block [will-change:transform]">{ctaLabel ?? 'Join the beta'}</span>
            </Button>
          </span>
        </div>
      </div>
    </section>
  );
}
