"use client";
// The Tutor's course page (board 1, docs/design/tutor-plans/hf-1-course.dc.html):
// two columns ("Show sidebar", while the sidebar is hidden, is LoopLearn's one
// control in the main column's corner). On the left the course's head (its
// name and its pill), the ask box (the column's full width), then the
// course's plan, then a row of its chats (two fifths) beside what it holds
// (its artifacts, three fifths; stacked, artifacts first, when the column is
// narrow); on the right, from the top of the page (level with the name), its
// recent concepts (once one is studied) and its files (while the Library is
// shown, `hide_library`). Narrow, the right column stacks under.
// An artifact opens in the window beside the page, or in the page's place
// where there is no room for one.
import React, { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useUser } from "@/context/UserContext";
import type { EnrolledCourse } from "@/lib/api";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { cn } from "@/lib/cn";
import { carriesSkill, tierWord } from "@/lib/levels";
import { useMotionPresets } from "@/lib/motion";
import { skillByIdOf, usePlans } from "@/lib/plans/usePlans";
import { conceptsForCourse } from "@/components/study/studyModel";
import { useShellAside } from "@/components/ShellAside";
import { meterTier } from "../tutor/TutorPages";
import type { TutorSessionRow } from "../tutor/sessions";
import { COURSE_GUTTER } from "../tutor/gutter";
import { Presence } from "../tutor/Presence";
import { ArtifactPane } from "./artifacts/ArtifactPane";
import { courseArtifactsOf, useCourseArtifacts } from "./artifacts/useCourseArtifacts";
import { useArtifactLinks } from "./artifacts/links";
import { useHiddenArtifactKinds } from "@/lib/useHiddenArtifactKinds";
import { tutorCourseHref, withReturn } from "@/lib/returnTarget";
import { type Artifact, varietyFirst } from "./artifacts/model";
import { ArtifactWindow } from "./ArtifactWindow";
import { CourseHead } from "./course/CourseHead";
import { CoursePlan } from "./course/CoursePlanSection";
import { CourseAsk, CourseChats } from "./course/CourseChats";
import { CourseArtifacts } from "./course/CourseArtifacts";
import { CourseConcepts, conceptsShown } from "./course/CourseConcepts";
import { CourseFiles } from "./course/CourseFiles";
import { CourseAssignments } from "./course/CourseAssignments";
import type { AttachedFile } from "@/components/chat/AttachPicker";

type Material = { id: string; file_name: string; course_id?: string | null; category?: string | null; page_count?: number | null;
  summary?: string | null; concept_notes?: { name: string; description?: string | null }[] | null };

const NO_EDGES: readonly GraphEdge[] = [];

/** A material's artifact id: Course files opens it in the pane by it. */
const materialId = (id: string) => `material:${id}`;
/** The right column's name: what it holds (files only while the Library is shown). */
const asideLabel = (concepts: boolean, files: boolean) =>
  concepts && files ? "This course’s concepts and files" : concepts ? "This course’s concepts" : "This course’s files";

/** The course's concepts as the Study hub reads them (the roadmap's tiles). */
function useStudyConcepts(concepts: GraphNode[], edges: readonly GraphEdge[], courseId: string) {
  return useMemo(() => conceptsForCourse(concepts.map((n) => ({ ...n, concept_name: n.name, course_id: courseId })), [...edges], courseId),
    [concepts, edges, courseId]);
}

