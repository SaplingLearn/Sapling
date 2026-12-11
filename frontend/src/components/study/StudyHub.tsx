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
 * Layout (2026-12, "2b"): the Study sidebar (title, course, what the page is
 * about, the daily goal) beside the main column: the green hero (readiness
 * and Up Next), then the concept list beside the study tools. The sidebar is
 * the Tutor's kind (./shell/StudyFrame.tsx): it hides, and collapses on its
 * own when the frame is too narrow for both. The study tools leave for
 * pages of their own (@/lib/toolHrefs): Study Guide -> /study/guide,
 * Flashcards -> /flashcards, Quiz -> /quiz.
 */
import React from "react";
import { useFlagMap } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import type { EnrolledCourse } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { StudyNext } from "@/lib/studyApi";
import type { AssessmentConcepts, ChecklistTopic } from "@/lib/topicChecklistApi";
import { ConceptList } from "./ConceptList";
import { DatesEditorModal } from "./DatesEditorModal";
import { FocusCard, FocusEmpty } from "./FocusCard";
import { assessmentsForCourse, cardsFor, readinessMeta, upcomingOf, type FlashcardRow } from "./hubModel";
import { QuickReviews } from "./QuickReviews";
import { ReadinessHero } from "./ReadinessHero";
import s from "./StudyHub.module.css";
import { StudyHubSkeleton } from "./StudyHubSkeleton";
import { StudyShell } from "./shell/StudyShell";
import { StudyTools } from "./StudyTools";
import { useDatesEditor, useSelectAddedExam } from "./useDatesEditor";
import { COURSE_PICKED, examPicked, useHubState, type HubState, type SetHub } from "./useHubState";
import { useHubView } from "./useHubView";
import { useConceptGraph, useCourseOutline, useStudyNext, useStudyRecords, type StudyGraph, type StudyRecords } from "./useStudyData";
import { useToolNav, type ToolNav } from "./useToolNav";

export interface StudyHubProps {
  courses: EnrolledCourse[];
  /** False until the course list has actually been fetched. An empty list
   *  means "no courses" only once this is true — before it, `courses` is just
   *  the initial `[]` and the "Add a course" empty state would be a lie. */
  coursesReady?: boolean;
  semester: string;
  semesterReady: boolean;
  initialCourseId?: string | null;
  /** The exam or quiz the hub opens on (`/study?exam=`); the course's own only. */
  initialExamId?: string | null;
  isMobile: boolean;
  /** Test seam: a fixed "now". */
  today?: Date;
  /** The learning loop's reviews as compact rows under the concept list, in
   *  Quick Reviews' place (each opens in a modal), so the hub keeps its layout. */
  railReviews?: React.ReactNode;
}

export function StudyHub({ courses, coursesReady = true, semester, semesterReady, initialCourseId, initialExamId, isMobile, today: todayProp, railReviews }: StudyHubProps) {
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
  const { st, set, closeTileMenu } = useHubState(initialExamId ?? null);
  const pickCourse = (id: string) => {
    setCourseId(id);
    set(COURSE_PICKED);
  };
  const { outline, links, ready: outlineReady, reload: reloadOutline } = useCourseOutline(userId, course?.course_id || "", semester, semesterReady);
  const learnerNext = useStudyNext(userId, course?.course_id || "");

  // The hub paints nothing real until it knows the student's courses AND has
  // their concepts: without this it rendered the "Add a course" empty state,
  // then the chrome, then the roadmap, in three visible steps.
  if (!coursesReady || !semesterReady) return <StudyHubSkeleton />;
  if (!course) return <NoCourses reviews={railReviews} />;
  if (!graph) return <StudyHubSkeleton />;

  return (
    <HubPage courses={courses} course={course} onPickCourse={pickCourse} userId={userId} today={today} isMobile={isMobile} quizShown={quizShown}
      tutorShown={tutorShown}
      graph={graph} cards={cards} records={records} outline={outline} links={links} outlineReady={outlineReady} reloadOutline={reloadOutline}
      learnerNext={learnerNext} st={st} set={set} closeTileMenu={closeTileMenu} railReviews={railReviews} />
  );
}

/** A student with no course this term: what the hub would show once they add
 *  one. Reviews due in earlier terms' courses still show, above it. */
