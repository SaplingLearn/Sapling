'use client';

/**
 * The desk under 1280 px (screens variant b): the same six windows as a
 * pile dealt down a phone-wide column, front first. Each is a card with its
 * label as a header and the page under it at the column's width, as tall as
 * the page's natural stop (PILE_BODY). Each card sticks one header lower
 * than the one before (plain CSS sticky: the reader's own scroll, nothing
 * animated), so the next card slides over it and the pile keeps every label
 * in view. Every card sits in a slot of one height (PILE_SLOT), so the pile
 * leaves in the order it came at the end of the list. On a phone each page
 * draws its own phone layout (the components read the window's width).
 */
import dynamic from 'next/dynamic';
import { useId, useRef } from 'react';
import { useStage } from '@/components/landing-v5/kit';
import { cn } from '@/lib/cn';
import { PILE_ORDER, windowById, type WindowId } from './layout';
import { PILE_BODY, PILE_CARD, PILE_SLOT, PILE_TOPS } from './look';
import { SheetHead } from './SheetHead';
import { windowSummary } from './summaries';

const Crop = dynamic(() => import('./crops').then((m) => m.Crop), { ssr: false, loading: () => null });

function Card({ id, index, store, mounted }: { id: WindowId; index: number; store: number; mounted: boolean }) {
  const summaryId = useId();
  const win = windowById(id);
  return (
    <li className={cn('sticky', PILE_TOPS[index], PILE_SLOT)}>
      <div role="img" tabIndex={0} aria-label={win.label} aria-describedby={summaryId} className={PILE_CARD}>
        <span id={summaryId} hidden>
          {windowSummary(id, store)}
        </span>
        <SheetHead win={win} size="pile" />
        <div inert aria-hidden className={cn('relative overflow-hidden', PILE_BODY[id])}>
          {mounted && <Crop id={id} store={store} />}
        </div>
      </div>
    </li>
  );
}

export function Pile({ store, className }: { store: number; className?: string }) {
  const ref = useRef<HTMLOListElement>(null);
  const { seen } = useStage(ref);
  return (
    <ol ref={ref} aria-label="Six pages of the app" className={cn('m-0 flex list-none flex-col gap-6 p-0', className)}>
      {PILE_ORDER.map((id, i) => (
        <Card key={id} id={id} index={i} store={store} mounted={seen} />
      ))}
    </ol>
  );
}
