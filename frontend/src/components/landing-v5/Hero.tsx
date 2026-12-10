'use client';

import { HeroSplit } from './hero/HeroSplit';
import { HeroStacked } from './hero/HeroStacked';
import { useWideHero } from './hero/hooks';
import type { HeroProps } from './hero/parts';

/**
 * The landing hero: the wordmark, the tagline, the CTA and the 3D procedural
 * tree (lib/landing/engine/tree). In both layouts the tree stands clear of
 * the wordmark and of the copy.
 *
 * A wide, landscape window gets the split hero (hero/HeroSplit): the copy on
 * the left, the tree on the right. Everything else — phones, tablets, narrow
 * or portrait windows — gets the stacked hero. Switching layout remounts the
 * tree, which then grows again from the ground.
 */
export function Hero(props: HeroProps) {
  const wide = useWideHero();
  return wide ? <HeroSplit {...props} /> : <HeroStacked {...props} />;
}
