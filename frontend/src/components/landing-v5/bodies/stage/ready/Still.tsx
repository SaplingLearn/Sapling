'use client';

/**
 * The section still (reduced motion, a window too short to pin, and the
 * server's first render): the storyboard's end state in normal flow, nothing
 * moving. The statement, the exam's chip and the sentence; in the frame, the
 * guide's space panel with its head and legend, in the frame's middle.
 * No map and no label slot: the change they mark is not played here.
 *
 * Wide (the laptop's "after", from 1024 px; under it exactly the split's):
 * the words a header across the measure (the statement and the chip on the
 * left, the sentence on the right) and the frame under it as wide, on its
 * paper with no border, the panel across it.
 */
import { WRAP } from '@/components/landing-v5/kit';
import { cn } from '@/lib/cn';
import { GuideLayer } from './GuideLayer';
import { ExamChip, Sentence, Statement, TITLE_ID } from './Words';

/** The Stage's columns from 1024 px; one column under it. */
const GRID =
  'grid-cols-1 gap-y-8 lg:grid-cols-[minmax(0,_4.5fr)_minmax(0,_7.5fr)] lg:gap-x-14 xl:grid-cols-[minmax(0,_4fr)_minmax(0,_8fr)] xl:gap-x-12';

/** The frame: the Stage frame's surface, the panel in its middle. */
const FRAME = 'flex flex-col justify-center rounded-xl border border-border bg-bg-panel px-4 py-5 sm:px-10 sm:py-9';

export function Still({ wide = false }: { wide?: boolean }) {
  if (wide) return <WideStill />;
  return (
    <section
      aria-labelledby={TITLE_ID}
      id="exam-ready" data-testid="landing-exam-ready"
      className="py-[clamp(36px,_6vh,_72px)] sm:py-[clamp(48px,_8.5vh,_100px)]"
    >
      <div className={cn(WRAP, 'grid', GRID)}>
        <div className="flex flex-col lg:pb-2 lg:pt-6">
          <Statement className="max-w-[13ch]" />
          <ExamChip className="mt-4" />
          <Sentence className="mt-4 lg:mt-auto" />
        </div>
        <div className={FRAME} data-testid="exam-ready-frame">
          <GuideLayer />
        </div>
      </div>
    </section>
  );
}

/** Under 1024 px the same boxes as the split's (one column); from 1024 px a
 *  header over the frame. */
function WideStill() {
  return (
    <section
      aria-labelledby={TITLE_ID}
      id="exam-ready" data-testid="landing-exam-ready"
      className="py-[clamp(36px,_6vh,_72px)] sm:py-[clamp(48px,_8.5vh,_100px)]"
    >
      <div className={cn(WRAP, 'grid grid-cols-1 gap-y-8 lg:gap-y-[clamp(24px,_4vh,_40px)]')}>
        <div className="flex flex-col lg:grid lg:grid-cols-[minmax(0,_1fr)_auto] lg:items-end lg:gap-x-12">
          <div className="flex flex-col lg:min-w-0 lg:flex-row lg:items-center lg:gap-x-5">
            <Statement className="max-w-[13ch] lg:max-w-none lg:whitespace-nowrap" />
            <ExamChip className="mt-4 lg:mt-0" />
          </div>
          <Sentence className="mt-4 lg:mt-0 lg:pb-0.5" />
        </div>
        <div className={cn(FRAME, 'lg:border-transparent lg:px-[clamp(32px,_3.4vw,_48px)] lg:py-12')} data-testid="exam-ready-frame">
          <GuideLayer wide />
        </div>
      </div>
    </section>
  );
}
