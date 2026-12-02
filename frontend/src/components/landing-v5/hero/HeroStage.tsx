'use client';

import { useRef } from 'react';
import { useHeroTree, useMeasuredFrame } from './hooks';
import { DragHint, HeroSection, Tagline, Wordmark, type LayoutProps } from './parts';

/** The panel's ground colour where the tree's distance fades out. Literal,
 *  because it feeds the WebGL fog; it is the panel gradient's lower tone. */
const PANEL_FOG = '#E4EADB';
/** How much larger than the original the tree may be drawn in the panel. */
const PANEL_MAX_SCALE = 2;

/**
 * Design C, "Stage" (after Lusion): the copy is a band under the nav — the
 * wordmark and its tagline on the left, the CTA on the right — and the tree
 * lives below it in a large rounded panel of its own, like a
 * window onto a garden. The panel is the tree's whole world (its canvas is
 * the panel), so the tree cannot touch the wordmark.
 */
export function HeroStage({ heroMounted, heroText2, tools }: LayoutProps) {
  const { treeRef, setFrame } = useHeroTree(heroMounted, PANEL_FOG);
  const panelRef = useRef<HTMLDivElement>(null);

  useMeasuredFrame(
    setFrame,
    // Fractions of the panel: the crown a little under its top edge, the
    // trunk a fifth above its bottom, so the ground runs out under the frame.
    // The panel is far shorter than the window the original sizes its tree
    // for, so the picture may be drawn larger to fill it.
    () => ({ rise: 0.1, top: 0.04, side: 0, sideFrom: 2, ground: 0.8, maxScale: PANEL_MAX_SCALE }),
    [panelRef],
  );

  return (
    <HeroSection
      tools={tools}
      className="flex flex-col gap-[clamp(18px,_3svh,_32px)] px-[max(4.2vw,_22px)] pt-[clamp(88px,_11svh,_124px)] pb-[4svh]"
    >
      <div className="relative z-20 shrink-0 flex items-end justify-between gap-10">
        <div>
          <Wordmark on={heroMounted} className="w-[clamp(260px,_27vw,_460px)]" />
          <Tagline on={heroMounted} text={heroText2} className="mt-[clamp(4px,_0.7vw,_12px)] text-[clamp(24px,_2.2vw,_36px)] whitespace-nowrap" />
        </div>
      </div>

      {/* The stage. A sage ground with a soft light from above, a hairline
          edge and a low shadow, so it reads as a surface set into the page. */}
      <div
        ref={panelRef}
        className="relative z-10 flex-1 min-h-[300px] overflow-hidden rounded-[clamp(20px,_2.2vw,_36px)] [background:radial-gradient(ellipse_70%_60%_at_50%_0%,_rgba(255,255,255,0.75)_0%,_rgba(255,255,255,0)_100%),_linear-gradient(180deg,_#EEF2E8_0%,_#E4EADB_100%)] [box-shadow:inset_0_0_0_1px_rgba(68,93,34,0.10),_0_40px_80px_-48px_rgba(48,66,24,0.45)]"
      >
        <div ref={treeRef} data-testid="landing-hero-tree" className="absolute inset-0" />
        <DragHint on={heroMounted} className="absolute left-[clamp(16px,_1.8vw,_28px)] bottom-[clamp(14px,_1.6vw,_24px)]" />
      </div>
    </HeroSection>
  );
}
