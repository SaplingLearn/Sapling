'use client';

/**
 * The tour's grades page: MA 242's page in the gradebook as the app draws
 * it (screens/Gradebook/Course: its masthead and the composition bar that
 * splits the grade by the syllabus's weights; Gradebook/GradePredictorPanel)
 * on the page's sample course (lib/landing/slots/more-b/grades), three days
 * before Exam 2. Wide, the predictor is open with one score tried, 44 of 50
 * on Exam 2, and the bar shows the grade that makes, dashed, as the page
 * does while the predictor is open. Every number is the app's own
 * arithmetic on the sample scores. The window's foot crops the page.
 *
 * On a phone the predictor's rows squeeze an assignment's name to nothing,
 * so there the page is as it opens: the grade, the bar, the predictor
 * closed, then the page's own list of the work.
 *
 * A picture: nothing in it can be pressed, and the controls that change a
 * student's own gradebook are not drawn (Edit Weights, the predictor's
 * Reset All, + Add Assignment).
 */
import { useEffect } from 'react';
import { AssignmentList } from '@/components/Gradebook/AssignmentList';
import { GradePredictorPanel } from '@/components/Gradebook/GradePredictorPanel';
import { GradeCompositionBar, Masthead } from '@/components/screens/Gradebook/Course';
import { TOUR_GRADES, TOUR_HYPOTHETICALS, TOUR_PREDICTED_ASSIGNMENTS, TOUR_PREDICTION, TOUR_UNGRADED } from '@/lib/landing/slots/more-b/grades';
import { cn } from '@/lib/cn';
import { useIsMobile } from '@/lib/useIsMobile';

const still = (): void => {};

/** The predictor's rows after the first (Exam 2) are not drawn: the app
 *  starts each untried slider at half marks without counting it, which in a
 *  still picture would read as a score tried. Found by the list's own class
 *  (its only `gap-0.5`), the component untouched. */
const EXAM_2_ONLY = '[&_[class~="gap-0.5"]>*:nth-child(n+2)]:hidden';

/** Phone: the composition's status line ("Need 90%+ avg on the rest for
 *  B+") wraps instead of being cut, so the line the caption names reads
 *  whole. */
const STATUS_WRAPS = 'max-sm:[&_[class~="ml-1"][class~="text-ellipsis"]]:whitespace-normal';

/** Edit Weights (the composition's section head), Reset All, + Add
 *  Assignment. */
const NO_DEAD_ENDS =
  '[&_section_[class~="justify-between"][class~="flex-wrap"]>button]:hidden [&_button.btn.bg-accent-fg]:hidden [&_[data-testid="gradebook-add-assignment"]]:hidden';

/** `onReady`: told once the page has mounted (the pane fades it in then). */
export function GradesPage({ onReady }: { onReady: () => void }) {
  useEffect(() => onReady(), [onReady]);
  const predicting = !useIsMobile(640);
  const data = TOUR_GRADES;
  return (
    <div inert aria-hidden className="h-full overflow-hidden bg-bg px-10 pt-8 max-sm:px-5 max-sm:pt-6">
      <div className={cn('mx-auto max-w-310', EXAM_2_ONLY, STATUS_WRAPS, NO_DEAD_ENDS)}>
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
          <AssignmentList assignments={data.assignments} categories={data.categories} onAdd={still} onEditFull={still} onEditGrade={still} />
        )}
      </div>
    </div>
  );
}
