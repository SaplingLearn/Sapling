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
 * letter-scale actions) and ends on a rule, not through a line: the bar's
 * legend, the predictor's rows after Exam 2 and its footnote are left out
 * (TRIM), so the predictor's box closes under Exam 2. Where the frame is
 * still too short to reach that row (a short window), the page glides up
 * once by the masthead's height, so the frame's top edge falls on its rule
 * (./useGlideTo). The frame is a picture (illustrative): nothing inside can
 * be pressed.
 *
 * On a phone the predictor's row keeps its slider column at 160 px and
 * squeezes the assignment's name to nothing, so there the page is shown as
 * it opens, the predictor closed: the grade as it stands, and the
 * composition's own line on what the rest of the term needs for a B+,
 * let wrap so it is read whole (the category names under the bar, cut to
 * their first letters at a phone's width, are left out), then the page's
 * own list of the work, Exam 2 still to be graded, running on past the
 * frame's foot as the page runs on past a phone's screen.
 */
import { useRef } from 'react';
import { AssignmentList } from '@/components/Gradebook/AssignmentList';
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

/** The block a glide moves past: the masthead (the course, its grade, its rule). */
const masthead = (page: HTMLElement) => page.querySelector('[data-grade-page]')?.firstElementChild ?? null;

/** What the crop leaves out, by the pieces' own classes (the components are
 *  the app's, untouched): the composition's legend (its only `mt-5.5`), the
 *  predictor's header row with Reset All (`mb-4` + `pb-3`), its rows after
 *  the first (its only `gap-0.5` list) and its footnote; and the air under
 *  the masthead and the composition is drawn tighter (`mb-8` + `pb-5`, the
 *  section's `mb-11`), so the page down to Exam 2 fits a laptop's frame
 *  without a glide. On a phone, the status line wraps (`ml-1` +
 *  `text-ellipsis`: only it) and the row of category names under the bar
 *  (`mt-3.5` on a flex row) goes. */
const TRIM = cn(
  'sm:[&_[class~="mt-5.5"]]:hidden [&_[class~="mb-4"][class~="pb-3"]]:hidden [&_[class~="gap-0.5"]>*:nth-child(n+2)]:hidden [&_p[class~="mt-3.5"]]:hidden',
  'sm:[&_[class~="mb-8"][class~="pb-5"]]:mb-5 [&_section[class~="mb-11"]]:mb-6',
  'max-sm:[&_[class~="ml-1"][class~="text-ellipsis"]]:whitespace-normal max-sm:[&_div[class~="mt-3.5"]]:hidden',
);

export function Pane({ stage }: PaneProps) {
  const frame = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const { shift, glide } = useGlideTo(frame, page, examRow, masthead, stage);
  const data = TOUR_GRADES;
  const predicting = !useIsMobile(640);
  return (
    <div ref={frame} className="h-full overflow-hidden bg-bg">
      <div
        ref={page}
        className={cn('relative p-(--pad-xl) max-sm:px-5', glide && '[transition:transform_var(--dur-slower)_var(--ease-in-out)_var(--dur-slow)] motion-reduce:transition-none')}
        style={{ transform: `translateY(${-shift}px)` }}
      >
        <div data-grade-page className={cn('relative z-1 mx-auto my-0 max-w-310', TRIM)}>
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
          {!predicting && (
            <AssignmentList
              assignments={data.assignments}
              categories={data.categories}
              onAdd={still}
              onEditFull={still}
              onEditGrade={still}
            />
          )}
        </div>
      </div>
    </div>
  );
}
