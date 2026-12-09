'use client';

/**
 * The page's closing call to action: "Start growing", one line, its
 * line and its button, as the biggest type on the page, on the page's plain ground, and the page's
 * knowledge graph back one last time.
 *
 * The one motion (tail/closing): as the section comes up the window, the
 * old CTA's course clusters, PY 205 and HI 210, drift in from the edges;
 * their links draw outward from each course node; each concept grows and
 * takes its mastery colours as its link reaches it; the last two links
 * reach the button, the node the map grows toward. Scrubbed
 * by the scroll and eased, so it plays backwards going up, and a jump to
 * the end still plays it whole. On a fine pointer the button leans toward
 * the pointer and the links tied to it follow.
 *
 *   ┌──────────────────────────────────────────────────────────────┐
 *   │                       Start growing          (the page's     │
 *   │   PY 205         Free during the beta         biggest type)  │
 *   │  ●───────●───────────[ Join the beta ]───────────●──● HI 210│
 *   │    ●  ●                                               ●    │
 *   └──────────────────────────────────────────────────────────────┘
 *
 * Narrow (under 960 px): PY 205 in the band above the headline, HI 210 in
 * the band under the button, no links into the button (full width on a
 * phone). Reduced motion: the finished map, still. The map is decorative
 * (aria-hidden); the section is the heading, the line and the button, in
 * that order.
 *
 * Under the button, Sapling's squirrel, large, standing on the page's
 * bottom edge (on a narrow window, above HI 210's band): it waves, and
 * while the button is hovered or focused it cheers, hopping with its arms
 * up (owner, 2026-12-08: "the squirrel at the bottom of the landing page,
 * enlarged, cool looking"). Decorative, like the map.
 */
import { useRef, useState } from 'react';
import { Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import { SENTENCE } from '../../../kit/typography';
import { ONE_LINE, fitOneLine } from '../../../kit/oneLine';
import { CHEER } from '../../../squirrel/poses/cheer';
import { WAVE } from '../../../squirrel/poses/wave';
import { Squirrel } from '../../../squirrel/Squirrel';
import { ClosingMap } from './closing/ClosingMap';
import { useClosingMap } from './closing/useClosingMap';

/** Bigger than D1 (6rem at most): the page's last and largest words, one
 *  line that spans a phone's width (14vw) and stops at 8.75rem. */
/** The squirrel under the button: it waves, and cheers for the button. */
const SQUIRREL = { wave: WAVE, cheer: CHEER };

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
      className="relative isolate overflow-hidden px-[max(4.2vw,_22px)] pb-2 pt-[clamp(108px,_15vh,_176px)] max-[959px]:pb-[172px] max-[959px]:pt-[176px]"
    >
      <ClosingMap ref={layer} />

      <div className="relative z-1 mx-auto flex max-w-[1240px] flex-col items-center text-center">
        <h2 id="cta-title" ref={fitOneLine} className={HEADLINE}>
          Start growing
        </h2>
        <p className={cn(SENTENCE, 'relative z-1 mt-[clamp(20px,_2.2vw,_32px)] text-balance')}>Free during the beta</p>

        {/* The node the map grows toward: it leans, its links follow. */}
        <span ref={magnet} className="relative isolate mt-[clamp(32px,_3.4vw,_48px)] inline-flex [will-change:transform] max-sm:w-full">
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
              'max-sm:h-14 max-sm:w-full max-sm:px-6 max-sm:text-lg',
            )}
          >
            <span ref={label} className="block [will-change:transform]">{ctaLabel ?? 'Join the beta'}</span>
          </Button>
        </span>

        <Squirrel
          pose={cheer ? 'cheer' : 'wave'}
          poses={SQUIRREL}
          centred
          className="mt-[clamp(40px,_5vw,_72px)] h-[clamp(220px,_28vw,_420px)] w-auto"
        />
      </div>
    </section>
  );
}