export function ChatCourse({
  course, color, sessions, concepts, conceptsLoading, edges = NO_EDGES, materials, libraryHref, busy,
  onRetrySessions, onRetryMaterials, onRetryConcepts, onOpen, onLearn, onType, screenshotUser, onAllPlans, onNewPlan, onStartPlanSession,
}: {
  course: EnrolledCourse;
  /** The course's dot colour, as the sidebar paints it. */
  color: string;
  sessions: TutorSessionRow[];
  concepts: GraphNode[];
  /** The course's graph is being read: the plan, which names its concepts off it, waits for it. */
  conceptsLoading: boolean;
  /** The course's prerequisite links (the roadmap's order). */
  edges?: readonly GraphEdge[];
  materials: Material[] | null;
  libraryHref: string | null;
  busy: boolean;
  onRetrySessions?: (() => void) | null;
  onRetryMaterials?: (() => void) | null;
  onRetryConcepts?: (() => void) | null;
  onOpen: (row: TutorSessionRow) => void;
  onLearn: (concept: { id: string; name: string }) => void;
  /** What the student typed: starts a session named for it (with the Library files picked for it). */
  onType: (text: string, files?: readonly AttachedFile[], imageIds?: readonly string[]) => void;
  /** Whose screenshots the box can carry (components/chat/Screenshots.tsx). */
  screenshotUser?: string | null;
  /** Plans (board 10), every plan in every course (the finished plans' links): tutor/planPages.tsx. */
  onAllPlans: () => void;
  /** New plan (board 9) for a course (default: the Tutor's current one). */
  onNewPlan: (courseId?: string | null) => void;
  /** Start (or resume) a plan's session and show it; rejects when the backend refuses. */
  onStartPlanSession: (planId: string, index: number) => Promise<void>;
}) {
  const { userId } = useUser();
  const m = useMotionPresets();
  const courseId = course.course_id;
  const code = course.course_code || course.course_name;
  const [pane, setPane] = useState<{ openId: string | null } | null>(null);
  const aside = useShellAside();
  const read = usePlans(userId, courseId);
  const plans = conceptsLoading ? { ...read, data: null, loading: true } : read;
  const study = useStudyConcepts(concepts, edges, courseId);
  const skillById = useMemo(() => skillByIdOf(concepts), [concepts]);
  // "" for a concept the graph no longer holds: the plan card leaves it out
  const nameOf = (id: string) => concepts.find((n) => n.id === id)?.name ?? "";
  const held = useCourseArtifacts(userId, courseId);
  // a page opened from here comes back to this course page
  const back = tutorCourseHref(courseId);
  const links = useArtifactLinks(courseId, back);
  const made = courseArtifactsOf(held.data, courseId);
  // the course's files are the Library's: hidden with it (`hide_library`), tiles, list and "+" alike
  const filesShown = !useHiddenArtifactKinds().has("material");
  const filesHref = filesShown && libraryHref ? withReturn(libraryHref, back) : null;
  const artifacts: Artifact[] = [
    ...made,
    ...(filesShown ? materials ?? [] : []).map((mt): Artifact => ({ kind: "material", id: materialId(mt.id), title: mt.file_name, category: mt.category ?? null,
      pages: mt.page_count ?? null, summary: mt.summary ?? null, concepts: mt.concept_notes ?? null })),
  ];
  const ladder = concepts.some(carriesSkill);
  const word = (score: number | null) => tierWord(meterTier(score, ladder), ladder);

  const paneProps = {
    artifacts, label: code, openId: pane?.openId ?? null, setOpenId: (id: string | null) => setPane({ openId: id }),
    onClose: () => setPane(null), courseId, links, word,
    onStartMaterial: (title: string) => onType(title), failed: held.data?.failed, onDelete: held.remove,
  };
  // No window beside the page (top nav, phone): the artifact takes the page.
  if (pane && !aside) return <ArtifactPane {...paneProps} wide setWide={() => {}} canDock={false} />;

  const newPlan = () => onNewPlan(courseId);
  return (
    <>
    {/* An artifact opens in the artifacts window beside the page, which keeps the course page. */}
    <Presence show={!!pane && !!aside}><ArtifactWindow key="course-artifacts" {...paneProps} /></Presence>
    <div className="@container flex flex-col" data-testid="chat-course" data-course-id={courseId}>
      <div className={cn("grid w-full grid-cols-1 items-start gap-10 pt-16 pb-14 @5xl:grid-cols-[minmax(0,1fr)_--spacing(80)]", COURSE_GUTTER)}>
        {/* Each column's sections arrive in order, once, on first show. */}
        <motion.div variants={m.list.container} initial="hidden" animate="shown" className="flex min-w-0 flex-col gap-7.5">
          <CourseHead course={course} color={color} />
          <CourseAsk code={code} busy={busy} onType={onType} screenshotUser={screenshotUser}
            attach={{ documents: materials, courseId, courses: [course], uploadHref: filesHref }} />
          <CoursePlan read={plans} courseId={courseId} code={code} skillById={skillById} nameOf={nameOf}
            onAllPlans={onAllPlans} onNewPlan={newPlan} onStartSession={onStartPlanSession} />
          <CourseAssignments course={course} />
          <div className="@container min-w-0">
            <div className="grid grid-cols-1 items-start gap-7.5 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @3xl:gap-8">
              <CourseChats course={course} code={code} sessions={sessions} onOpen={onOpen} onRetry={onRetrySessions} />
              <CourseArtifacts artifacts={varietyFirst(made, made.length)} loading={held.loading} className="@max-3xl:order-first"
                onOpen={(a) => setPane({ openId: a.id })} onAll={() => setPane({ openId: null })} />
            </div>
          </div>
        </motion.div>
        <motion.aside variants={m.list.container} initial="hidden" animate="shown"
          aria-label={asideLabel(conceptsShown(study, onRetryConcepts), filesShown)}
          className="flex min-w-0 flex-col gap-7">
          <CourseConcepts courseId={courseId} concepts={study} onLearn={onLearn} onRetry={onRetryConcepts} />
          {filesShown && <CourseFiles files={materials} libraryHref={filesHref} onRetry={onRetryMaterials}
            onOpen={(f) => setPane({ openId: materialId(f.id) })} />}
        </motion.aside>
      </div>
    </div>
    </>
  );
}
