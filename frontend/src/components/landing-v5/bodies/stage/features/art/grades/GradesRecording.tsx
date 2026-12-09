'use client';

/**
 * MA 242's gradebook in the app's own course screen (components/screens/
 * Gradebook/Course), played like a screen recording of a student using it
 * (./reel): the header, the masthead's grade beside the course's Gradescope
 * controls, the composition bar of the syllabus's categories and weights,
 * "Predict your grade" and Graded work. The student syncs Gradescope; Exam 1
 * comes in, the grade goes from a B+ to an A−, and the new row is in Graded
 * work; then the predictor's final exam slider goes to 95 and the grade
 * turns to a predicted A. It fades and starts again.
 *
 * The pieces are the screen's own (TopBar, Masthead, CourseGradescope,
 * GradeCompositionBar, GradePredictorPanel, AssignmentList) on the sample
 * course (lib/landing/features/grades), wired as the screen wires them
 * (./useGradesScene, ./model). Nothing is fetched or saved: the Gradescope
 * sync is the recording's (CourseGradescope `recording`), and the editing
 * dialogs the screen opens are left out, since nothing here opens them.
 *
 * Nothing in it can be reached or clicked (inert): it is a picture, named as
 * one (RecordingWindow). It plays only while its card is at the front and on
 * screen, and not at all under reduced motion.
 */
import { useMemo, useRef } from 'react';
import { BackLink } from '@/components/BackLink';
import { AssignmentList } from '@/components/Gradebook/AssignmentList';
import { CourseGradescope } from '@/components/Gradebook/CourseGradescope';
import { droppedAssignmentIds } from '@/components/Gradebook/GradeProjector';
import { GradePredictorPanel } from '@/components/Gradebook/GradePredictorPanel';
import { GradeCompositionBar, Masthead } from '@/components/screens/Gradebook/Course';
import { TopBar } from '@/components/TopBar';
import { Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import { RecordingWindow } from '../recording/RecordingWindow';
import { useCardRecording } from '../recording/useCardRecording';
import { predict } from './model';
import { Pointer } from './Pointer';
import { GRADES_REEL } from './reel';
import { useGradesScene } from './useGradesScene';

export const GRADES_LABEL =
  'A recording of MA 242’s gradebook in Sapling: a Gradescope sync brings in Exam 1, the grade goes from a B+ to an A−, and the grade predictor shows a 95 on the final makes it an A.';

const still = () => {};

/** The page's scale in the window: the screen at about a laptop's width.
 *  Under xl the window is at its shortest (RECORDING_WINDOW, 300px), and
 *  the page is drawn smaller, so the composition bar and the predictor's
 *  rows still fit in it together while the final's slider moves. */
const SCALE = '[zoom:0.48] xl:[zoom:0.6]';

/** Graded work's rows open into the list as they come (the new score's,
 *  and every row as a take starts, out of sight below). */
const ROWS =
  '[&_.assignment-row]:min-h-0 [&_.assignment-row]:overflow-clip [&_.assignment-row]:[transition:height_460ms_var(--ease-out),padding_460ms_var(--ease-out),opacity_380ms_var(--ease-out)] [&_.assignment-row]:starting:h-0 [&_.assignment-row]:starting:py-0 [&_.assignment-row]:starting:opacity-0';

/** The composition bar's segments grow to their share, and its "now" pin
 *  slides, instead of jumping (the screen redraws them at once). */
const BAR =
  "[&_div[title^='Jump_to']>div]:[transition:width_760ms_var(--ease-out)] [&_div[title^='Jump_to']>div]:starting:w-0! [&_.-top-2]:[transition:left_760ms_var(--ease-out)]";

/** Gradescope's "synced" line rises in. */
const STATUS =
  '[&_[role=status]]:[transition:opacity_320ms_var(--ease-out),translate_320ms_var(--ease-out)] [&_[role=status]]:starting:opacity-0 [&_[role=status]]:starting:translate-y-1';

/** The grading-policy links in the composition's head (inert here). */
const POLICY = (
  <>
    <Button variant="link" className="text-sm">
      Edit weights
    </Button>
    <Button variant="link" className="text-sm">
      Letter scale
    </Button>
    <Button variant="link" className="text-sm" title="Bell curve policy">
      Curve
    </Button>
  </>
);

export function GradesRecording({ playing }: { playing: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const scene = useGradesScene(wrap);
  const { windowRef, pageRef, take } = useCardRecording({ reel: GRADES_REEL, playing, onAct: scene.onAct, onRestart: scene.onRestart });

  const { course, hypotheticals } = scene;
  const prediction = useMemo(() => predict(course, hypotheticals), [course, hypotheticals]);
  const ungraded = useMemo(() => course.assignments.filter((a) => a.points_earned === null), [course]);
  const dropped = useMemo(() => droppedAssignmentIds(course.categories, course.assignments), [course]);

  return (
    <RecordingWindow label={GRADES_LABEL} scale={SCALE} windowRef={windowRef} pageRef={pageRef} className="px-0" pageClassName={cn(ROWS, BAR, STATUS)}>
      <div key={take} ref={wrap} className="relative bg-bg pb-16">
        <TopBar title={course.course_name} breadcrumb={`${course.course_code} · ${course.semester}`} actions={<BackLink label="Grades" onClick={still} />} />
        <main className="px-7 py-6">
          <Masthead data={course} predictedLetter={prediction?.letter ?? null} predictedPercent={prediction?.percent ?? null}>
            <CourseGradescope userId="sample-student" courseId={course.course_id} semester={course.semester} onSynced={scene.onSynced} recording={scene.gradescope} />
          </Masthead>
          <GradeCompositionBar
            categories={course.categories}
            assignments={prediction?.assignments ?? course.assignments}
            letterScale={course.letter_scale}
            currentPercent={prediction?.percent ?? null}
            policyActions={POLICY}
            onSegmentClick={scene.focus}
            isPredicted={prediction !== null}
          />
          <GradePredictorPanel
            ungradedAssignments={ungraded}
            categories={course.categories}
            hypotheticals={hypotheticals}
            onHypotheticalChange={scene.setHypothetical}
            onReset={scene.resetHypotheticals}
            isCurved={false}
            predictorCurveEnabled={false}
            onTogglePredictorCurve={still}
          />
          <AssignmentList
            assignments={scene.listed}
            categories={course.categories}
            droppedIds={dropped}
            highlightedCategory={scene.highlighted}
            onAdd={still}
            onEditFull={still}
            onEditGrade={still}
          />
        </main>
        <Pointer state={scene.pointer} />
      </div>
    </RecordingWindow>
  );
}
