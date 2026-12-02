'use client';

import { useRef } from 'react';
import { useFitLine, useHeroTree, useMeasuredFrame, useScrollShift } from './hooks';
import { Cta, DragHint, HERO_TAGLINE, HeroSection, Tagline, Wordmark, taglineBox, type LayoutProps } from './parts';
import { SplitPicker } from './SplitPicker';
import { SPLIT_PLACEMENTS, useSplitPlacement, type SplitPlacement } from './splitPlacements';
import { cn } from '@/lib/cn';

/** The nav bar's depth, px: nothing of the tree rises into it. */
const NAV_PX = 92;
/** How far below the nav the crown's top may stand, as a fraction of the
 *  height. */
const HEADROOM = 0.05;
/** The least air between the copy's column and the tree's room, px (no
 *  branch comes within the fit's own 3% of the room's edge either). The
 *  ground, the tree's size and its point come from the placement
 *  (splitPlacements.ts, while they are compared). */
const COLUMN_GAP_PX = 16;
/** The tagline's width as a share of the wordmark's: both lines start on the
 *  column's left edge, and the tagline ends just inside the wordmark's last
 *  letter. */
const TAGLINE_SHARE = 0.94;

/**
 * Design A, "Split" (after Tresmares Capital and Agence F+): the copy is one
 * left-aligned column on the nav's margin, a quarter of the way down the
 * screen: the wordmark and, fitted to its width, the tagline, as one lockup,
 * with the beta sign-up under it. The right-hand side belongs to the tree. The tree's room starts well right
 * of the column, and no branch leaves it however the tree turns, so the tree
 * never touches the wordmark.
 *
 * Every placement here is measured from rendered pixels, not chosen by eye
 * (vectors are from the frame's centre, in percent of its width and height).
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
 * than the gap to the lockup. Now the gap between the two is the smallest
 * space in the row, so they read as one picture, and the tree's outer margin
 * is a little wider than the lockup's, because the meadow runs on under it
 * to the window's edge. Measured on eight finished trees per size (percent of
 * the width; a single tree is 27 to 40 wide):
 *
 *   1288 wide: left margin 9.7 | lockup 34.0 | gap  8.6 | tree 33.6 | right 14.2
 *   1512 wide: left margin 9.7 | lockup 34.0 | gap  9.8 | tree 32.1 | right 14.5
 *   1728 wide: left margin 9.7 | lockup 33.6 | gap 10.0 | tree 33.6 | right 13.2
 *
 * The crown's centre stands at 70% across (68 to 71.5 for a single tree;
 * on the mirror point it was 74), its top 41 to 43% down, the ground at 78%;
 * the sapling first shows at that point, on the ground line. Taken as ink,
 * wordmark, button, tree and meadow together centre within 2.5% of the
 * frame's middle across (on the mirror point, before the button joined the
 * lockup, 10.7% right of it). The nearest leaf stays 97 px or more from the
 * copy at 1288 wide, and the room never comes nearer the column than
 * COLUMN_GAP_PX, the fit's own 3% inside that.
 *
 * The bar carries no small wordmark over this hero (the page hides it until
 * the hero has scrolled away): the name is already here, large, and the two
 * would stand one above the other on the same margin. Nor does it carry the
 * sign-up or Get Started: over this hero the bar is Sign In alone (asked for
 * on 2026-12-02).
 */
export function HeroSplit(props: LayoutProps) {
  const [index, pick, mount, replay] = useSplitPlacement();
  const placement = SPLIT_PLACEMENTS[index];
  return (
    <>
      <SplitLayout key={`${placement.key}-${mount}`} {...props} placement={placement} />
      {props.tools && <SplitPicker index={index} onPick={pick} onReplay={replay} />}
    </>
  );
}

