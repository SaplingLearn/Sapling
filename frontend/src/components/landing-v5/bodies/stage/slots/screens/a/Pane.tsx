'use client';

/**
 * The window's page: one page at a time, the tab list's panel. Every page is
 * the app's own component on the sample semester (./livePages), drawn as a
 * picture: inert inside, named by one sentence (role img).
 *
 * A new page fades in over the old one once it has arrived (its chunk in
 * and mounted, the graph laid out): opacity only, over --dur on the app's
 * ease-out. The old page stays whole underneath until it is covered, so the
 * window never dips through the page colour or shows a page half built; a
 * page picked while the last is still arriving replaces it, over the page
 * that was whole. Under reduced motion the swap is instant. The next page is
 * fetched while this one shows.
 *
 * The panel itself is in the tab order (its content has nothing to focus),
 * as WAI-ARIA's tabs pattern asks. Its focus ring is drawn on a layer above
 * the pages (they are opaque and would cover an outline on the panel).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { TourPage } from '@/lib/landing/slots/screens-a/pages';
import { cn } from '@/lib/cn';
import { LIVE_PAGES, prefetchPage } from './livePages';

/** A 2 px forest ring above the page layers, on keyboard focus, 2 px in
 *  from the panel's edge (paper between): on the edge itself it would read
 *  as the forest frame round the panel, not as a ring. */
const FOCUS_RING = cn(
  'relative focus-visible:outline-none',
  "focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:z-10 focus-visible:after:content-['']",
  'focus-visible:after:pointer-events-none focus-visible:after:rounded-[inherit]',
  'focus-visible:after:shadow-[inset_0_0_0_2px_var(--color-bg),inset_0_0_0_4px_var(--color-brand-forest)]',
);

const LAYER =
  'absolute inset-0 overflow-hidden bg-bg transition-opacity duration-(--dur) ease-(--ease-out) motion-reduce:transition-none';

function Page({ page, onReady }: { page: TourPage; onReady: () => void }) {
  const Live = LIVE_PAGES[page.kind];
  return (
    <div role="img" aria-label={page.alt} className="absolute inset-0">
      <Live onReady={onReady} />
    </div>
  );
}

const noop = () => {};

export interface PaneProps {
  pages: TourPage[];
  index: number;
  id: string;
  className?: string;
}

export function Pane({ pages, index, id, className }: PaneProps) {
  // `under`: the last page that was whole, kept beneath while the new one
  // arrives and fades in (state adjusted while rendering, React's pattern
  // for state that follows a prop), dropped once it is covered.
  const [shown, setShown] = useState(index);
  const [ready, setReady] = useState(false);
  const [under, setUnder] = useState<number | null>(null);
  if (shown !== index) {
    if (index === under) {
      // Back to the page beneath: it is whole already, and covers the one
      // that was showing at once.
      setUnder(null);
      setReady(true);
    } else {
      if (ready) setUnder(shown);
      setReady(false);
    }
    setShown(index);
  }
  const onReady = useCallback(() => setReady(true), []);
  // The page beneath goes once the new one has faded in over it: at the end
  // of its fade (transitionend), or, when nothing fades (it became ready
  // before its first paint, or motion is reduced), a frame later.
  const top = useRef<HTMLDivElement>(null);
  const covered = useCallback(() => setUnder(null), []);
  useEffect(() => {
    if (!ready || under === null) return;
    const f = requestAnimationFrame(() => {
      const fading = top.current?.getAnimations?.().some((a) => a.playState === 'running');
      if (!fading) covered();
    });
    return () => cancelAnimationFrame(f);
  }, [ready, under, covered]);
  useEffect(() => {
    prefetchPage(pages[(index + 1) % pages.length].kind);
  }, [pages, index]);

  const page = pages[index];
  const below = under !== null && under !== index ? pages[under] : null;
  return (
    <div
      id={id}
      role="tabpanel"
      tabIndex={0}
      aria-label={`${page.label} page`}
      className={cn(FOCUS_RING, 'overflow-hidden bg-bg', className)}
    >
      {below && (
        <div key={below.href} aria-hidden className={LAYER}>
          <Page page={below} onReady={noop} />
        </div>
      )}
      <div
        key={page.href}
        ref={top}
        className={cn(LAYER, ready ? 'opacity-100' : 'opacity-0')}
        data-ready={ready || undefined}
        onTransitionEnd={(e) => {
          if (ready && e.target === e.currentTarget) covered();
        }}
      >
        <Page page={page} onReady={onReady} />
      </div>
    </div>
  );
}
