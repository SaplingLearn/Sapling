'use client';

import { useRef } from 'react';
import { useDeparture, useFitLine, useHeroTree, useMeasuredFrame } from './hooks';
import { Cta, DragHint, HERO_TAGLINE, HeroSection, Tagline, Wordmark, taglineBox, type HeroProps } from './parts';

/** The nav bar's depth, px: nothing of the tree rises into it. */
const NAV_PX = 92;
/** How far below the nav the crown's top may stand, as a fraction of the
 *  height. */
const HEADROOM = 0.05;
/** The least air between the copy's column and the tree's room, px (no
 *  branch comes within the fit's own 3% of the room's edge either). */
const COLUMN_GAP_PX = 16;
/** The tagline's width as a share of the wordmark's: both lines start on the
 *  column's left edge, and the tagline ends just inside the wordmark's last
 *  letter. */
const TAGLINE_SHARE = 0.94;
/** How much larger than the original's the tree may be drawn. */
const MAX_SCALE = 1.7;
/** How far left of the point opposite the lockup's centre the tree turns, as
 *  a fraction of the width. */
const AXIS_SHIFT = 0.035;
/** How far short of the window's edge the tree's room would end, turned
 *  about that opposite point, as a fraction of the width: it sets the room's
 *  size. */
const EDGE_AIR = 0.02;
/** The copy column's centre, as a fraction of a `w`-pixel window: the column
 *  is 9.7vw in and 34vw (at most 580px) wide, as its classes below say. */
const lockupCentre = (w: number) => (Math.max(0.097 * w, 22) + Math.min(0.34 * w, 580) / 2) / w;

/**
 * The hero on a wide window, "Split" (after Tresmares Capital and Agence F+):
 * the copy is one left-aligned column, centred up and down: the wordmark and,
 * fitted to its width, the tagline, as one lockup, with the beta sign-up
 * under it. The right-hand side belongs to the tree, which stands level with
 * the copy: the ground under it is the line the sign-up's bottom edge stands
 * on, at every window size (as a fixed share of the height it drifted from
 * 17px below the button at 1920 wide to 10px above it at 1280). The tree's
 * room starts right of the column, and no branch leaves it however the tree
 * turns, so the tree never touches the wordmark.
 *
 * The sign-up grows with the lockup: at its ordinary size up to a 1440px
 * window, then in step with the column, so it is the same share of the
 * lockup's width (48%) on a wide screen as on a laptop.
 *
 * The column stands 9.7% in from the left. On the bar's own margin (4.2%)
 * the lockup and the tree sat as a pair 9 to 11% left of the frame's centre.
 *
 * What the tree turns about is the middle of its crown, not its trunk (the
 * scene's doing: lib/landing/engine/tree/footprint.ts). Round the trunk a
 * leaning tree's crown stood a median 6% of the width off its point, up to
 * 11%, and swung across it every half-turn (15 seconds), so no placement of
 * the trunk could balance it; and the circle it swept was a fifth larger,
 * which drew the tree that much smaller in the same room.
 *
 * The tree's size is that of a room reaching from the point opposite the
 * lockup's centre (73% against 27%) to EDGE_AIR short of the window's edge,
 * and as far the other way. Its point is AXIS_SHIFT left of that, and the
 * room moves with it, the same size. Standing on the mirror point itself it
 * read as too far right (the owner, 2026-12-02): its right margin was smaller
 * than the gap to the lockup. The room never comes nearer the column than
 * COLUMN_GAP_PX, the fit's own 3% inside that.
 *
 * This is the "Level" placement, chosen on 2026-12-06 from four that were
 * compared (its ground then stood at 68% of the height). The widths and
 * heights measured for the earlier one (copy a quarter of the way down,
 * ground at 78%) are not repeated here: they have not been taken again for
 * this one.
 *
 * The bar carries no small wordmark over this hero (the page hides it until
 * the hero has scrolled away): the name is already here, large, and the two
 * would stand one above the other on the same margin. Nor does it carry the
 * sign-up or Get Started: over this hero the bar is Sign In alone (asked for
 * on 2026-12-02).
 */
