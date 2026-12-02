'use client';

import { SegmentedControl } from '@/components/ui';
import { HERO_DESIGNS, type HeroDesign } from './hooks';

/**
 * Temporary: switches between the three wide hero designs while they are
 * being compared (see useHeroDesign). Sits at the foot of the hero, above the
 * tree and below the nav. Delete with the designs that are not chosen.
 */
export function DesignSwitch({ design, onPick }: { design: HeroDesign; onPick: (d: HeroDesign) => void }) {
  return (
    <div className="absolute z-30 bottom-3 left-1/2 -translate-x-1/2 rounded-lg border border-moss-100 bg-bg-panel shadow-md p-1">
      <SegmentedControl options={HERO_DESIGNS} value={design} onChange={onPick} ariaLabel="Hero design" />
    </div>
  );
}
