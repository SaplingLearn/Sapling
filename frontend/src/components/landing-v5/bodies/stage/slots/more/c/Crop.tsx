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
 * The flashcard is the one crop you can use (an `operable` frame, touch
 * interactive): click, tap, Space or Enter turns the card (cardCrop). It is
 * also the only crop with a motion of its own: it turns once by itself, the
 * first time it is shown (stacked: when its line is the active one; in the
 * flow: when half of it is in view); under reduced motion it starts on its
 * answer. The others are pictures (`illustrative`, inert).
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

interface InsideProps {
  line: LineKey;
  stage: StageState;
  turn: boolean;
  placement: Placement;
  onFocus?: () => void;
}

function Inside({ line, stage, turn, placement, onFocus }: InsideProps) {
  switch (line) {
    case 'calendar':
      return <CalendarCrop placement={placement} />;
    case 'guide':
      return <GuideCrop />;
    case 'flashcards':
      return <CardCrop turn={turn && stage !== 'far'} reduced={stage === 'static'} onFocus={onFocus} />;
    case 'note':
      return <NoteCrop />;
  }
}

/** `onFocus`: the operable crop took focus (C.tsx brings its line in). */
export function Crop({ line, placement, shown, onFocus }: { line: Line; placement: Placement; shown: boolean; onFocus?: () => void }) {
  const store = useThreadMastery();
  const operable = line.key === 'flashcards';
  return (
    <ProductFrame
      name={line.name}
      summary={line.summary(store)}
      role={operable ? 'operable' : 'illustrative'}
      touch={operable ? 'interactive' : 'scroll-through'}
      size={BOX[line.key].size}
      reserve={BOX[line.key][placement]}
      className="w-full"
      testid={`more-c-crop-${line.key}`}
    >
      {(stage) => (
        <Inside line={line.key} stage={stage} placement={placement} onFocus={onFocus} turn={placement === 'stack' ? shown : stage === 'visible'} />
      )}
    </ProductFrame>
  );
}