function SplitLayout({ heroMounted, heroText2, onBeta, ctaLabel, tools, placement }: LayoutProps & { placement: SplitPlacement }) {
  const { treeRef, setFrame } = useHeroTree(heroMounted);
  const copyRef = useRef<HTMLDivElement>(null);
  const taglineRef = useRef<HTMLParagraphElement>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  const sampleRef = useRef<HTMLSpanElement>(null);
  useFitLine(copyRef, sampleRef, TAGLINE_SHARE);

  useMeasuredFrame(
    setFrame,
    () => {
      const stage = treeRef.current, copy = copyRef.current;
      if (!stage || !copy || !stage.clientWidth || !stage.clientHeight) return null;
      const width = stage.clientWidth, height = stage.clientHeight;
      const top = NAV_PX / height;
      const { axis, reach: size } = placement.tree(width);
      const column = (copy.offsetLeft + copy.offsetWidth + COLUMN_GAP_PX) / width;
      // Guarded, the room may run under the copy (the fit keeps every branch
      // above the copy's last line clear of the column); otherwise it never
      // comes nearer the column than COLUMN_GAP_PX.
      const reach = Math.max(0, Math.min(size, placement.guard ? Math.min(axis, 1 - axis) : axis - column));
      const cta = ctaRef.current;
      const last = copy.offsetTop + (cta ? cta.offsetTop + cta.offsetHeight : copy.offsetHeight);
      return {
        rise: top + HEADROOM,
        top,
        side: 0,
        sideFrom: 2,   // no copy stands beside the tree's part
        ground: placement.ground,
        maxScale: placement.maxScale,
        left: axis - reach,
        right: axis + reach,
        copy: placement.guard ? { bottom: (last + COLUMN_GAP_PX) / height, right: column } : undefined,
        clear: taglineBox(taglineRef.current, copy, stage),
      };
    },
    [treeRef, copyRef, taglineRef, ctaRef],
  );
  // The copy rises a little faster than the page.
  useScrollShift(copyRef, -0.3);

  return (
    <HeroSection tools={tools}>
      <div ref={treeRef} data-testid="landing-hero-tree" className="absolute inset-0 z-0" />
      {/* The bottom fade (14% of the height, here 41% of a taller band), plus
          one in the bottom left corner, so the ground thins out before it
          runs under the copy. The corner's fade ends on the band's own top
          edge, so that edge never shows as a line. */}
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 z-10 pointer-events-none h-[34%] [background:radial-gradient(ellipse_60%_100%_at_0%_100%,_#F2F4F0_0%,_rgba(242,244,240,0.94)_52%,_rgba(242,244,240,0)_100%),_linear-gradient(0deg,_#F2F4F0_0%,_rgba(242,244,240,0.9)_9%,_rgba(242,244,240,0.55)_23%,_rgba(242,244,240,0)_41%)]"
      />
      {/* The column takes no pointer input, so a drag that starts beside
          the wordmark still reaches the tree. The placement sets where it
          stands and how wide it is. */}
      <div ref={copyRef} className={cn('absolute z-20 inset-y-0 flex flex-col pointer-events-none', placement.column)}>
        <Wordmark on={heroMounted} className="w-full" />
        <Tagline ref={taglineRef} on={heroMounted} text={heroText2} className="mt-[3.6%] text-[length:var(--fit,_clamp(26px,_2.4vw,_40px))] leading-[1.1] whitespace-nowrap" />
        {/* The beta sign-up stands under the lockup, on its left edge. The
            column ignores the pointer; the button does not. */}
        <Cta ref={ctaRef} on={heroMounted} onBeta={onBeta} label={ctaLabel} className="mt-[7%] self-start pointer-events-auto" />
        {/* What the tagline is measured by: its final wording, unseen. */}
        <span ref={sampleRef} aria-hidden className="invisible absolute left-0 top-0 font-gummi font-medium tracking-tight text-[100px] leading-none whitespace-nowrap">
          {HERO_TAGLINE}
        </span>
      </div>
      <DragHint on={heroMounted} className="absolute z-20 right-[max(4.2vw,_22px)] bottom-[5svh]" />
    </HeroSection>
  );
}
