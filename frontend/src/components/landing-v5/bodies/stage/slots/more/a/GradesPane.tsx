'use client';

/**
 * The grades pane (its own chunk): MA 242's page in the gradebook as the
 * app draws it, its composition bar (screens/Gradebook/Course
 * GradeCompositionBar) over its grade predictor (Gradebook/
 * GradePredictorPanel), on the sample course (lib/landing/slots/more-a/
 * grades), joined the way the course screen joins them: an assignment the
 * predictor gives a score counts at that score, and the bar shows the grade
 * that makes, marked Predicted. The predictor opens open, so its sliders are
 * the first thing to try; nothing is saved (the panel says so itself).
 *
 * The bar is a read-out here: its Edit weights link and category labels go
 * to parts of the course screen this pane does not have, so it is inert,
 * and only the predictor can be used.
 */
import { useCallback, useMemo, useState } from 'react';
import { GradePredictorPanel } from '@/components/Gradebook/GradePredictorPanel';
import { projectGrade } from '@/components/Gradebook/GradeProjector';
import type { HypotheticalScore } from '@/components/Gradebook/predictorRow';
import { GradeCompositionBar } from '@/components/screens/Gradebook/Course';
import { GRADE_ASSIGNMENTS, GRADE_CATEGORIES, UNGRADED } from '@/lib/landing/slots/more-a/grades';
import type { GradedAssignment } from '@/lib/types';
import { cn } from '@/lib/cn';

const still = () => {};

/** Phone: a predictor row is name, slider and score on one line, and at a
 *  phone's width the name gets a word's room. Until the app's own row wraps,
 *  the pane does it here: the name and its date on their own line, the
 *  slider and the score under them. */
const PHONE_ROWS =
  '[&_div:has(>div>input[type="range"])]:grid-cols-[minmax(0,_1fr)_auto] [&_div:has(>div>input[type="range"])>div:first-child]:col-span-full';
/** Phone: the composition's head ("82.9% B- · Need 84%+ avg on the rest
 *  for B") wraps under the grade instead of ending in "Need …". */
const PHONE_HEAD =
  '[&_div:has(>.chip)]:flex-wrap [&_div:has(>.chip)]:gap-y-2 [&_div:has(>span.text-ellipsis)]:flex-wrap [&_span.text-ellipsis]:basis-full [&_span.text-ellipsis]:ml-0 [&_span.text-ellipsis]:whitespace-normal';

/** The course's work with the predictor's scores in place of the missing
 *  ones (the course screen's augmentedAssignments, without a curve). */
function withHypotheticals(hyp: ReadonlyMap<string, HypotheticalScore>): GradedAssignment[] {
  return GRADE_ASSIGNMENTS.map((a) => {
    const h = hyp.get(a.id);
    if (a.points_earned !== null || !h) return a;
    return { ...a, points_earned: h.earned, points_possible: h.possible > 0 ? h.possible : a.points_possible };
  });
}

export function GradesPane({ phone = false }: { phone?: boolean }) {
  const [open, setOpen] = useState(true);
  const [hyp, setHyp] = useState<Map<string, HypotheticalScore>>(() => new Map());
  const assignments = useMemo(() => (open ? withHypotheticals(hyp) : GRADE_ASSIGNMENTS), [open, hyp]);
  const predicted = open ? (projectGrade(GRADE_CATEGORIES, assignments)?.current ?? null) : null;
  const onChange = useCallback((id: string, score: HypotheticalScore) => setHyp((prev) => new Map(prev).set(id, score)), []);
  const onToggle = useCallback(() => {
    // As the course screen: closing the predictor drops its scores.
    setOpen((was) => {
      if (was) setHyp(new Map());
      return !was;
    });
  }, []);

  return (
    <div className={cn('h-full overflow-y-auto overscroll-contain', phone ? cn('px-4 pb-2 pt-5', PHONE_ROWS, PHONE_HEAD) : 'px-9 pb-4 pt-8')}>
      <div inert>
        <GradeCompositionBar
          categories={GRADE_CATEGORIES}
          assignments={assignments}
          letterScale={null}
          currentPercent={predicted}
          onEditWeights={still}
          onSegmentClick={still}
          isPredicted={open}
        />
      </div>
      <GradePredictorPanel
        open={open}
        onToggle={onToggle}
        ungradedAssignments={UNGRADED}
        categories={GRADE_CATEGORIES}
        hypotheticals={hyp}
        onHypotheticalChange={onChange}
        onReset={() => setHyp(new Map())}
        predictedPercent={predicted}
        predictedLetter={null}
        isCurved={false}
        predictorCurveEnabled={false}
        onTogglePredictorCurve={still}
      />
    </div>
  );
}
