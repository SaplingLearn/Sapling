'use client';

/**
 * The tour's grades (its own chunk): the app's own course grade page
 * (screens/Gradebook/Course: its masthead, the composition bar that splits
 * the grade by the syllabus's weights, and the predictor, open), on MA 242
 * three days before Exam 2 (lib/landing/slots/more-b/grades). The predictor
 * holds one hypothetical, 44 of 50 on Exam 2, so the bar shows the predicted
 * grade, dashed, as the page does while the predictor is open. Every number is
 * the app's own arithmetic on the sample scores.
 *
 * The crop starts under the page's bar (its breadcrumb and its curve and
 * letter-scale actions). Where the frame is too short to reach the Exam 2
 * row (a laptop's short window), the page glides up to it once
 * (./useGlideTo). The frame is a picture (illustrative): nothing inside can
 * be pressed.
 *
 * On a phone the predictor's row keeps its slider column at 160 px and
 * squeezes the assignment's name to nothing, so there the page is shown as
 * it opens, the predictor closed: the grade as it stands, and the
 * composition's own line on what the rest of the term needs for a B+.
 */
import { useRef } from 'react';
import { GradePredictorPanel } from '@/components/Gradebook/GradePredictorPanel';
import { GradeCompositionBar, Masthead } from '@/components/screens/Gradebook/Course';
import { TOUR_GRADES, TOUR_HYPOTHETICALS, TOUR_PREDICTED_ASSIGNMENTS, TOUR_PREDICTION, TOUR_UNGRADED } from '@/lib/landing/slots/more-b/grades';
import { cn } from '@/lib/cn';
import { useIsMobile } from '@/lib/useIsMobile';
import type { PaneProps } from '../tools';
import { useGlideTo } from './useGlideTo';

const still = (): void => {};

/** The predictor's first row (Exam 2): the row its first slider sits in. */
const examRow = (page: HTMLElement) => page.querySelector('input[type="range"]')?.closest('.grid') ?? null;

export function Pane({ stage }: PaneProps) {
  const frame = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const { shift, glide } = useGlideTo(frame, page, examRow, stage);
  const data = TOUR_GRADES;
  const predicting = !useIsMobile(640);
  return (
    <div ref={frame} className="h-full overflow-hidden bg-bg">
      <div
        ref={page}
        className={cn('relative p-(--pad-xl) max-sm:px-5', glide && '[transition:transform_900ms_var(--ease-in-out)_500ms] motion-reduce:transition-none')}
        style={{ transform: `translateY(${-shift}px)` }}
      >
        <div className="relative z-1 mx-auto my-0 max-w-310">
          <Masthead data={data} />
          <GradeCompositionBar
            categories={data.categories}
            assignments={predicting ? TOUR_PREDICTED_ASSIGNMENTS : data.assignments}
            letterScale={data.letter_scale}
            currentPercent={predicting ? TOUR_PREDICTION.percent : data.percent}
            onEditWeights={still}
            onSegmentClick={still}
            isPredicted={predicting}
          />
          <GradePredictorPanel
            open={predicting}
            onToggle={still}
            ungradedAssignments={TOUR_UNGRADED}
            categories={data.categories}
            hypotheticals={TOUR_HYPOTHETICALS}
            onHypotheticalChange={still}
            onReset={still}
            predictedPercent={TOUR_PREDICTION.percent}
            predictedLetter={TOUR_PREDICTION.letter}
            isCurved={false}
            predictorCurveEnabled={false}
            onTogglePredictorCurve={still}
          />
        </div>
      </div>
    </div>
  );
}
