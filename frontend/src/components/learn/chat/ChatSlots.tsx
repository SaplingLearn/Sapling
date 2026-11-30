"use client";
// The chat-first Tutor's three slots in LoopLearn (`tutor_chat`): New session,
// the course page and the session's panel. Each reads the flag live here, out
// of LoopLearn (as `CourseSlot` and `SessionPanel` read theirs), and with it
// off renders exactly what LoopLearn rendered before.
import React, { useState } from "react";
import { useFlag } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import type { LoopPlanStarting } from "@/lib/api";
import { tierWord } from "@/lib/levels";
import { TutorHome, meterTier } from "../tutor/TutorPages";
import { CourseSlot } from "../tutor/CourseV2";
import { SessionPanel } from "../tutor/SessionPanel";
import { SessionMap } from "../tutor/SessionMap";
import { sessionTitle } from "../tutor/sessions";
import { ARTIFACT_PANE_W } from "../tutor/useTutorLayout";
import { ChatHome } from "./ChatHome";
import { ChatCourse } from "./ChatCourse";
import { ArtifactPane } from "./artifacts/ArtifactPane";
import { courseArtifactsOf, savedOf, useCourseArtifacts } from "./artifacts/useCourseArtifacts";
import { removeArtifact } from "./artifacts/api";
import { useSessionSaved } from "../tutor/saved";
import { sessionArtifacts } from "./artifacts/session";
import { useArtifactLinks } from "./artifacts/links";

export const useTutorChat = () => useFlag("tutor_chat") === "on";

/** What LoopLearn's own shell changes with the flag: the panel column's width
 *  (the artifacts pane is wider), the tutor's turns (boxes), and the course's
 *  materials read in a session too (they are artifacts there). */
export function useChatShell() {
  const on = useTutorChat();
  return {
    on,
    panelW: on ? ARTIFACT_PANE_W : undefined,
    turnStyle: on ? ("box" as const) : ("page" as const),
    wantMaterials: (view: string) => on || view === "course",
  };
}

type Typed = { onType: (text: string) => void };

/** New session: the message box, else TutorHome as before. */
export function HomeSlot({ onType, ...props }: React.ComponentProps<typeof TutorHome> & Typed) {
  const { username } = useUser();
  if (!useTutorChat()) return <TutorHome {...props} />;
  const first = username?.trim().split(/\s+/)[0] || null;
  return (
    <ChatHome firstName={first} courseName={props.courseName} courseCode={null} busy={props.busy} closesCurrent={props.closesCurrent}
      continueTitle={props.continueRow ? props.continueTitle ?? sessionTitle(props.continueRow) : null}
      startWith={props.startWith} dueCount={props.dueCount} dueHref={props.dueHref}
      onContinue={props.onContinue} onStart={props.onStart} onStartWith={props.onStartWith} onGoal={props.onGoal}
      courseId={props.courseId ?? null} nodes={props.nodes ?? []} onStartGoal={props.onStartGoal ?? (() => {})} onAsk={props.onAsk} onType={onType} />
  );
}

/** The course page: the box first, else CourseSlot as before. */
export function CourseChatSlot({ onType, busy, ...props }: React.ComponentProps<typeof CourseSlot> & Typed & { busy: boolean }) {
  if (!useTutorChat() || !props.onStartCourse || !props.onStartGoal) return <CourseSlot {...props} />;
  return (
    <ChatCourse course={props.course} sessions={props.sessions} concepts={props.concepts} edges={props.edges} materials={props.materials}
      dueCount={props.dueCount} libraryHref={props.libraryHref} busy={busy}
      onRetrySessions={props.onRetrySessions} onRetryMaterials={props.onRetryMaterials} onRetryConcepts={props.onRetryConcepts}
      onOpen={props.onOpen} onAll={props.onAll} onLearn={props.onLearn} onStartCourse={props.onStartCourse} onStartGoal={props.onStartGoal} onType={onType} />
  );
}

type RailExtras = {
  courseId: string | null;
  /** Where each planned concept started (`/plan`'s `starting`), for the summary. */
  starting: LoopPlanStarting[];
  /** The session has wrapped up. */
  closed: boolean;
  materials: { id: string; file_name: string; category?: string | null }[] | null;
};

/** The session's artifacts, docked in the panel's place or full screen. */
function ArtifactRail({ courseId, starting, closed, materials, ...panel }: React.ComponentProps<typeof SessionPanel> & RailExtras) {
  const { userId } = useUser();
  const [openId, setOpenId] = useState<string | null>(null);
  const [wide, setWide] = useState(false);
  const held = useCourseArtifacts(userId, courseId);
  // this session's saved replies, from the store the Save action under each reply writes to
  const saved = useSessionSaved(panel.sessionId ?? null, useFlag("saved_items") === "on");
  const links = useArtifactLinks(courseId);
  const ladder = !!panel.skillWords;
  const hasMap = React.isValidElement(panel.map) && panel.map.type === SessionMap;
  const planIds = new Set((panel.plan ?? []).map((c) => c.node_id));
  const artifacts = [
    ...sessionArtifacts({ plan: panel.plan, currentNodeId: panel.currentNodeId, skills: panel.skills, starting, ladder, closed, hasMap, materials }),
    ...courseArtifactsOf(held.data, courseId, planIds.size > 0 ? planIds : undefined),
    ...savedOf(saved.items ?? []),
  ];
  return (
    <ArtifactPane artifacts={artifacts} label="This session" openId={openId} setOpenId={setOpenId} wide={wide} setWide={setWide}
      onClose={() => { setWide(false); panel.onHide(); }} closeTestId="tutor-panel-hide"
      userId={userId} courseId={courseId} sessionId={panel.sessionId} topics={(panel.plan ?? []).map((c) => c.concept_name).filter(Boolean)} links={links}
      map={hasMap ? panel.map : undefined} word={(s) => tierWord(meterTier(s, ladder), ladder)}
      onMade={(_note, id) => { held.refresh(); if (id) setOpenId(id); }}
      onDelete={(a) => (a.kind === "saved" ? saved.remove(a.savedId) : removeArtifact(userId, a).then(held.refresh))}
      failed={held.data?.failed} />
  );
}

/** The session's panel: the artifacts pane, else SessionPanel as before. */
export function RailSlot({ courseId, starting, closed, materials, ...panel }: React.ComponentProps<typeof SessionPanel> & RailExtras) {
  if (!useTutorChat()) return <SessionPanel {...panel} />;
  return <ArtifactRail courseId={courseId} starting={starting} closed={closed} materials={materials} {...panel} />;
}
