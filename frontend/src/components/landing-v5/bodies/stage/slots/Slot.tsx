'use client';

/**
 * Temporary comparison harness: one compared section after the study loop,
 * with its own picker above it while comparing (development, or a link that
 * asks for a body), then the picked variant, fetched only when picked.
 */
import { Fragment } from 'react';
import { ProtoPicker } from '../../../proto/ProtoPicker';
import { WRAP } from '../../../kit';
import { cn } from '@/lib/cn';
import { LAZY } from './lazy';
import { OFF, SLOTS, type SlotKey } from './registry';
import { useSlot } from './useSlot';
import type { SlotProps } from './types';

const comparing = () =>
  process.env.NODE_ENV === 'development' ||
  (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('body'));

export function Slot({ slot, ...props }: { slot: SlotKey } & SlotProps) {
  const { variant, pick, mount, replay } = useSlot(slot);
  const entry = SLOTS[slot];
  const Variant = variant === OFF ? null : LAZY[slot][variant];
  const index = Math.max(0, entry.variants.findIndex((v) => v.key === variant));
  return (
    <div data-slot={slot} data-variant={variant}>
      {comparing() && (
        <div className={cn(WRAP, 'flex items-center gap-3 pt-6')} data-slot-picker>
          <span className="font-sans text-sm font-semibold text-moss-700">{entry.title}</span>
          <ProtoPicker
            items={entry.variants}
            index={index}
            onPick={(i) => pick(entry.variants[i].key)}
            onReplay={replay}
            position="inline"
            keys={false}
            label={`${entry.title} variants`}
          />
        </div>
      )}
      <Fragment key={`${variant}-${mount}`}>{Variant ? <Variant {...props} /> : null}</Fragment>
    </div>
  );
}
