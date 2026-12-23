'use client';

import { useRef } from 'react';
import { useDeparture, useHeroTree, useMeasuredFrame } from './hooks';
import { BottomFade, Cta, HeroSection, Tagline, Wordmark, taglineBox, type HeroProps } from './parts';

/** Air between the CTA and the top of the crown, px. */
const COPY_GAP_PX = 28;
/** Width kept clear at each side, as a fraction. */
const SIDE = 0.04;

/**
 * The hero on phones, tablets and narrow or portrait windows: one compact
 * centred column (wordmark capped at 440px, tagline, CTA) with the whole tree
 * standing below it. The tagline sits 4px under the wordmark, as one lockup;
 * the CTA 24–28 under that.
 *
 * The column is sized by the window's height as well as its width. On a
 * phone held sideways the 440px wordmark, the tagline and the CTA filled the
 * whole 390px of height: the tree had no room under them and was drawn
 * behind the tagline. In a window that short the wordmark is held to 58% of
 * the height, the column starts on the top row instead of under it, and the
 * lines close up, which leaves the tree the lower half.
 *
 * What else stands on that top row depends on the width. Under 640px
 * nothing does (a phone's bar, PhoneNavBar, is not drawn over the hero), so
 * the name takes its ordinary width. From 640px Sign In and Get Started are
 * held in the window's top right (Navbar), up to 234px in from the edge:
 * there the name keeps 250px clear a side, which leaves it at least 16px
 * short of Sign In. (Sized by the height alone it ran under Sign In in a
 * 700 by 480 window, and touched it on a phone 667px long held sideways.)
 */
export function HeroStacked({ heroMounted, heroText2, onBeta, ctaLabel }: HeroProps) {
  const { treeRef, setFrame, setDepart } = useHeroTree(heroMounted);
  const sectionRef = useRef<HTMLElement>(null);
  const fadeRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const taglineRef = useRef<HTMLParagraphElement>(null);

  useMeasuredFrame(
    setFrame,
    () => {
      const stage = treeRef.current, copy = copyRef.current;
      if (!stage || !copy || !stage.clientWidth || !stage.clientHeight) return null;
      const line = (copy.offsetTop + copy.offsetHeight + COPY_GAP_PX) / stage.clientHeight;
      return { rise: line, top: line, side: SIDE, sideFrom: 0, clear: taglineBox(taglineRef.current, copy, stage) };
    },
    [treeRef, copyRef, taglineRef],
  );
  // Scrolled, the copy fades, then the tree takes the middle and comes apart.
  useDeparture(sectionRef, { copy: [copyRef], ground: [fadeRef] }, setDepart);

  return (
    <HeroSection ref={sectionRef} className={'flex flex-col items-center justify-start pt-24 md:pt-28 pb-8 [@media(max-height:520px)]:pt-5!'}>
      {/* The tree takes pointer input where the copy isn't: a sideways drag
          orbits it. */}
      <div ref={treeRef} data-testid="landing-hero-tree" className="absolute inset-0 z-0" />
      <BottomFade ref={fadeRef} />
      <div ref={copyRef} className="relative z-20 flex flex-col items-center text-center max-w-4xl px-6">
        {/* `max-height:520px` below: a short window, a phone held sideways.
            There the name stands on the top row. `min-width:639.01px` is
            where Navbar's actions share that row (a phone, PHONE_QUERY's
            `max-width: 639px`, has none over the hero): the name yields
            them 250px a side. */}
        <Wordmark on={heroMounted} className="mx-auto w-[min(72vw,_440px,_58svh)] [@media(max-height:520px)_and_(min-width:639.01px)]:w-[min(58svh,_calc(100vw_-_500px))]!" />
        <Tagline ref={taglineRef} on={heroMounted} text={heroText2} className="text-[22px] sm:text-[26px] md:text-[30px] max-w-xl mx-auto mt-1 [@media(max-height:520px)]:text-[22px]!" />
        <Cta on={heroMounted} onBeta={onBeta} label={ctaLabel} className="mt-6 md:mt-7 [@media(max-height:520px)]:mt-3!" />
      </div>
    </HeroSection>
  );
}
