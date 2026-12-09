'use client';

/**
 * The section still (reduced motion, a window too short to pin, and the
 * server's first render): the storyboard's end state in normal flow, nothing
 * moving. The statement; in the frame, the Exam 2 guide's page (GuideSheet)
 * as it ends, its sections named. No map and no label slot: the change they
 * mark is not played here.
 *
 * Wide (the laptop's "after", from 1024 px; under it exactly the split's):
 * the statement a header across the measure and the frame under it as wide,
 * on its paper with no border, the page a column down its middle.
 */
import type { CSSProperties } from 'react';
import { WRAP } from '@/components/landing-v5/kit';
import { cn } from '@/lib/cn';
import { useStageGuide } from './GuideLayer';
import { GuideSheet } from './GuideSheet';
import { Statement, TITLE_ID } from './Words';

/** The Stage's columns from 1024 px; one column under it. */
const GRID =
  'grid-cols-1 gap-y-8 lg:grid-cols-[minmax(0,_4.5fr)_minmax(0,_7.5fr)] lg:gap-x-14 xl:grid-cols-[minmax(0,_4fr)_minmax(0,_8fr)] xl:gap-x-12';

/** The frame: the Stage frame's surface, the page in it. */
const FRAME = 'rounded-xl border border-border bg-bg-panel px-3 py-4 sm:px-8 sm:py-7';

/** The page as it ends: its sections turned to paper, their lines in. */
const ENDED = { '--md-page': 1 } as CSSProperties;
const PAGE = 'mx-auto h-[clamp(340px,_58svh,_520px)] max-w-[840px]';

export function Still({ wide = false }: { wide?: boolean }) {
  const guide = useStageGuide();
  return (
    <section
      aria-labelledby={TITLE_ID}
      id="exam-ready" data-testid="landing-exam-ready"
      className="py-[clamp(36px,_6vh,_72px)] sm:py-[clamp(48px,_8.5vh,_100px)]"
    >
      {wide ? (
        <div className={cn(WRAP, 'grid grid-cols-1 gap-y-8 lg:gap-y-[clamp(24px,_4vh,_40px)]')}>
          <Statement />
          <div className={cn(FRAME, 'lg:border-transparent lg:py-10')} data-testid="exam-ready-frame">
            <GuideSheet guide={guide} names className={PAGE} style={ENDED} />
          </div>
        </div>
      ) : (
        <div className={cn(WRAP, 'grid', GRID)}>
          <div className="flex flex-col lg:pb-2 lg:pt-6">
            <Statement />
          </div>
          <div className={FRAME} data-testid="exam-ready-frame">
            <GuideSheet guide={guide} names className={PAGE} style={ENDED} />
          </div>
        </div>
      )}
    </section>
  );
}
