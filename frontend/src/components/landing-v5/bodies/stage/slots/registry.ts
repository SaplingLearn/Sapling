/**
 * Temporary comparison harness inside the stage body: the sections after the
 * study loop whose designs are being compared, each a slot with its own
 * inline picker (Slot.tsx) and its own address parameter (`?more=b`,
 * `?screens=a`, ...). A variant lives in `slots/<slot>/<Variant>.tsx` and
 * exports `Variant`; `lazy.ts` maps them. `off` drops the slot from the
 * page. When the owner has picked, the winners move into the stage body and
 * this folder goes.
 */
import type { ProtoItem } from '../../../proto/ProtoPicker';

export type SlotKey = 'more' | 'screens' | 'start' | 'trust';

export interface SlotEntry {
  key: SlotKey;
  /** The picker's caption: which section this is. */
  title: string;
  /** The variants in picker order; the first is the default. */
  variants: readonly ProtoItem[];
}

export const OFF = 'off';

export const SLOTS: Record<SlotKey, SlotEntry> = {
  more: {
    key: 'more',
    title: 'Everything else',
    variants: [
      { key: 'a', name: '1', axis: 'Variant 1' },
      { key: 'b', name: '2', axis: 'Variant 2' },
      { key: 'c', name: '3', axis: 'Variant 3' },
      { key: 'now', name: 'Now', axis: 'The round-2 index: study guide strip, then flashcards and notes as rows' },
      { key: OFF, name: 'Off', axis: 'Leave the section out' },
    ],
  },
  screens: {
    key: 'screens',
    title: 'App screens',
    variants: [
      { key: 'a', name: '1', axis: 'Variant 1' },
      { key: 'b', name: '2', axis: 'Variant 2' },
      { key: 'c', name: '3', axis: 'Variant 3' },
      { key: OFF, name: 'Off', axis: 'Leave the section out' },
    ],
  },
  start: {
    key: 'start',
    title: 'How it starts',
    variants: [
      { key: 'a', name: '1', axis: 'Variant 1' },
      { key: 'b', name: '2', axis: 'Variant 2' },
      { key: OFF, name: 'Off', axis: 'Leave the section out' },
    ],
  },
  trust: {
    key: 'trust',
    title: 'Guardrails',
    variants: [
      { key: 'a', name: '1', axis: 'Variant 1' },
      { key: 'b', name: '2', axis: 'Variant 2' },
      { key: OFF, name: 'Off', axis: 'Leave the section out' },
    ],
  },
};

/** Page order of the slots after the stage. */
export const SLOT_ORDER: readonly SlotKey[] = ['more', 'screens', 'start', 'trust'];

export const isVariant = (slot: SlotKey, v: string | null | undefined): v is string =>
  v != null && SLOTS[slot].variants.some((x) => x.key === v);
