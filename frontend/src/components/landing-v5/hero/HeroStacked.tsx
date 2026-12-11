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
 * behind the tagline. There the wordmark is held to 58% of the height, the
 * column starts beside the bar's actions instead of under them (it is
 * narrower than the gap they leave), and the lines close up, which leaves
 * the tree the lower half.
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
            There the name stands on the top row, between the window's edge
            and Sign In, so on a narrow one it also yields to that row's
            210 px a side (a 568 px phone: 148 px, not 186 px a hair from
            Sign In). */}
        <Wordmark on={heroMounted} className="mx-auto w-[min(72vw,_440px,_58svh)] [@media(max-height:520px)]:w-[min(58svh,_max(120px,_calc(100vw_-_420px)))]!" />
        <Tagline ref={taglineRef} on={heroMounted} text={heroText2} className="text-[22px] sm:text-[26px] md:text-[30px] max-w-xl mx-auto mt-1 [@media(max-height:520px)]:text-[22px]!" />
        <Cta on={heroMounted} onBeta={onBeta} label={ctaLabel} className="mt-6 md:mt-7 [@media(max-height:520px)]:mt-3!" />
      </div>
    </HeroSection>
  );
}
