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
 *   exam forecast ...... getStudyReadiness (A159), for an exam still ahead
 *   unfinished quiz .... fetchQuizV2Resume; Clov chats .... getSessions
 *
 * Layout (design "Direction A", 2026-12-11): the Study sidebar (title, course,
 * what the page is about, the daily goal) beside the main column: the green
 * hero (readiness for the selected exam, the pace and exam-day forecast, and
 * one "Do this next"), "Pick up where you left off", then the concept list
 * (its foot a bar on the selected concept) beside "Or study your own way"
 * (four radio cards and one Start). The sidebar is the Tutor's kind
 * (./shell/StudyFrame.tsx): it hides, and collapses on its own when the frame
 * is too narrow for both. On a computer the page fits the window and the
 * concept list scrolls in its column. Every way out leaves through the hub's
 * fade (useToolNav `leaveTo`) on a real link.
 */
import React from "react";
import { useFlagMap } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import type { EnrolledCourse } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { StudyNext } from "@/lib/studyApi";
import { studyHref } from "@/lib/toolHrefs";
import type { AssessmentConcepts, ChecklistTopic } from "@/lib/topicChecklistApi";
import { ConceptList } from "./ConceptList";
import { DatesEditorModal } from "./DatesEditorModal";
import { forecastCount, forecastLine, paceLine, trendLine } from "./heroModel";
import { assessmentsForCourse, cardsFor, upcomingOf, type FlashcardRow } from "./hubModel";
import { PickUpRow } from "./PickUpRow";
import { cardsItem, chatItem, chatStartItem, guideItem, guideNewItem, guideOpenItem, pickUpItems, quizResumeItem, quizStartItem } from "./pickUpModel";
import { SelectedConceptBar } from "./SelectedConceptBar";
import { shownStudyTools } from "./setup";
import { clovChatHref, clovSetup, clovShown } from "./setup/clov";
import { clovStatusLine, useClovActivity } from "./setup/clovActivity";
import { examGuide } from "./setup/guideModel";
import { useToolSettings } from "./setup/toolSettings";
import type { ToolContext } from "./setup/types";
import s from "./StudyHub.module.css";
import { StudyHubSkeleton } from "./StudyHubSkeleton";
import { DoThisNext, DoThisNextEmpty, StudyHero } from "./StudyHero";
import { StudyShell } from "./shell/StudyShell";
import { StudyToolPicker, type ReviewEntry } from "./StudyToolPicker";
import { daysTo, fmtDow } from "./studyModel";
import { cardsStatus, conceptsInScope, guideStatus, lastQuiz, quizStatus, tileLinks, toolPages } from "./tiles";
import { useDatesEditor, useSelectAddedExam } from "./useDatesEditor";
import { COURSE_PICKED, examPicked, useHubState, type HubState, type SetHub } from "./useHubState";
import { useHubView } from "./useHubView";
import {
  useConceptGraph, useCourseOutline, useExamReadiness, useQuizResume, useStudyNext, useStudyRecords,
  type StudyGraph, type StudyRecords,
} from "./useStudyData";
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
  /** The learning loop's Review box, shown only with no course this term. */
  railReviews?: React.ReactNode;
  /** The reviews' modals with no box: the hub with a course has no Review box
   *  (owner, 2026-12-10), but `?retention-course=` still opens the check. */
  reviewModals?: React.ReactNode;
  /** What the review queue has due, and how to open it (the Flashcards card's
   *  "Review now"). */
  review?: ReviewEntry;
}

