"use client";
/**
 * The Study hub: one page per course (design: "Sapling Study v2").
 *
 * This file is the orchestrator: it loads, gates on loading, and lays the
 * panels out. Every number is derived from real data in ./studyModel.ts and
 * ./hubModel.ts (see ./useHubView.ts); each panel is a file of its own.
 * Data sources (./useStudyData.ts):
 *   courses ............ getCourses (passed in, semester-scoped)
 *   concepts/edges ..... getGraph(userId, semester)
 *   exams/deadlines .... getAllAssignments (+ save/update/deleteAssignment)
 *   quiz history ....... listAttempts (GET /api/quiz/attempts)
 *   flashcards ......... getFlashcards
 *   study guides ....... listGuides
 *   daily minutes/goal . getStudyDaily / setStudyDailyGoal (routes/study.py)
 *   learner-next ....... getStudyNext (W8.3)
 *   roadmap categories . getTopicChecklist, and refreshTopicChecklist when the
 *                        course has no current outline (routes/topic_checklist.py)
 *   exam coverage ...... the same checklist (`assessment_concepts`)
 *
 * Its three tool buttons leave for pages of their own (@/lib/toolHrefs):
 * Study Guide -> /study/guide, Flashcards -> /flashcards, Quiz -> /quiz.
 */
import React from "react";
import { useFlagMap } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import type { EnrolledCourse } from "@/lib/api";
import type { StudyNext } from "@/lib/studyApi";
import type { AssessmentConcepts, ChecklistTopic } from "@/lib/topicChecklistApi";
import { StudyHubSkeleton } from "../Skeleton";
import { UpdatedDailyGoal } from "./quizUpdate/UpdatedDailyGoal";
import { QuizUpdateProvider } from "./quizUpdate/QuizUpdateContext";
import { DatesEditorModal } from "./DatesEditorModal";
import { ExamTabs } from "./ExamTabs";
import { FocusCard, FocusEmpty } from "./FocusCard";
import { HubHeader } from "./HubHeader";
import { assessmentsForCourse, cardsFor, upcomingOf, type FlashcardRow } from "./hubModel";
import { READINESS_ID } from "./hubUi";
import { QuizV2ResumeRail } from "../quizV2/QuizV2ResumeRail";
import { QuickReviews } from "./QuickReviews";
import { ReadinessBand } from "./ReadinessBand";
import { RecentActivity, RecentActivityModal } from "./RecentActivity";
import { Roadmap } from "./Roadmap";
import s from "./StudyHub.module.css";
import type { Assessment } from "./studyModel";
import { useDatesEditor, useSelectAddedExam } from "./useDatesEditor";
import { useFlip } from "./useFlip";
import { COURSE_PICKED, examPicked, useHubState, type HubState, type SetHub } from "./useHubState";
import { useHubView } from "./useHubView";
import { useConceptGraph, useCourseOutline, useStudyNext, useStudyRecords, type StudyGraph, type StudyRecords } from "./useStudyData";
import { useToolNav } from "./useToolNav";

export interface StudyHubProps {
  courses: EnrolledCourse[];
  /** False until the course list has actually been fetched. An empty list
   *  means "no courses" only once this is true — before it, `courses` is just
   *  the initial `[]` and the "Add a course" empty state would be a lie. */
  coursesReady?: boolean;
  semester: string;
  semesterReady: boolean;
  initialCourseId?: string | null;
  isMobile: boolean;
  /** Test seam: a fixed "now". */
  today?: Date;
  /** The learning loop's reviews as compact rows in the rail, under Quick
   *  Reviews (each opens in a modal), so the hub keeps its layout. */
  railReviews?: React.ReactNode;
}

