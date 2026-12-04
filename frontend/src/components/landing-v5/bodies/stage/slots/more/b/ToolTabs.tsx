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
 */
import { useEffect, useRef, useState } from 'react';
import { ProductFrame, SENTENCE, useStage } from '@/components/landing-v5/kit';
import { cn } from '@/lib/cn';
import { TabRow, panelId, tabId } from './TabRow';
import { TOOLS } from './tools';
import { useAutoplay } from './useAutoplay';

/** A new screen or sentence arriving: opacity only, on the page's ease. */
const ARRIVE = '[transition:opacity_200ms_var(--ease-out)] starting:opacity-0 motion-reduce:transition-none';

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
  const tool = TOOLS[index];
  const Pane = tool.Pane;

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
      <TabRow id={id} tools={TOOLS} index={index} onPick={setIndex} autoplay={autoplay} />
      <div
        role="tabpanel"
        id={panelId(id)}
        aria-labelledby={tabId(id, tool.key)}
        tabIndex={0}
        className="rounded-xl outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]"
      >
        <div ref={frameRef} {...autoplay.frameHandlers} data-tool={tool.key}>
          <ProductFrame
            name={tool.frame}
            summary={tool.summary}
            role="illustrative"
            touch="scroll-through"
            reserve={RESERVE}
            className={FULL_BLEED}
            testid="landing-tools-frame"
          >
            {(frameStage) => (
              <div key={tool.key} className={cn('h-full', ARRIVE)}>
                <Pane stage={frameStage} />
              </div>
            )}
          </ProductFrame>
        </div>
        <p key={tool.key} className={cn(SENTENCE, ARRIVE, 'mx-auto mt-5 min-h-[3.1em] max-w-[46ch] text-center text-balance sm:min-h-0')}>
          {tool.line}
        </p>
      </div>
    </div>
  );
}
