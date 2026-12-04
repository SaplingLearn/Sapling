'use client';

/**
 * The window's page: one page at a time, the tab list's panel. A page is a
 * real screenshot cropped to its page area (Shot; the shot's own sidebar left
 * out: the window's rail is the one sidebar) or the calendar, live.
 *
 * A new page fades in over the old one once it has arrived (its image
 * loaded, or the calendar mounted): opacity only, 240 ms on the app's
 * ease-out. The old page stays whole underneath until it is covered, so the
 * window never dips through the page colour or shows a page half decoded,
 * however slow the network; a page picked while the last is still arriving
 * replaces it, over the page that was whole. Under reduced motion the swap
 * is instant. The next page is fetched while this one shows.
 */
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import { preload } from 'react-dom';
import type { TourPage } from '@/lib/landing/slots/screens-a/pages';
import { cn } from '@/lib/cn';
import { Shot } from './Shot';

const loadCalendar = () => import('./CalendarPage').then((m) => m.CalendarPage);
const CalendarPage = dynamic(loadCalendar, { ssr: false, loading: () => null });

const FADE_MS = 240;

const LAYER =
  'absolute inset-0 overflow-hidden bg-bg transition-opacity duration-[240ms] ease-[var(--ease-out)] motion-reduce:transition-none';

function Page({ page, onReady }: { page: TourPage; onReady: () => void }) {
  if (page.view.kind === 'shot') return <Shot alt={page.alt} onReady={onReady} {...page.view} />;
  return (
    <div role="img" aria-label={page.alt} className="absolute inset-0">
      <CalendarPage onReady={onReady} />
    </div>
  );
}

/** Fetch a page before it is shown. */
function prefetch(page: TourPage) {
  if (page.view.kind === 'shot') preload(page.view.src, { as: 'image' });
  else void loadCalendar();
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
      // Back to the page beneath: it is whole already.
      setUnder(ready ? shown : null);
      setReady(true);
    } else {
      if (ready) setUnder(shown);
      setReady(false);
    }
    setShown(index);
  }
  const onReady = useCallback(() => setReady(true), []);
  useEffect(() => {
    if (!ready || under === null) return;
    const t = window.setTimeout(() => setUnder(null), FADE_MS + 60);
    return () => window.clearTimeout(t);
  }, [ready, under]);
  useEffect(() => {
    prefetch(pages[(index + 1) % pages.length]);
  }, [pages, index]);

  const page = pages[index];
  const below = under !== null && under !== index ? pages[under] : null;
  return (
    <div id={id} role="tabpanel" aria-label={`${page.label} page`} className={cn('overflow-hidden bg-bg', className)}>
      {below && (
        <div key={below.href} aria-hidden className={LAYER}>
          <Page page={below} onReady={noop} />
        </div>
      )}
      <div key={page.href} className={cn(LAYER, ready ? 'opacity-100' : 'opacity-0')} data-ready={ready || undefined}>
        <Page page={page} onReady={onReady} />
      </div>
    </div>
  );
}