export function StudyHub({ courses, coursesReady = true, semester, semesterReady, initialCourseId, isMobile, today: todayProp, railReviews }: StudyHubProps) {
  // hide_quiz (#620) hides Quiz everywhere it is offered:
  // shown only once the flags are in and it is not hidden.
  const { flags, ready: flagsReady } = useFlagMap();
  const quizShown = flagsReady && flags.hide_quiz !== "on";
  const tutorShown = flagsReady && flags.hide_tutor !== "on";
  const { userId } = useUser();
  const today = React.useMemo(() => todayProp ?? new Date(), [todayProp]);

  const { graph, cards } = useConceptGraph(userId, semester, semesterReady);
  const records = useStudyRecords(userId);

  const [courseId, setCourseId] = React.useState<string>(initialCourseId || "");
  const course = courses.find(c => c.course_id === courseId) || courses[0] || null;
  const { st, set, closeTileMenu } = useHubState();
  const pickCourse = (id: string) => {
    setCourseId(id);
    set(COURSE_PICKED);
  };
  const { outline, links, ready: outlineReady, reload: reloadOutline } = useCourseOutline(userId, course?.course_id || "", semester, semesterReady);
  const learnerNext = useStudyNext(userId, course?.course_id || "");

  // The hub paints nothing real until it knows the student's courses AND has
  // their concepts: without this it rendered the "Add a course" empty state,
  // then the chrome, then the roadmap, in three visible steps.
  if (!coursesReady || !semesterReady) return <StudyHubSkeleton isMobile={isMobile} />;
  if (!course) return <NoCourses reviews={railReviews} />;
  if (!graph) return <StudyHubSkeleton isMobile={isMobile} />;

  return (
    <QuizUpdateProvider>
    <HubPage courses={courses} course={course} onPickCourse={pickCourse} userId={userId} today={today} isMobile={isMobile} quizShown={quizShown}
      tutorShown={tutorShown}
      graph={graph} cards={cards} records={records} outline={outline} links={links} outlineReady={outlineReady} reloadOutline={reloadOutline}
      learnerNext={learnerNext} st={st} set={set} closeTileMenu={closeTileMenu} railReviews={railReviews} />
    </QuizUpdateProvider>
  );
}

/** A student with no course this term: what the hub would show once they add
 *  one. Reviews due in earlier terms' courses still show, above it. */
function NoCourses({ reviews }: { reviews?: React.ReactNode }) {
  return (
    <div className={s.empty}>
      {reviews && <div className={s.emptyReviews}>{reviews}</div>}
      <div className={s.emptyBody}>
        <div className={s.emptyCopy}>
          <h1 className={`h-serif ${s.emptyTitle}`}>Study</h1>
          <p className={s.emptyLead}>Add a course to get a study roadmap, readiness for each exam, and quick reviews.</p>
        </div>
      </div>
    </div>
  );
}

