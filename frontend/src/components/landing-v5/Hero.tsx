'use client';

import { DesignSwitch } from './hero/DesignSwitch';
import { HeroCentred } from './hero/HeroCentred';
import { HeroSplit } from './hero/HeroSplit';
import { HeroStacked } from './hero/HeroStacked';
import { HeroStage } from './hero/HeroStage';
import { useWideHero, type HeroDesign } from './hero/hooks';
import type { HeroProps } from './hero/parts';

const WIDE = { a: HeroSplit, b: HeroCentred, c: HeroStage } as const;

/**
 * The landing hero: the wordmark, the tagline, the CTA and the 3D procedural
 * tree (lib/landing/engine/tree). In every layout the tree stands clear of
 * the wordmark and of the copy.
 *
 * A wide, landscape window gets one of three compositions that are being
 * compared (hero/HeroSplit, HeroCentred, HeroStage; `/?hero=a|b|c`, or the
 * switcher shown in development and on such a link). Everything else — phones,
 * tablets, narrow or portrait windows — gets the stacked hero. Switching
 * layout remounts the tree, which then grows again from the ground.
 */
export function Hero({
  design,
  onDesign,
  asked,
  ...props
}: HeroProps & {
  /** Which wide composition, from the page's `useHeroDesign` (the bar reads
   *  it too: the split hides the bar's small wordmark). */
  design: HeroDesign;
  onDesign: (d: HeroDesign) => void;
  /** The address asked for a design: show the switcher outside development. */
  asked: boolean;
}) {
  const wide = useWideHero();
  if (!wide) return <HeroStacked {...props} />;
  const Layout = WIDE[design];
  const comparing = asked || process.env.NODE_ENV === 'development';
  return <Layout {...props} tools={comparing ? <DesignSwitch design={design} onPick={onDesign} /> : undefined} />;
}
