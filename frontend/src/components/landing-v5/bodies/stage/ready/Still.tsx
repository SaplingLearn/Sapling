'use client';

/**
 * The section still (reduced motion, a window too short to pin, and the
 * server's first render): the storyboard's end state in normal flow, nothing
 * moving. The statement and the sentence; in the frame, the
 * guide's space panel with its head and legend, in the frame's middle,
 * its title over it and its takeaways under it (GuidePage).
 * No map and no label slot: the change they mark is not played here.
 *
 * Wide (the laptop's "after", from 1024 px; under it exactly the split's):
 * the words a header across the measure (the statement on the left, the
 * sentence on the right) and the frame under it as wide, on its
 * paper with no border, the panel across it.
 */
import { WRAP } from '@/components/landing-v5/kit';
import { cn } from '@/lib/cn';
import { GuideLayer, useStageGuide } from './GuideLayer';
import { GuideFoot, GuideTop } from './GuidePage';
import { Statement, TITLE_ID } from './Words';

/** The Stage's columns from 1024 px; one column under it. */
const GRID =
  'grid-cols-1 gap-y-8 lg:grid-cols-[minmax(0,_4.5fr)_minmax(0,_7.5fr)] lg:gap-x-14 xl:grid-cols-[minmax(0,_4fr)_minmax(0,_8fr)] xl:gap-x-12';

/** The frame: the Stage frame's surface, the panel in its middle. */
const FRAME = 'flex flex-col justify-center gap-7 rounded-xl border border-border bg-bg-panel px-4 py-5 sm:px-10 sm:py-9';

export function Still({ wide = false }: { wide?: boolean }) {
  const guide = useStageGuide();
  if (wide) return <WideStill />;
  return (
    <section
      aria-labelledby={TITLE_ID}
      id="exam-ready" data-testid="landing-exam-ready"
      className="py-[clamp(36px,_6vh,_72px)] sm:py-[clamp(48px,_8.5vh,_100px)]"
    >
      <div className={cn(WRAP, 'grid', GRID)}>
        <div className="flex flex-col lg:pb-2 lg:pt-6">
          <Statement />
        </div>
        <div className={FRAME} data-testid="exam-ready-frame">
          <GuideTop guide={guide} />
          <GuideLayer />
          <GuideFoot guide={guide} />
        </div>
      </div>
    </section>
  );
}

/** Under 1024 px the same boxes as the split's (one column); from 1024 px a
 *  header over the frame. */
function WideStill() {
  const guide = useStageGuide();
  return (
    <section
      aria-labelledby={TITLE_ID}
      id="exam-ready" data-testid="landing-exam-ready"
      className="py-[clamp(36px,_6vh,_72px)] sm:py-[clamp(48px,_8.5vh,_100px)]"
    >
      <div className={cn(WRAP, 'grid grid-cols-1 gap-y-8 lg:gap-y-[clamp(24px,_4vh,_40px)]')}>
        <Statement />
        <div className={cn(FRAME, 'lg:border-transparent lg:px-[clamp(32px,_3.4vw,_48px)] lg:py-12')} data-testid="exam-ready-frame">
          <GuideTop guide={guide} />
          <GuideLayer wide />
          <GuideFoot guide={guide} row="lg" />
        </div>
      </div>
    </section>
  );
}
