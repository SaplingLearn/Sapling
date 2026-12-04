'use client';

/**
 * The grades pane (its own chunk): MA 242's page in the gradebook as the
 * app draws it, its composition bar (screens/Gradebook/Course
 * GradeCompositionBar) over its grade predictor (Gradebook/
 * GradePredictorPanel), on the sample course (lib/landing/slots/more-a/
 * grades), joined the way the course screen joins them: an assignment the
 * predictor gives a score counts at that score, and the bar shows the grade
 * that makes, marked Predicted.
 *
 * The predictor is open and starts on a score for each exam still to come
 * (STARTING_SCORES), so its sliders and the bar agree from the first frame
 * and moving a score up raises the grade. Reset All returns to them.
 * Nothing is saved.
 *
 * What would lead nowhere here is not drawn (scoped classes, the app's
 * components untouched): the bar's Edit Weights link, the predictor's
 * open / close row (it stays open), its "Hypothetical Scores" label and its
 * "Nothing is saved until you enter grades above" note (there is nothing
 * above to enter grades in). The bar itself is a read-out: its category
 * labels jump to parts of the course screen this pane does not have, so it
 * is inert, and only the predictor can be used.
 */
import { useCallback, useMemo, useState } from 'react';
import { GradePredictorPanel } from '@/components/Gradebook/GradePredictorPanel';
import { projectGrade } from '@/components/Gradebook/GradeProjector';
import type { HypotheticalScore } from '@/components/Gradebook/predictorRow';
import { GradeCompositionBar } from '@/components/screens/Gradebook/Course';
import { GRADE_ASSIGNMENTS, GRADE_CATEGORIES, STARTING_SCORES, UNGRADED } from '@/lib/landing/slots/more-a/grades';
import type { GradedAssignment } from '@/lib/types';
import { cn } from '@/lib/cn';

const still = () => {};

/** Chrome that leads nowhere in the pane (see above). The predictor is the
 *  pane's last child; its first child is the open / close row. */
const NO_DEAD_ENDS = cn(
  '[&_section>div:first-child>button]:hidden',
  '[&>div:last-child>button:first-child]:hidden',
  '[&>div:last-child_span.mono.text-sm]:invisible',
  '[&>div:last-child_p]:hidden',
);

/** Phone: a predictor row is name, slider and score on one line, and at a
 *  phone's width the name gets a word's room, so the name and its date take
 *  their own line; the composition's head wraps under the grade instead of
 *  ending in "Need …"; and the bar's category names, cut to "Proble…" at
 *  this width, are left out (the legend and the bar still read). */
const PHONE = cn(
  '[&_div:has(>div>input[type="range"])]:grid-cols-[minmax(0,_1fr)_auto] [&_div:has(>div>input[type="range"])>div:first-child]:col-span-full',
  '[&_div:has(>.chip)]:flex-wrap [&_div:has(>.chip)]:gap-y-2 [&_div:has(>span.text-ellipsis)]:flex-wrap',
  '[&_span.text-ellipsis]:ml-0 [&_span.text-ellipsis]:basis-full [&_span.text-ellipsis]:whitespace-normal',
  '[&_section_div:has(>button[title])]:hidden',
);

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
  const [hyp, setHyp] = useState<Map<string, HypotheticalScore>>(() => new Map(STARTING_SCORES));
  const assignments = useMemo(() => withHypotheticals(hyp), [hyp]);
  const predicted = projectGrade(GRADE_CATEGORIES, assignments)?.current ?? null;
  const onChange = useCallback((id: string, score: HypotheticalScore) => setHyp((prev) => new Map(prev).set(id, score)), []);

  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      <div className={cn(NO_DEAD_ENDS, phone ? cn('px-4 pb-2 pt-5', PHONE) : 'flex min-h-full flex-col justify-center px-10 py-8')}>
        <div inert>
          <GradeCompositionBar
            categories={GRADE_CATEGORIES}
            assignments={assignments}
            letterScale={null}
            currentPercent={predicted}
            onEditWeights={still}
            onSegmentClick={still}
            isPredicted
          />
        </div>
        <GradePredictorPanel
          open
          onToggle={still}
          ungradedAssignments={UNGRADED}
          categories={GRADE_CATEGORIES}
          hypotheticals={hyp}
          onHypotheticalChange={onChange}
          onReset={() => setHyp(new Map(STARTING_SCORES))}
          predictedPercent={predicted}
          predictedLetter={null}
          isCurved={false}
          predictorCurveEnabled={false}
          onTogglePredictorCurve={still}
        />
      </div>
    </div>
  );
}
