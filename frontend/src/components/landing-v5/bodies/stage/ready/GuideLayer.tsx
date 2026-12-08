'use client';

/**
 * The guide, in the frame (layer 3): the app's own space panel, "How this
 * guide spends its space" (components/studyGuide/reader SpacePanel), on the
 * stage's guide for Exam 2 (lib/landing/bodies/stage/guide: written after
 * the quiz, Eigenvalues where Grow left it, its space re-shared by tier as
 * the app's planner shares it). Pinned, the bar (the painter draws it once
 * the map's nodes have become it) with the guide's caption under it; the
 * section ends on it. Still, the app's panel with its legend.
 *
 * The app's tier fills are pointed at the graph's colours (one palette), so
 * a node and its segment are the same colour.
 *
 * Wide (a laptop's "after" layout), the bar runs the stage's width.
 */
import { useMemo, type CSSProperties, type Ref } from 'react';
import { SpacePanel } from '@/components/studyGuide/reader/GuideHeader';
import { MASTERY_PALETTE } from '@/lib/graph/nodeStyle';
import { stageGuide } from '@/lib/landing/bodies/stage/guide';
import { useThreadMastery } from '@/lib/landing/thread';
import type { GuideDetail } from '@/lib/studyGuide/types';
import { cn } from '@/lib/cn';
import type { Mode } from './useMode';

/** The app's tier fills pointed at the graph's colours: one palette
 *  (copied from bodies/stage/stageGuideReader.tsx ONE_PALETTE). */
export const ONE_PALETTE = {
  '--state-mastery': MASTERY_PALETTE.mastered,
  '--state-progress': MASTERY_PALETTE.learning,
  '--state-struggle': MASTERY_PALETTE.struggling,
  '--state-neutral': MASTERY_PALETTE.unexplored,
} as CSSProperties;

/** The guide's mastered section: the arc's traveller, which drops alone
 *  into the narrow last slot. The last one, so a quiz that masters
 *  Eigenvalues still sends Vector spaces (mastered in the sample from the
 *  start). */
export const masteredOf = (guide: GuideDetail) => {
  const tiers = guide.content.sections.map((s) => s.tier);
  const i = tiers.lastIndexOf('mastered');
  return { index: i, section: guide.content.sections[i] };
};

/** The panel. Pinned: the bar on top and the guide's caption under it,
 *  below the names the painter lays under the bar (--md-lab), the caption
 *  following --md-head; no legend (the names and tiers under the bar name
 *  every segment), no ground. Still: the app's panel, its legend kept, on
 *  the frame's paper (on the panel's own ground its learning tier text
 *  falls under 4.5:1). */
const PANEL_PIN = cn(
  '[&>div]:bg-transparent [&>div]:p-0 [&>div]:rounded-none [&>div]:flex-col-reverse',
  '[&_[data-testid=guide-space-bar]>ul]:hidden',
  '[&>div>div:first-child]:mt-[var(--md-lab,40px)] [&>div>div:first-child]:opacity-[var(--md-head,1)] [&>div>div:first-child]:[translate:0_calc(6px*(1-var(--md-head,1)))]',
);
const PANEL_STILL = '[&>div]:bg-transparent [&>div]:px-0';

/** Product text at 16 px or more where there is room: the panel's zoom, by
 *  form. A laptop under 820 px tall gives some type back for room; under
 *  760 px the app's own size. The height ranges do not overlap (each class
 *  is whole, for the class scanner). */
const ZOOM: Record<Mode, string> = {
  pin: cn('[zoom:1.25] [--space-bar-height:80px] [@media(min-height:761px)_and_(max-height:820px)]:[zoom:1.12]', '[@media(max-height:760px)]:[zoom:1]'),
  phone: '[zoom:1.1] [--space-bar-height:64px]',
  still: '[zoom:1.15] [--space-bar-height:36px] max-sm:[zoom:1.05]',
};

/** The wide layout's panel: a longer, lower bar (it runs the stage's
 *  width), by form; still, from 1024 px (the split's under it). */
const WIDE_ZOOM = {
  pin: cn('[zoom:1.12] [--space-bar-height:64px] [@media(min-height:761px)_and_(max-height:820px)]:[zoom:1.06]', '[@media(max-height:760px)]:[zoom:1]'),
  still: 'lg:[zoom:1.15] lg:[--space-bar-height:44px]',
} as const;

function zoomOf(mode: Mode, wide: boolean): string {
  if (!wide || mode === 'phone') return ZOOM[mode];
  return mode === 'pin' ? WIDE_ZOOM.pin : cn(ZOOM.still, WIDE_ZOOM.still);
}

export function useStageGuide(): GuideDetail {
  const store = useThreadMastery();
  return useMemo(() => stageGuide(store), [store]);
}

export function GuidePanel({ mode, wide = false, panelRef, className }: { mode: Mode; wide?: boolean; panelRef?: Ref<HTMLDivElement>; className?: string }) {
  const guide = useStageGuide();
  return (
    <div className={className}>
      <div ref={panelRef} className={cn(mode === 'still' ? PANEL_STILL : PANEL_PIN, zoomOf(mode, wide))} style={ONE_PALETTE} data-md-panel>
        <SpacePanel guide={guide} />
      </div>
    </div>
  );
}

/** The still form: the panel with its legend. */
export function GuideLayer({ wide = false, className }: { wide?: boolean; className?: string }) {
  return (
    <div className={className} data-testid="exam-ready-guide">
      <GuidePanel mode="still" wide={wide} />
    </div>
  );
}
