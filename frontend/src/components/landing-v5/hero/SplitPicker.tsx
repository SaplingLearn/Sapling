'use client';

/**
 * Temporary: flips the split hero between its candidate placements
 * (splitPlacements.ts), through the landing's shared comparison picker
 * (proto/ProtoPicker). Number keys and the arrow keys switch, R replays (the
 * tree grows again). It sits at the top: the hero's own design switch holds
 * the bottom centre. Its keys work only while the hero is on screen; below
 * it, the body picker has them. Deleted with splitPlacements.ts.
 */
import { ProtoPicker } from '../proto/ProtoPicker';
import { usePastHero } from './hooks';
import { SPLIT_PLACEMENTS } from './splitPlacements';

export function SplitPicker({ index, onPick, onReplay }: { index: number; onPick: (i: number) => void; onReplay: () => void }) {
  const pastHero = usePastHero();
  return <ProtoPicker items={SPLIT_PLACEMENTS} index={index} onPick={onPick} onReplay={onReplay} position="top" keys={!pastHero} />;
}