export function StudyHub({ courses, coursesReady = true, semester, semesterReady, initialCourseId, initialExamId, isMobile, today: todayProp, railReviews, reviewModals, review }: StudyHubProps) {
  // hide_quiz (#620) hides Quiz everywhere it is offered:
  // shown only once the flags are in and it is not hidden.
  const { flags, ready: flagsReady } = useFlagMap();
  const quizShown = flagsReady && flags.hide_quiz !== "on";
  const tutorShown = clovShown(flags, flagsReady);
  const libraryShown = flagsReady && flags.hide_library !== "on";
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
      tutorShown={tutorShown} libraryShown={libraryShown}
      graph={graph} cards={cards} records={records} outline={outline} links={links} outlineReady={outlineReady} reloadOutline={reloadOutline}
      learnerNext={learnerNext} st={st} set={set} closeTileMenu={closeTileMenu} reviewModals={reviewModals} review={review} />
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
          <p className={s.emptyLead}>Add a course to get a study roadmap, readiness for each exam, and the quizzes, cards and guides to prepare.</p>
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
  libraryShown: boolean;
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
  reviewModals?: React.ReactNode;
  review?: ReviewEntry;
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

type MainProps = React.ComponentProps<typeof HubPage> & { view: ReturnType<typeof useHubView>; nav: ToolNav };

/** What the hero's line under the bar says: the pace and the exam-day
 *  forecast for an exam ahead, this week's change for the whole course. */
function useHeroLines(props: MainProps): string[] {
  const { view, today, userId, course } = props;
  const ahead = view.exam && daysTo(view.exam.iso, today) >= 0 && view.scope ? view.exam : null;
  const forecastRead = useExamReadiness(userId, course.course_id, ahead?.id ?? null);
  if (!view.exam) return [trendLine(view.ready.trend)].filter((x): x is string => !!x);
  const forecast = view.scope ? forecastCount(forecastRead, view.scope.ids) : null;
  return [paceLine(view.count, ahead, today), forecastLine(view.count, forecast)].filter((x): x is string => !!x);
}

/** The hero: readiness on the left, "Do this next" on the right. */
function Hero(props: MainProps & { toolLinks: ReturnType<typeof tileLinks> }) {
  const { course, quizShown, tutorShown, libraryShown, st, set, view, nav, toolLinks } = props;
  const lines = useHeroLines(props);
  const { focus } = view;
  const scopeIds = view.scope ? conceptsInScope(view.topics, view.scope).map(t => t.id) : null;
  return (
    // Re-keyed on the course only: a course change turns the page (the
    // entrance), a change of exam is tweened in place (useFlip).
    <StudyHero key={course.course_id} scopeKey={view.exam?.id ?? ""} label={view.band.label}
      meta={view.exam ? fmtDow(view.exam.iso, props.today) : null} note={view.band.note}
      concepts={view.band.concepts} pending={view.scopePending} count={view.count} lines={lines} level={st.lvl} onLevel={lvl => set({ lvl })}>
      {focus
        ? <DoThisNext concept={focus} upNext={focus.id === view.rec?.id} masteredExam={view.masteredExam} planned={view.planned}
            cardCount={cardsFor(view.cardCount, focus.name)} quizShown={quizShown} tutorShown={tutorShown} nav={nav} />
        : <DoThisNextEmpty hasConcepts={view.topics.length > 0} pending={view.scopePending}
            mixedQuizHref={quizShown ? toolLinks.quizStart(scopeIds) : null} libraryHref={libraryShown ? "/library" : null} nav={nav} />}
    </StudyHero>
  );
}

/** What the tools are told about where the hub stands. */
function useToolContext(props: MainProps): ToolContext {
  const { userId, course, view, nav } = props;
  const cid = course.course_id;
  const exam = view.exam;
  const scopeIds = React.useMemo(() => conceptsInScope(view.topics, view.scope).map(t => t.id), [view.topics, view.scope]);
  return React.useMemo(() => ({
    userId, courseId: cid, courseLabel: view.label,
    exam: exam ? { id: exam.id, title: exam.title } : null,
    scopeConceptIds: scopeIds,
    returnTo: studyHref(cid, { exam: exam?.id }),
    onNavigate: nav.leaveTo,
  }), [userId, cid, view.label, exam, scopeIds, nav.leaveTo]);
}

/** Pick up where you left off, and the tool cards' status lines, from the
 *  records (Ask Clov's from the Clov module's own reads). Every Pick up slot
 *  falls back to the next thing to start in its tool (./pickUpModel.ts). */
function useRecordsView(props: MainProps, ctx: ToolContext, links: ReturnType<typeof tileLinks>) {
  const { userId, course, view, records, today, quizShown, tutorShown, nav } = props;
  const cid = course.course_id;
  const resume = useQuizResume(userId, cid, quizShown);
  const clov = useClovActivity(ctx, tutorShown);
  const [clovSettings] = useToolSettings(clovSetup, ctx);
  return React.useMemo(() => {
    const last = lastQuiz({ topics: view.topics, scope: view.scope, courseId: cid, attempts: records.attempts, sessions: records.quizSessions, today });
    // The guide made for the selected exam (else the course's own), by the
    // Study guide tool's rule, so Pick up, the card and the bar name one guide.
    const guide = examGuide(records.guides, ctx);
    const inScope = conceptsInScope(view.topics, view.scope);
    const status = {
      quiz: quizStatus(last, inScope.length),
      cards: cardsStatus({ topics: view.topics, scope: view.scope, cardCount: view.cardCount, learnerNext: props.learnerNext }),
      guide: guideStatus(guide, view.exam),
      clov: clovStatusLine(clov, clovSettings, ctx) ?? undefined,
    };
    // What the page is about, in a card's title: the exam, else the course.
    const scopeName = view.exam?.title ?? ctx.courseLabel;
    const quizItem = quizShown
      // An unfinished quiz to go back to, else a new one. Not the last
      // finished quiz's results: once a student had taken one quiz, the card
      // only ever reopened it and never started the next (its score is on
      // the Start card, and the quiz home lists past quizzes).
      ? quizResumeItem(resume, cid, studyHref(cid, { exam: view.exam?.id }))
        ?? quizStartItem(scopeName, status.quiz, links.quizStart(view.scope ? inScope.map(t => t.id) : null), last?.score ?? null)
      : null;
    const guideCard = guideItem(guide)
      ?? guideOpenItem(guide, status.guide)
      ?? guideNewItem(view.exam, links.guideNew(view.exam?.id ?? null));
    const focus = view.focus;
    const chatCard = tutorShown
      ? chatItem(clov?.lastChat, today)
        ?? chatStartItem(focus, focus ? nav.learnHref(focus.id, focus.name) : clovChatHref(cid))
      : null;
    const cards = cardsItem(scopeName, status.cards, links.cardsPick(inScope.map(t => t.name)));
    return { pickUp: pickUpItems({ quiz: quizItem, guide: guideCard, chat: chatCard, cards }), status };
  }, [clov, clovSettings, ctx, cid, view, records, today, quizShown, tutorShown, resume, props.learnerNext, links, nav]);
}

/** The hero and Pick up, then the concept list beside the study tools. */
function MainColumn(props: MainProps) {
  const { course, quizShown, tutorShown, st, set, view, nav } = props;
  const cid = course.course_id;
  const links = React.useMemo(() => tileLinks(nav, cid), [nav, cid]);
  const ctx = useToolContext(props);
  const recordsView = useRecordsView(props, ctx, links);
  const tools = React.useMemo(() => shownStudyTools({ quizShown, tutorShown }), [quizShown, tutorShown]);
  return (
    // Its own container: the hero splits in two, Pick up goes three across and
    // the list sits beside the tools once THIS column is wide enough. On a
    // computer the column is the window's height (StudyShell `fit`): the
    // concept list scrolls inside its own column.
    <div className="@container/main flex min-h-0 min-w-0 flex-1 flex-col gap-6">
      <Hero {...props} toolLinks={links} />
      <PickUpRow items={recordsView.pickUp} onNavigate={nav.leaveTo} />
      {/* The list and the tools as the design sizes them: from 340px and 320px,
          sharing what is left 1 : 1.15, so the two come out about as wide as
          each other at every width (a 1fr / 1.15fr split gave the tools ~16%
          more and the list's rows less). */}
      <div className="flex flex-col gap-8 @3xl/main:min-h-0 @3xl/main:flex-1 @3xl/main:flex-row">
        <div className="flex min-w-0 flex-col gap-3 @3xl/main:min-h-0 @3xl/main:grow @3xl/main:basis-85">
          {/* No groups until the outline is the SELECTED course's. The graph is
              loaded per semester and survives a course switch, so the list
              had concepts but no categories for a moment and drew every one
              of them under the layer fallback before the real categories
              replaced it. */}
          <div className={cn(s.noScrollbar, s.scrollFade, "min-w-0 @3xl/main:-mr-2 @3xl/main:min-h-0 @3xl/main:flex-1 @3xl/main:overflow-y-auto @3xl/main:pr-2")} data-testid="concept-list-scroll">
            <ConceptList key={`concepts:${cid}`} groups={props.outlineReady ? view.columns : []} pending={!props.outlineReady} scopeId={view.scope?.id ?? null}
              cards={view.cardCount} tileMenu={st.tileMenu} openCols={st.openCols} quizShown={quizShown} tutorShown={tutorShown} nav={nav} set={set} closeTileMenu={props.closeTileMenu} cap={view.listCap} />
          </div>
          {view.focus && (
            <SelectedConceptBar concept={view.focus} planned={view.planned} prereqs={view.focusPrereqs} graphShown onNavigate={nav.leaveTo} />
          )}
        </div>
        <div className={cn(s.noScrollbar, "flex min-w-0 flex-col @3xl/main:-mr-2 @3xl/main:min-h-0 @3xl/main:grow-[1.15] @3xl/main:basis-80 @3xl/main:overflow-y-auto @3xl/main:pr-2")}>
          <StudyToolPicker tools={tools} ctx={ctx} status={recordsView.status} pages={toolPages(links)} review={props.review} />
          {props.reviewModals}
        </div>
      </div>
    </div>
  );
}
