'use client';

/**
 * One line's crop: a ProductFrame (one picture, named and described; its
 * inside inert) holding a 1:1 crop of the real component, each crop its own
 * chunk, fetched when the frame first comes within a screen. Every frame is
 * the column's width; its height is its own crop's (BOX), reserved per
 * placement so nothing shifts when the chunk arrives:
 *
 *   stack  wide windows: the four stand in one place in the sticky column,
 *          and only the active one is shown (C.tsx).
 *   flow   phones: each follows its line in the page's flow.
 *
 * The flashcard is the only crop with a motion of its own (cardCrop): it
 * turns once, the first time it is shown (stacked: when its line is the
 * active one; in the flow: when half of it is in view), never under reduced
 * motion.
 */
import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import { ProductFrame } from '@/components/landing-v5/kit';
import type { StageState } from '@/components/landing-v5/kit';
import { useThreadMastery } from '@/lib/landing/thread';
import type { Line, LineKey } from './lines';

export type Placement = 'stack' | 'flow';

const chunk = <P extends object>(load: () => Promise<ComponentType<P>>) => dynamic(load, { ssr: false, loading: () => null });

const CalendarCrop = chunk(() => import('./calendarCrop').then((m) => m.CalendarCrop));
const GuideCrop = chunk(() => import('./guideCrop').then((m) => m.GuideCrop));
const CardCrop = chunk(() => import('./cardCrop').then((m) => m.CardCrop));
const NoteCrop = chunk(() => import('./noteCrop').then((m) => m.NoteCrop));

/** Each crop's box. The calendar is a fixed window on a wider grid (cut at
 *  its right and bottom, by placement); the others take their content's
 *  height, which a phone's narrower column wraps taller, so each reserves
 *  about that height until its chunk arrives. */
const BOX: Record<LineKey, { size: 'fixed' | 'grow' } & Record<Placement, string>> = {
  calendar: { size: 'fixed', stack: 'h-[400px]', flow: 'h-[300px]' },
  guide: { size: 'grow', stack: 'min-h-[300px]', flow: 'min-h-[380px]' },
  flashcards: { size: 'grow', stack: 'min-h-[430px]', flow: 'min-h-[420px]' },
  note: { size: 'grow', stack: 'min-h-[250px]', flow: 'min-h-[250px]' },
};

function Inside({ line, stage, turn }: { line: LineKey; stage: StageState; turn: boolean }) {
  switch (line) {
    case 'calendar':
      return <CalendarCrop />;
    case 'guide':
      return <GuideCrop />;
    case 'flashcards':
      return <CardCrop turn={turn && stage !== 'static' && stage !== 'far'} />;
    case 'note':
      return <NoteCrop />;
  }
}

export function Crop({ line, placement, shown }: { line: Line; placement: Placement; shown: boolean }) {
  const store = useThreadMastery();
  return (
    <ProductFrame
      name={line.name}
      summary={line.summary(store)}
      role="illustrative"
      touch="scroll-through"
      size={BOX[line.key].size}
      reserve={BOX[line.key][placement]}
      className="w-full"
      testid={`more-c-crop-${line.key}`}
    >
      {(stage) => <Inside line={line.key} stage={stage} turn={placement === 'stack' ? shown : stage === 'visible'} />}
    </ProductFrame>
  );
}
