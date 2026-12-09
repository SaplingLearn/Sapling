'use client';

/**
 * The closing's map, drawn once (mapData): the link into the button, the
 * links, then the points (flat blobs, the graph's outline:
 * lib/graph/blobShape). Nothing here moves on its own: useClosingMap
 * writes every place, size and link (transform and opacity only), and
 * shows the layer once it has placed it, so nothing is drawn at the origin
 * first.
 */
import { forwardRef, type ReactNode } from 'react';
import { nodeBlobPath, wobbleFor } from '@/lib/graph/blobShape';
import { cn } from '@/lib/cn';
import { LINK_MAX, POINTS } from './mapData';

/** A link: a 1 px box the hook turns, places and stretches. */
const LINK = 'absolute left-0 top-0 block h-px w-px origin-[0_50%] [transform:scaleX(0)] [will-change:transform]';

function Blob({ id, r, children }: { id: string; r: number; children: (d: string) => ReactNode }) {
  const d = nodeBlobPath(id, r, wobbleFor(r));
  const box = r + 3;
  return (
    <svg
      width={box * 2}
      height={box * 2}
      viewBox={`${-box} ${-box} ${box * 2} ${box * 2}`}
      className="absolute left-0 top-0 block -translate-x-1/2 -translate-y-1/2 overflow-visible"
    >
      {children(d)}
    </svg>
  );
}

export const ClosingMap = forwardRef<HTMLDivElement>(function ClosingMap(_, ref) {
  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute inset-0 z-0 select-none opacity-0 [transition:opacity_var(--dur-slow)_var(--ease-out)] data-[ready]:opacity-100"
    >
      <span data-bridge className={cn(LINK, 'h-[1.5px] bg-brand-forest/45')} />
      {Array.from({ length: LINK_MAX }, (_, i) => (
        <span key={i} data-link={i} className={cn(LINK, 'bg-moss-300/60')} />
      ))}
      {POINTS.map((p, i) => (
        <span key={p.id} data-point={i} className="absolute left-0 top-0 block size-0 opacity-0 [will-change:transform,opacity]">
          <span data-grow className="absolute left-0 top-0 block size-0 [will-change:transform]">
            <Blob id={p.id} r={p.r}>{(d) => <path d={d} fill={p.fill} />}</Blob>
          </span>
        </span>
      ))}
    </div>
  );
});