function NoCourses({ reviews }: { reviews?: React.ReactNode }) {
  return (
    <div className={s.empty}>
      {reviews && <div className={s.emptyReviews}>{reviews}</div>}
      <div className={s.emptyBody}>
        <div className={s.emptyCopy} data-testid="study-empty">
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
  const { course, userId, today, isMobile, records, st, set } = props;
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

  /** Dated work still ahead for a course: the note on its picker row. */
  const courseNote = (c: EnrolledCourse) => {
    const n = upcomingOf(assessmentsForCourse(records.assignments, c.course_id), today).length;
    return n > 0 ? `${n} upcoming` : null;
  };

  return (
    // The shared Study frame (./shell/StudyShell.tsx): the sidebar beside the
    // main column while the frame has room for both, whichever state the side nav is in.
    <StudyShell leaving={nav.leaving} fit sidebar={{
      courses: props.courses, courseId: cid, onPickCourse: props.onPickCourse, courseNote,
      groups: view.sidebar, selectedId: view.exam?.id ?? null, onSelect: selectExam,
      onAdd: () => editor.open(true), onManage: () => editor.open(false),
      daily: records.daily, onSaveGoal: records.saveGoal,
    }}>
      <MainColumn {...props} view={view} nav={nav} />
      {editor.drafts && <DatesEditorModal editor={editor} drafts={editor.drafts} course={course} isMobile={isMobile} />}
    </StudyShell>
  );
}

/** The hero, then the concept list beside the study tools. */
function MainColumn(props: React.ComponentProps<typeof HubPage> & { view: ReturnType<typeof useHubView>; nav: ToolNav }) {
  const { course, today, quizShown, tutorShown, st, set, view, nav } = props;
  const cid = course.course_id;
  const { focus } = view;
  const reviewsHref = nav.cardsHref(view.reviews.map(x => x.t.name));
  // W8.3b: Due Reviews offer Quiz beside Flashcards when learner-next has a due
  // bucket and quiz is shown; else the single Flashcards CTA.
  const dueQuizHref = view.reviewsQuizHref && quizShown ? view.reviewsQuizHref : null;
  // The count is the exam's own only once the outline says what it covers.
  const meta = readinessMeta(view.exam, view.band.concepts.length, !!view.scope && !view.scopePending, today);
  return (
    // Its own container: the hero splits in two, and the list sits beside the
    // tools, once THIS column is wide enough.
    // On a computer the column is the window's height (StudyShell `fit`): the
    // concept list and the tools scroll inside their own columns, so a long
    // course never pushes the rest of the page out of view.
    <div className="@container/main flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      {/* Re-keyed on the course only: a course change turns the page (the
          entrance), a change of exam is tweened in place (useFlip). */}
      <ReadinessHero key={cid} scopeKey={view.exam?.id ?? ""} label={view.band.label} meta={meta} note={view.band.note}
        concepts={view.band.concepts} ready={view.ready} selectedId={view.sel?.id ?? null} level={st.lvl}
        onSelect={id => set({ topic: id })} onLevel={lvl => set({ lvl })}>
        {focus
          ? <FocusCard concept={focus} upNext={focus.id === view.rec?.id} masteredExam={view.masteredExam} prereqs={view.focusPrereqs}
              cardCount={cardsFor(view.cardCount, focus.name)} quizShown={quizShown} tutorShown={tutorShown} nav={nav} />
          : <FocusEmpty hasConcepts={view.topics.length > 0} pending={view.scopePending} />}
      </ReadinessHero>
      {/* The tools on the left, the concepts on the right (owner, 2026-12-10). */}
      <div className="grid gap-6 pt-3 @3xl/main:min-h-0 @3xl/main:flex-1 @3xl/main:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] @3xl/main:grid-rows-[minmax(0,1fr)]">
        <div className={cn(s.noScrollbar, "min-w-0 @3xl/main:-mr-2 @3xl/main:min-h-0 @3xl/main:overflow-y-auto @3xl/main:pr-2")}>
          {/* Review is a box among the tools (owner, 2026-12-10): the
              learning loop's Review box when the page passes it, else Quick
              Reviews (owner, 2026-12-01: one review entry). */}
          <StudyTools nav={nav} quizShown={quizShown} courseId={cid} courseLabel={view.label} topics={view.topics} scope={view.scope}
            exam={view.exam} records={props.records} cardCount={view.cardCount} learnerNext={props.learnerNext} today={today}
            review={props.railReviews ?? (
              <QuickReviews reviews={view.reviews} courseLabel={view.label} fsrsDue={view.reviewsFsrsDue}
                reviewHref={reviewsHref} quizHref={dueQuizHref} onNavigate={nav.leaveTo} />
            )} />
        </div>
        <div className={cn(s.scaled, "flex min-w-0 flex-col gap-4 @3xl/main:min-h-0")}>
          {/* No groups until the outline is the SELECTED course's. The graph is
              loaded per semester and survives a course switch, so the list
              had concepts but no categories for a moment and drew every one
              of them under the layer fallback before the real categories
              replaced it. */}
          <div className={cn(s.noScrollbar, s.scrollFade, "min-w-0 @3xl/main:-mr-2 @3xl/main:min-h-0 @3xl/main:flex-1 @3xl/main:overflow-y-auto @3xl/main:pr-2")} data-testid="concept-list-scroll">
            <ConceptList key={`concepts:${cid}`} groups={props.outlineReady ? view.columns : []} pending={!props.outlineReady} scopeId={view.scope?.id ?? null}
              cards={view.cardCount} tileMenu={st.tileMenu} openCols={st.openCols} quizShown={quizShown} nav={nav} set={set} closeTileMenu={props.closeTileMenu} />
          </div>
        </div>
      </div>
    </div>
  );
}