export function HeroSplit({ heroMounted, heroText2, onBeta, ctaLabel }: HeroProps) {
  const { treeRef, setFrame, setDepart } = useHeroTree(heroMounted);
  const sectionRef = useRef<HTMLElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const fadeRef = useRef<HTMLDivElement>(null);
  const taglineRef = useRef<HTMLParagraphElement>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  const sampleRef = useRef<HTMLSpanElement>(null);
  useFitLine(copyRef, sampleRef, TAGLINE_SHARE);

  useMeasuredFrame(
    setFrame,
    () => {
      const stage = treeRef.current, copy = copyRef.current, cta = ctaRef.current;
      if (!stage || !copy || !cta || !stage.clientWidth || !stage.clientHeight) return null;
      const width = stage.clientWidth, height = stage.clientHeight;
      const top = NAV_PX / height;
      const centre = lockupCentre(width);
      const axis = 1 - centre - AXIS_SHIFT;
      const column = (copy.offsetLeft + copy.offsetWidth + COLUMN_GAP_PX) / width;
      const reach = Math.max(0, Math.min(centre - EDGE_AIR, axis - column));
      return {
        rise: top + HEADROOM,
        top,
        side: 0,
        sideFrom: 2,   // no copy stands beside the tree's part
        // The tree stands on the line the sign-up stands on.
        ground: (copy.offsetTop + cta.offsetTop + cta.offsetHeight) / height,
        maxScale: MAX_SCALE,
        left: axis - reach,
        right: axis + reach,
        clear: taglineBox(taglineRef.current, copy, stage),
      };
    },
    [treeRef, copyRef, taglineRef, ctaRef],
  );
  // Scrolled, the copy fades, then the tree takes the middle and comes apart.
  useDeparture(sectionRef, { copy: [copyRef, hintRef], ground: [fadeRef] }, setDepart);

  return (
    <HeroSection ref={sectionRef}>
      <div ref={treeRef} data-testid="landing-hero-tree" className="absolute inset-0 z-0" />
      {/* The bottom fade (14% of the height, here 41% of a taller band), plus
          one in the bottom left corner, so the ground thins out before it
          runs under the copy. The corner's fade ends on the band's own top
          edge, so that edge never shows as a line. */}
      <div
        ref={fadeRef}
        aria-hidden
        className="absolute inset-x-0 bottom-0 z-10 pointer-events-none h-[34%] [background:radial-gradient(ellipse_60%_100%_at_0%_100%,_#F2F4F0_0%,_rgba(242,244,240,0.94)_52%,_rgba(242,244,240,0)_100%),_linear-gradient(0deg,_#F2F4F0_0%,_rgba(242,244,240,0.9)_9%,_rgba(242,244,240,0.55)_23%,_rgba(242,244,240,0)_41%)]"
      />
      {/* The column takes no pointer input, so a drag that starts beside
          the wordmark still reaches the tree. */}
      <div ref={copyRef} className="absolute z-20 inset-y-0 left-[max(9.7vw,_22px)] w-[min(34vw,_580px)] flex flex-col justify-center pointer-events-none">
        <Wordmark on={heroMounted} className="w-full" />
        <Tagline ref={taglineRef} on={heroMounted} text={heroText2} className="mt-[3.6%] text-[length:var(--fit,_clamp(26px,_2.4vw,_40px))] leading-[1.1] whitespace-nowrap" />
        {/* The beta sign-up stands under the lockup, on its left edge. The
            column ignores the pointer; the button does not. It stands
            further below the tagline than the tagline does below the name
            (at 7% of the column it was nearer, and read as a third line of
            the lockup instead of the action under it). It keeps its own
            size (16px type, 14px by 32px of padding) up to a 1440px window;
            past that its type follows the column (1.11vw is 16px of a 34vw
            column's 490px) until the column stops at 580px. */}
        <Cta
          ref={ctaRef}
          on={heroMounted}
          onBeta={onBeta}
          label={ctaLabel}
          className="mt-[11%] self-start pointer-events-auto"
          buttonClassName="text-[length:clamp(16px,_1.11vw,_18.94px)] py-[0.875em] px-[2em]"
        />
        {/* What the tagline is measured by: its final wording, unseen. */}
        <span ref={sampleRef} aria-hidden className="invisible absolute left-0 top-0 font-gummi font-medium tracking-tight text-[100px] leading-none whitespace-nowrap">
          {HERO_TAGLINE}
        </span>
      </div>
      <div ref={hintRef} className="absolute z-20 right-[max(4.2vw,_22px)] bottom-[5svh]">
        <DragHint on={heroMounted} />
      </div>
    </HeroSection>
  );
}
