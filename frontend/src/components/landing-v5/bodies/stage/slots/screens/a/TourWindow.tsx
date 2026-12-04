'use client';

/**
 * The app tour: one window in the app's own shell, whose sidebar is the
 * picker, each page the app's own component on the sample semester. Wide (1024 px up) the window is the app as it stands: the rail
 * (Rail) as its left column on the shell's fill, the page a rounded paper
 * panel 8 px inside the frame (components/ShellFrame), one page at a time
 * (Pane). It runs wider than the copy above it, to 1240 px, the widest
 * thing on the page: the app at nearly its own size. Narrow, a row of
 * chips (Chips) stands above a window that is the page alone, edge to edge
 * on a phone, as every frame on the page is.
 *
 * It opens on the calendar. While the window is at least half in view and
 * nobody has touched the picker, the tour shows the next page every 6.5 s,
 * once round, with a
 * progress line on the active tab (Hairline). Picking a page, a key on the
 * picker or focus in it hands the tour over; Pause stops it in place. Under
 * reduced motion nothing plays and the swap is instant.
 *
 * Under the window, one line says what the current page does for the
 * student (Caption). It is not a live region: the tab says which page is
 * showing.
 */
import { useCallback, useEffect, useId, useRef } from 'react';
import { ProductFrame, useStage } from '../../../../../kit';
import { DWELL_MS, START_INDEX, TOUR_PAGES, TOUR_SECTIONS } from '@/lib/landing/slots/screens-a/pages';
import { useIsMobile } from '@/lib/useIsMobile';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { cn } from '@/lib/cn';
import { FULL_BLEED } from '../../../StageChapter';
import { Caption } from './Caption';
import { Chips } from './Chips';
import { Hairline } from './Hairline';
import { prefetchPage } from './livePages';
import { Pane } from './Pane';
import { Rail } from './Rail';
import { useDocumentVisible } from './useDocumentVisible';
import { useTour } from './useTour';
import type { PickerProps } from './types';

/** Wide, the window runs to 1240 px (or the screen less 24 px a side),
 *  centred on the copy's measure. */
const BREAKOUT = 'lg:mx-[calc((100%_-_min(1240px,_100vw_-_48px))_/_2)]';

const FRAME_BOX = 'h-[min(600px,_72svh)] sm:h-[min(640px,_70svh)] lg:h-[clamp(600px,_76svh,_680px)]';

const SUMMARY =
  'The app’s sidebar beside one of its pages at a time, each on a sample student’s Fall 2026 semester: the dashboard’s map, the tutor, a flashcard review, the library, the calendar and a course’s grades. Pick a page in the sidebar to show it.';

export function TourWindow() {
  const ref = useRef<HTMLDivElement>(null);
  const { stage } = useStage(ref);
  const reduced = usePrefersReducedMotion();
  const narrow = useIsMobile(1024);
  const tour = useTour(TOUR_PAGES.length, !reduced, START_INDEX);
  const uid = useId();
  const tabId = useCallback((wide: boolean) => (i: number) => `${uid}-${wide ? 'rail' : 'chip'}-${i}`, [uid]);
  const panelId = `${uid}-page`;
  const showing = useDocumentVisible();
  const running = tour.playing && stage === 'visible' && showing;
  // The opening page's chunk, as soon as the window is within a screen, so
  // its first showing does not wait on the network.
  const near = stage !== 'far';
  useEffect(() => {
    if (near) prefetchPage(TOUR_PAGES[START_INDEX].kind);
  }, [near]);

  const hairline = (wide: boolean) =>
    tour.playing && wide === !narrow ? (
      <Hairline
        key={tour.index}
        running={running}
        durationMs={DWELL_MS}
        onDone={tour.next}
        className={wide ? 'inset-x-3 bottom-[3px]' : 'inset-x-4 bottom-[5px]'}
      />
    ) : null;

  const picker = (wide: boolean): PickerProps => ({
    pages: TOUR_PAGES,
    sections: TOUR_SECTIONS,
    index: tour.index,
    tabId: tabId(wide),
    panelId,
    onPick: tour.pick,
    onTakeOver: tour.takeOver,
    hairline: hairline(wide),
  });

  return (
    <div ref={ref} className={BREAKOUT} data-testid="landing-app-tour">
      <Chips {...picker(false)} />
      <ProductFrame
        name="App tour"
        summary={SUMMARY}
        role="operable"
        touch="interactive"
        reserve={FRAME_BOX}
        className={cn(FULL_BLEED, 'lg:border-brand-forest lg:bg-brand-forest')}
      >
        {() => (
          <>
            <Rail {...picker(true)} />
            <Pane pages={TOUR_PAGES} index={tour.index} id={panelId} className="absolute inset-0 lg:inset-y-2 lg:left-[200px] lg:right-2 lg:rounded-md" />
          </>
        )}
      </ProductFrame>
      <Caption pages={TOUR_PAGES} index={tour.index} control={reduced ? null : tour} />
    </div>
  );
}
