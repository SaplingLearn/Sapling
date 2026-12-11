'use client';

/**
 * MA 242's map, in the frame (layer 1): the app's own graph (components/
 * graph/KnowledgeGraph2D, legible, in mastery colours) on the course view
 * of the sample semester (lib/landing/bodies/stage/graphData `course`), with
 * Eigenvalues where Grow left it (the visitor's quiz, or the recorded run),
 * so the map is the Stage's Map step one step wider and in Saturday's
 * colours. It is a picture here (hidden from a screen reader; the pointer
 * passes through it), mounted once the section is near and laid out long
 * before it is reached.
 *
 * The painter drives it through the lane's opacity (it draws in as the
 * frame docks), one custom property and one attribute, as CSS on the app's
 * marks (no per-frame render, no new layout):
 *   --md-rest     every link and every node but the guide's four
 *   data-swapped  the four's marks and names are hidden: their puppets and
 *                 the copies of their names have taken over
 */
import { useMemo } from 'react';
import { KnowledgeGraph2D } from '@/components/graph/KnowledgeGraph2D';
import { useGraphSize } from '@/components/graph/useGraphSize';
import { stageGraph } from '@/lib/landing/bodies/stage/graphData';
import { growTarget } from '@/lib/landing/bodies/stage/story';
import { useThreadMastery } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';

/** The guide's four, by the ends of their node ids (each unique in MA 242:
 *  "Vector spaces" by its last word, apart from "Vectors"). Whole literals
 *  for the class scanner; d.test holds them to the guide. */
export const KEEP_SUFFIXES = ['Eigenvalues', 'Diagonalization', 'Determinants', 'spaces'] as const;

const REST = '[&_[data-testid=graph-node]:not([data-node-id$="Eigenvalues"]):not([data-node-id$="Diagonalization"]):not([data-node-id$="Determinants"]):not([data-node-id$="spaces"])]:!opacity-[var(--md-rest,1)]';

const LANE = cn(
  REST,
  '[&_[data-testid=graph-edge]]:!opacity-[var(--md-rest,1)] [&_[data-testid=graph-edge]]:[marker-end:none]',
  '[&_[data-testid=graph-node]]:![transition:none] [&_[data-testid=graph-edge]]:![transition:none]',
  '[&_[data-testid=graph-node]_text]:[paint-order:stroke] [&_[data-testid=graph-node]_text]:[stroke:var(--color-bg-panel)] [&_[data-testid=graph-node]_text]:[stroke-width:6px] [&_[data-testid=graph-node]_text]:[stroke-linejoin:round]',
  'data-[swapped]:[&_[data-testid=graph-node-circle]]:!opacity-0 data-[swapped]:[&_[data-testid=graph-node]_text]:!opacity-0',
  '[&_[data-testid=graph-zoom-controls]]:hidden',
);

/** Room round the graph's box it may draw into: a phone's names reach
 *  into the frame's side margins (Pinned insets the lane to make them). */
const BLEED = { top: 12, right: 20, bottom: 8, left: 20 };
const PHONE_BLEED = { top: 12, right: 44, bottom: 8, left: 44 };
/** No concept label under 14 px (16 off a phone). */
const PHONE_LABELS = { minPx: 14 };
const WIDE_LABELS = { minPx: 16 };

/** The wide layout's map fills the stage, centred: drawn at the split's
 *  scale while the stage is tall enough to hold the course view over the
 *  bar (about 228 px of height per unit of zoom), smaller in a shorter one. */
export const wideZoom = (h: number) => Math.min(2.2, Math.max(1.6, h / 228));

export function MapLayer({ laneRef, on, phone, wide = false, className }: { laneRef: (el: HTMLDivElement | null) => void; on: boolean; phone: boolean; wide?: boolean; className?: string }) {
  const store = useThreadMastery();
  const graph = useMemo(() => stageGraph('course', growTarget(store)), [store]);
  const [sizeRef, size] = useGraphSize<HTMLDivElement>({ w: 715, h: 430 });
  return (
    <div aria-hidden className={cn('pointer-events-none', className)}>
      <div
        ref={(el) => {
          sizeRef(el);
          laneRef(el);
        }}
        data-md-lane
        className={cn('relative h-full w-full', LANE)}
      >
        {on && size && (
          <KnowledgeGraph2D
            legible
            tooltip={false}
            nodes={graph.nodes}
            edges={graph.edges}
            width={size.w}
            height={size.h}
            colorMode="mastery"
            bleed={phone ? PHONE_BLEED : BLEED}
            initialZoom={phone ? 2.0 : wide ? wideZoom(size.h) : 2.2}
            conceptLabels={phone ? PHONE_LABELS : WIDE_LABELS}
            pauseWhenOffscreen={false}
          />
        )}
      </div>
    </div>
  );
}