/** The hub for one course, once its concepts are in. */
function HubPage(props: {
  courses: EnrolledCourse[];
  course: EnrolledCourse;
  onPickCourse: (courseId: string) => void;
  userId: string;
  today: Date;
  isMobile: boolean;
  quizShown: boolean;
  tutorShown: boolean;
  graph: StudyGraph;
  cards: FlashcardRow[];
  records: StudyRecords;
  outline: ChecklistTopic[];
  /** Each exam's concepts, from the same read. */
  links: AssessmentConcepts;
  /** That outline is the SELECTED course's, not a previous course's. */
  outlineReady: boolean;
  /** Re-reads a course's outline after its exams changed. */
  reloadOutline: (courseId: string) => void;
  /** W8.3 learner-next; null while the read has not settled. */
  learnerNext: StudyNext | null;
  st: HubState;
  set: SetHub;
  closeTileMenu: (conceptId: string) => void;
  railReviews?: React.ReactNode;
}) {
  const { course, userId, today, isMobile, quizShown, tutorShown, records, st, set } = props;
  const cid = course.course_id;
  const view = useHubView({
    course, graph: props.graph, cards: props.cards, records,
    outline: props.outline, links: props.links, outlineReady: props.outlineReady, st, today,
    learnerNext: props.learnerNext,
  });
  const nav = useToolNav(cid);
  const editor = useDatesEditor({
    userId, courseId: cid, list: view.list, today,
    reload: records.reloadAssignments, onWritten: props.reloadOutline,
  });
  const selectExam = React.useCallback((id: string) => set(examPicked(id)), [set]);
  useSelectAddedExam(editor, view.exams, selectExam);

  /** Dated work still ahead for a course: the count on its picker row. */
  const upcomingIn = (id: string) => upcomingOf(assessmentsForCourse(records.assignments, id), today).length;
  const openDates = (withNewRow: boolean) => {
    editor.open(withNewRow);
    set({ menu: null });
  };
  /** A deadline in the bell: an exam or quiz selects its tab, homework has none. */
  const pickDeadline = (item: Assessment) =>
    set(item.type === "Homework" ? { menu: null } : { menu: null, exam: item.id, topic: null, lvl: null });
  /** A concept named on a Recent Activity row: select it, if it is still on the roadmap. */
  const pickConcept = (id: string) => {
    if (view.byId.has(id)) set({ topic: id, recentOpen: false });
  };
  const reviewsHref = nav.cardsHref(view.reviews.map(x => x.t.name));
  // W8.3b: Due Reviews offer Quiz beside Flashcards when learner-next has a due
  // bucket and quiz is shown; else the single Flashcards CTA.
  const dueQuizHref = view.reviewsQuizHref && quizShown ? view.reviewsQuizHref : null;
  const { focus } = view;
  // A change of exam moves the band and the Up Next block to their new state
  // (the roadmap below does the same, on the same clock: ./hubMotion.ts).
  const readiness = React.useRef<HTMLElement | null>(null);
  useFlip(readiness, view.exam?.id ?? "");

  return (
    <div className={`${s.shell} ${s.page}`}>
      <div className={nav.leaving ? `${s.hub} ${s.hubType} ${s.leaving}` : `${s.hub} ${s.hubType}`}>
        <HubHeader courses={props.courses} courseId={cid} onPickCourse={props.onPickCourse} upcomingIn={upcomingIn}
          isMobile={isMobile} quizShown={quizShown} onTool={tool => nav.leaveTo(nav.toolHome(tool))} />

        <ExamTabs courseId={cid} courseLabel={view.label} exams={view.exams} exam={view.exam} upcoming={view.upcoming} soon={view.soon} today={today}
          bellOpen={st.menu === "bell"} onBell={open => set({ menu: open ? "bell" : null })}
          onSelectExam={selectExam} conceptCount={view.topics.length} onPickDeadline={pickDeadline} onAdd={() => openDates(true)} onManage={() => openDates(false)} />

        {/* Re-keyed on the course only: a course change turns the page (the
            entrance), a change of exam is tweened in place by useFlip. Positioned
            and packed to the top because useFlip measures against this box and
            tweens its height. */}
        <section ref={readiness} id={READINESS_ID} aria-label="Readiness" key={cid} className={`${s.areaReady} ${s.readyGrid} ${s.paneEnter} ${s.readySection}`}>
          <ReadinessBand label={view.band.label} note={view.band.note} concepts={view.band.concepts} ready={view.ready}
            selectedId={view.sel?.id ?? null} level={st.lvl} onSelect={id => set({ topic: id })} onLevel={lvl => set({ lvl })} />
          {focus
            ? <FocusCard concept={focus} upNext={focus.id === view.rec?.id} masteredExam={view.masteredExam} prereqs={view.focusPrereqs}
                cardCount={cardsFor(view.cardCount, focus.name)} quizShown={quizShown} tutorShown={tutorShown} nav={nav} />
            : <FocusEmpty hasConcepts={view.topics.length > 0} pending={view.scopePending} />}
        </section>

        {/* No columns until the outline is the SELECTED course's. The graph is
            loaded per semester and survives a course switch, so the roadmap
            had concepts but no categories for a moment and drew every one of
            them under the layer fallback — all stacked in "Foundations" with a
            generic "Core Methods" — before the real categories replaced it. */}
        <Roadmap key={`roadmap:${cid}`} columns={props.outlineReady ? view.columns : []} pending={!props.outlineReady} scope={view.scope} cards={view.cardCount} tileMenu={st.tileMenu} openCols={st.openCols}
          quizShown={quizShown} nav={nav} set={set} closeTileMenu={props.closeTileMenu} />

        {/* The 40px side bleed (padding + negative margin, in the stylesheet so
            the narrow layout can drop it) gives the Quick Reviews pop-up's drop
            shadow room to fade out; it sits in the 56px column gap. */}
        <aside aria-label="Activity" className={`${s.areaRail} ${s.rail}`}>
          {/* §9.6: a quiz left half-finished, offered back. Renders nothing
              unless the student has one AND is on quiz v2, so the rail is
              unchanged for everyone else. */}
          {quizShown && <QuizV2ResumeRail courseId={course.course_id} />}
          <section aria-label="Daily goal" className={s.dailyGoal}>
            <UpdatedDailyGoal daily={records.daily} onSave={records.saveGoal} />
            {/* One review row (owner, 2026-12-01): the learning loop's Review,
                when the page passes it, takes Quick Reviews' place. */}
            {props.railReviews ?? (
              <QuickReviews reviews={view.reviews} courseLabel={view.label} fsrsDue={view.reviewsFsrsDue}
                reviewHref={reviewsHref} quizHref={dueQuizHref} onNavigate={nav.leaveTo} />
            )}
          </section>
          <RecentActivity rows={view.recent} onPickConcept={pickConcept} onShowAll={() => set({ recentOpen: true })} />
        </aside>

        {st.recentOpen && (
          <RecentActivityModal rows={view.recent} courseLabel={view.label} isMobile={isMobile}
            onPickConcept={pickConcept} onClose={() => set({ recentOpen: false })} />
        )}
        {editor.drafts && <DatesEditorModal editor={editor} drafts={editor.drafts} course={course} isMobile={isMobile} />}
      </div>
    </div>
  );
}
