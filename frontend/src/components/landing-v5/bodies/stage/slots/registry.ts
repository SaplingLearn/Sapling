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
      { key: 'a', name: 'Expanding index', axis: 'Five full-width rows that open in place onto each tool’s real screen' },
      { key: 'b', name: 'Tool tabs', axis: 'Centred tabs over one wide frame, with a gentle autoplay that stops on use' },
      { key: 'c', name: 'Rapid fire', axis: 'Question-and-answer lines, each bringing a 1:1 crop of the real component' },
      { key: 'now', name: 'Now', axis: 'The round-2 index: study guide strip, then flashcards and notes as rows' },
      { key: OFF, name: 'Off', axis: 'Leave the section out' },
    ],
  },
  screens: {
    key: 'screens',
    title: 'App screens',
    variants: [
      { key: 'a', name: 'One window', axis: 'One app window; the real nav picks the page' },
      { key: 'b', name: 'Desk', axis: 'Real page tops dealt onto a desk, overlapping' },
      { key: 'c', name: 'Crop rail', axis: 'A native scroll rail of mixed-size 1:1 crops with bold captions' },
      { key: OFF, name: 'Off', axis: 'Leave the section out' },
    ],
  },
  start: {
    key: 'start',
    title: 'How it starts',
    variants: [
      { key: 'a', name: 'Semester', axis: 'Week 1 to finals, each stop swapping one real component into one frame' },
      { key: 'b', name: 'First upload', axis: 'Three steps: drop in your syllabus, Sapling reads it, your map appears' },
      { key: OFF, name: 'Off', axis: 'Leave the section out' },
    ],
  },
  trust: {
    key: 'trust',
    title: 'Trust',
    variants: [
      { key: 'a', name: 'Guardrails', axis: 'One statement, three verified claims, a replayed tutor session' },
      { key: 'b', name: 'Spec sheet', axis: 'Sapling at a glance: a tech-specs sheet, every value true in the code' },
      { key: OFF, name: 'Off', axis: 'Leave the section out' },
    ],
  },
};

/** Page order of the slots after the stage. */
export const SLOT_ORDER: readonly SlotKey[] = ['more', 'screens', 'start', 'trust'];

export const isVariant = (slot: SlotKey, v: string | null | undefined): v is string =>
  v != null && SLOTS[slot].variants.some((x) => x.key === v);
