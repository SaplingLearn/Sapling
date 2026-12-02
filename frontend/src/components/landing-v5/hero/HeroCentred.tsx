'use client';

import { useRef } from 'react';
import { useFitLine, useHeroTree, useMeasuredFrame, useScrollShift } from './hooks';
import { BottomFade, HERO_TAGLINE, HeroSection, Tagline, Wordmark, taglineBox, type LayoutProps } from './parts';

/** Air between the tagline and the highest a branch ever swings, px. */
const COPY_GAP_PX = 22;
/** The tagline's width as a share of the wordmark's: a little inside both of
 *  its edges, whose round letters overshoot. */
const TAGLINE_SHARE = 0.9;

/**
 * Design B, "Centred": the simplest of the three. The wordmark and the
 * tagline stand at the top centre as one lockup: the tagline is sized to the
 * wordmark's own width (a little inside its edges), so the two lines share
 * their sides and read as a single block, and it sits one clear step under
 * the wordmark's descenders. The tree has everything below: the whole
 * width, down to the ground line.
 * The sign-up button is not here: on a wide window it is in the bar, at the
 * top right (Navbar), so the hero is the name, the line and the tree.
 *
 * The tree stands wholly below that stack: its `top` line is the tagline's
 * lower edge plus a gap, and that line holds wherever a branch swings, so
 * the tree never touches the wordmark or the copy.
 */
export function HeroCentred({ heroMounted, heroText2, tools }: LayoutProps) {
  const { treeRef, setFrame } = useHeroTree(heroMounted);
  const copyRef = useRef<HTMLDivElement>(null);
  const taglineRef = useRef<HTMLParagraphElement>(null);
  const sampleRef = useRef<HTMLSpanElement>(null);
  useFitLine(copyRef, sampleRef, TAGLINE_SHARE);

  useMeasuredFrame(
    setFrame,
    () => {
      const stage = treeRef.current, copy = copyRef.current;
      if (!stage || !copy || !stage.clientWidth || !stage.clientHeight) return null;
      const line = (copy.offsetTop + copy.offsetHeight + COPY_GAP_PX) / stage.clientHeight;
      return {
        rise: line,
        top: line,
        side: 0,
        sideFrom: 2,   // no copy beside the tree
        clear: taglineBox(taglineRef.current, copy, stage),
      };
    },
    [treeRef, copyRef, taglineRef],
  );
  // The copy rises a little faster than the page.
  useScrollShift(copyRef, -0.3);

  return (
    <HeroSection tools={tools} className="flex flex-col items-center justify-start pt-[max(13svh,_108px)]">
      <div ref={treeRef} data-testid="landing-hero-tree" className="absolute inset-0 z-0" />
      <BottomFade />
      {/* The lockup takes no pointer input, so a drag that starts on it
          still reaches the tree. It is sized by the height as much as the
          width (62svh wide is about 28% of the height tall, tagline and
          all), so a short window still leaves the tree its room. The gap
          under the wordmark is a share of the lockup's width, so the two
          lines keep their proportion at every size. */}
      <div ref={copyRef} className="relative z-20 flex w-[min(48vw,_62svh)] flex-col items-center text-center pointer-events-none">
        <Wordmark on={heroMounted} className="w-full" />
        <Tagline ref={taglineRef} on={heroMounted} text={heroText2} className="mt-[3.6%] text-[length:var(--fit,_clamp(28px,_3vw,_48px))] leading-[1.1] whitespace-nowrap" />
        {/* What the tagline is measured by: its final wording, unseen. */}
        <span ref={sampleRef} aria-hidden className="invisible absolute left-0 top-0 font-gummi font-medium tracking-tight text-[100px] leading-none whitespace-nowrap">
          {HERO_TAGLINE}
        </span>
      </div>
    </HeroSection>
  );
}
