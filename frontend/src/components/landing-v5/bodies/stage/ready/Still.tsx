'use client';

/**
 * The section still (reduced motion, a window too short to pin, and the
 * server's first render): the storyboard's end state in normal flow, nothing
 * moving but the recording of the Exam 2 guide (GuideRecording, which
 * plays only where motion is allowed: a window too short to pin). The
 * statement; in the frame, the guide. No map and no label slot: the change
 * they mark is not played here.
 *
 * Wide (the laptop's "after", from 1024 px; under it exactly the split's):
 * the statement a header across the measure and the frame under it as wide,
 * on its paper with no border, the page a column down its middle, and
 * Sapling's squirrel reading on its top edge (Reader).
 */
import dynamic from 'next/dynamic';
import { WRAP } from '@/components/landing-v5/kit';
import { cn } from '@/lib/cn';
import { useStageGuide } from './GuideLayer';
import { Reader } from './Reader';
import { Statement, TITLE_ID } from './Words';

/** The Stage's columns from 1024 px; one column under it. */
const GRID =
  'grid-cols-1 gap-y-8 lg:grid-cols-[minmax(0,_4.5fr)_minmax(0,_7.5fr)] lg:gap-x-14 xl:grid-cols-[minmax(0,_4fr)_minmax(0,_8fr)] xl:gap-x-12';

const GuideRecording = dynamic(() => import('./GuideRecording').then((m) => m.GuideRecording), {
  ssr: false,
  loading: () => <div className={PAGE} />,
});

/** The frame: the Stage frame's surface, the page in it. */
const FRAME = 'overflow-clip rounded-xl border border-border bg-bg-panel';

/** The recording's window and its scale. */
const PAGE = 'mx-auto h-[clamp(360px,_60svh,_560px)] max-w-[900px]';
const SCALE = '[zoom:0.62] sm:[zoom:0.8]';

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
          <div className="relative">
            <Reader />
            <div className={cn(FRAME, 'lg:border-transparent')} data-testid="exam-ready-frame">
              <GuideRecording guide={guide} always className={PAGE} scale={SCALE} />
            </div>
          </div>
        </div>
      ) : (
        <div className={cn(WRAP, 'grid', GRID)}>
          <div className="flex flex-col lg:pb-2 lg:pt-6">
            <Statement />
          </div>
          <div className={FRAME} data-testid="exam-ready-frame">
            <GuideRecording guide={guide} always className={PAGE} scale={SCALE} />
          </div>
        </div>
      )}
    </section>
  );
}
