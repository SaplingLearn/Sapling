'use client';

/**
 * The closing's map, drawn once: links, then course nodes and concepts
 * (flat blobs, the graph's outline: lib/graph/blobShape), then the unlinked
 * points. Nothing here moves on its own: useClosingMap writes every place,
 * size and colour (transform and opacity only), and shows the layer once it
 * has placed it, so nothing is drawn at the origin first.
 */
import { forwardRef, type ReactNode } from 'react';
import { nodeBlobPath, wobbleFor } from '@/lib/graph/blobShape';
import { cn } from '@/lib/cn';
import { CLUSTERS, FILL, MOTES, type MapNode } from './mapData';

/** A link: a 1 px box the hook turns, places and stretches. */
const LINK = 'absolute left-0 top-0 block h-[1.5px] w-px origin-[0_50%] [transform:scaleX(0)] [will-change:transform]';

/** A label's side, narrow then wide: the wide sides from 960 px (WIDE_FROM,
 *  written out for the class scanner), the hook's own test. The hook writes
 *  how far from the node. */
const SIDE = {
  above: '-translate-x-1/2 -translate-y-full',
  below: '-translate-x-1/2 translate-y-0',
  left: '-translate-x-full -translate-y-1/2',
  right: 'translate-x-0 -translate-y-1/2',
} as const;
const SIDE_WIDE = {
  above: 'min-[960px]:-translate-x-1/2 min-[960px]:-translate-y-full',
  below: 'min-[960px]:-translate-x-1/2 min-[960px]:translate-y-0',
  left: 'min-[960px]:-translate-x-full min-[960px]:-translate-y-1/2',
  right: 'min-[960px]:translate-x-0 min-[960px]:-translate-y-1/2',
} as const;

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

function Node({ n, colour, at }: { n: MapNode; colour: string; at: string }) {
  return (
    <span data-node={at} className="absolute left-0 top-0 block size-0 opacity-0 [will-change:transform,opacity]">
      <span data-grow className="absolute left-0 top-0 block size-0 [will-change:transform]">
        <Blob id={n.id} r={n.r}>
          {(d) => (
            <>
              <path d={d} fill={n.hub ? colour : FILL.unexplored} />
              {n.tiers?.map((t) => <path key={t} data-tier d={d} fill={FILL[t]} opacity={0} />)}
            </>
          )}
        </Blob>
      </span>
      <span
        data-label
        className={cn(
          'absolute left-0 top-0 block whitespace-nowrap [text-shadow:0_0_6px_var(--ld-page),_0_0_2px_var(--ld-page)]',
          n.hub ? 'font-display text-[15px] font-semibold leading-none text-moss-900' : 'font-sans text-[13px] leading-none text-moss-700',
          SIDE[n.labelNarrow],
          SIDE_WIDE[n.labelWide],
        )}
      >
        {n.label}
      </span>
    </span>
  );
}

export const ClosingMap = forwardRef<HTMLDivElement>(function ClosingMap(_, ref) {
  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute inset-0 z-0 select-none opacity-0 [transition:opacity_var(--dur-slow)_var(--ease-out)] data-[ready]:opacity-100"
    >
      {CLUSTERS.map((c, ci) => (
        <span key={c.code} className="contents">
          {c.edges.map(([a, b], ei) => <span key={`${a}-${b}`} data-edge={`${ci}-${ei}`} className={cn(LINK, 'bg-moss-300')} />)}
          {c.bridge !== undefined && <span data-bridge={ci} className={cn(LINK, 'bg-brand-forest/45')} />}
        </span>
      ))}
      {CLUSTERS.map((c, ci) => (
        <span key={c.code} className="contents">
          {c.nodes.map((n, ni) => <Node key={n.id} n={n} colour={c.colour} at={`${ci}-${ni}`} />)}
        </span>
      ))}
      {MOTES.map((m, i) => (
        <span key={m.id} data-mote={i} className="absolute left-0 top-0 block size-0 opacity-0 [will-change:transform,opacity]">
          <Blob id={m.id} r={m.r}>{(d) => <path d={d} fill={FILL[m.tier]} />}</Blob>
        </span>
      ))}
    </div>
  );
});
