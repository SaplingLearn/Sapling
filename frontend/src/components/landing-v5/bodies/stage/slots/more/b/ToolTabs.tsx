'use client';

/**
 * The tour's piece: the tabs (./TabRow), then ONE frame the page's whole
 * measure wide holding the selected tool's real screen (./tools, ./panes),
 * then the one sentence that goes with it. Every tool shares the frame's
 * reserved box, so switching never moves the page. A new tool's screen
 * fades in over 200 ms on the frame's paper (opacity only), and its sentence
 * with it; the old one leaves at once, so two screens never overlap.
 *
 * The frame is a picture (illustrative): each screen edits a student's own
 * work, so nothing in it can be pressed, and its text alternative changes
 * with the tab. The panel itself takes focus (it holds nothing focusable).
 * Autoplay (./useAutoplay) runs while the frame is half in view, until the
 * visitor takes over. Every tool's chunk is fetched once the frame is near,
 * the next one first, so autoplay never lands on an empty frame.
 *
 * On a phone the tabs are a segmented control the column's width, the frame
 * runs the screen's width, a sideways swipe across it moves to the next or
 * the previous tool (./useSwipe), and the Pause button stands beside the
 * sentence under it.
 */
import { useEffect, useReducer, useRef, useState } from 'react';
import { ProductFrame, SENTENCE, useStage } from '@/components/landing-v5/kit';
import { cn } from '@/lib/cn';
import { useIsMobile } from '@/lib/useIsMobile';
import { AutoplayButton } from './AutoplayButton';
import { TabRow, panelId, tabId } from './TabRow';
import { TOOLS } from './tools';
import { useAutoplay } from './useAutoplay';
import { SWIPE_AREA, useSwipe } from './useSwipe';

/** A new screen or sentence arriving: opacity only, on the page's ease. */
const ARRIVE = '[transition:opacity_var(--dur)_var(--ease-out)] starting:opacity-0 motion-reduce:transition-none';

/** About 600 px wide-screen, the window's height less the tabs on a laptop;
 *  a phone's own column. */
const RESERVE = 'h-[clamp(500px,_66svh,_600px)] max-sm:h-[600px]';

/** On a phone the frame runs the screen's width, as the stage's frames do. */
const FULL_BLEED = 'max-sm:-mx-[max(4.2vw,_22px)] max-sm:w-auto max-sm:rounded-none max-sm:border-0';

export function ToolTabs({ id }: { id: string }) {
  const [index, setIndex] = useState(0);
  const frameRef = useRef<HTMLDivElement>(null);
  const { stage } = useStage(frameRef);
  const autoplay = useAutoplay({ index, count: TOOLS.length, inView: stage === 'visible', onAdvance: setIndex });
  const phone = useIsMobile(640);
  const swipe = useSwipe((step) => {
    autoplay.stop();
    setIndex((i) => (i + step + TOOLS.length) % TOOLS.length);
  });
  // The tab moves at once; the frame and its sentence move when the new
  // tool's screen is in hand (./tools ready), so the frame never shows empty
  // paper and the screen never pops in after its fade.
  const [shown, setShown] = useState(index);
  const [, arrived] = useReducer((n: number) => n + 1, 0);
  const ready = TOOLS[index].ready() !== null;
  if (ready && shown !== index) setShown(index);
  useEffect(() => {
    if (ready) return;
    let live = true;
    TOOLS[index].load().then(
      () => live && arrived(),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [index, ready]);
  const tool = TOOLS[shown];
  const Pane = tool.ready();

  // Near the window, every tool's chunk is fetched, the next one first, so
  // autoplay or a click never lands on an empty frame.
  const near = stage !== 'far';
  useEffect(() => {
    if (!near) return;
    void TOOLS[(index + 1) % TOOLS.length].load();
    const id = window.setTimeout(() => TOOLS.forEach((t) => void t.load()), 1200);
    return () => window.clearTimeout(id);
  }, [index, near]);

  return (
    <div {...autoplay.sectionHandlers} className="flex w-full flex-col gap-[clamp(20px,_3vh,_32px)]">
      <TabRow id={id} tools={TOOLS} index={index} onPick={setIndex} autoplay={autoplay} phone={phone} />
      <div
        role="tabpanel"
        id={panelId(id)}
        aria-labelledby={tabId(id, TOOLS[index].key)}
        tabIndex={0}
        className="rounded-xl outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]"
      >
        <div ref={frameRef} {...autoplay.frameHandlers} {...swipe} data-tool={tool.key} className={SWIPE_AREA}>
          <ProductFrame
            name={tool.frame}
            summary={tool.summary}
            role="illustrative"
            touch="scroll-through"
            reserve={RESERVE}
            className={FULL_BLEED}
            testid="landing-tools-frame"
          >
            {(frameStage) =>
              Pane && (
                <div key={tool.key} className={cn('h-full', ARRIVE)}>
                  <Pane stage={frameStage} />
                </div>
              )
            }
          </ProductFrame>
        </div>
        <div className="mt-5 flex items-start gap-4 max-sm:min-h-13 sm:justify-center">
          <p key={tool.key} className={cn(SENTENCE, ARRIVE, 'max-w-[64ch] text-balance max-sm:flex-1 sm:text-center')}>
            {tool.line}
          </p>
          {phone && <AutoplayButton autoplay={autoplay} controls={panelId(id)} className="-mt-0.5" />}
        </div>
      </div>
    </div>
  );
}
