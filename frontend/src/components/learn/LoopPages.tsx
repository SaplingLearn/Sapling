"use client";
// The Tutor's two non-session pages: New chat (the home, wireframe T1) and a
// course's page (board 2). Each is one slot component plus the reads it shows;
// the main column's own page switch stays in LoopLearn.
import React from "react";
import type { EnrolledCourse } from "@/lib/api";
import type { GraphEdge, GraphNode } from "@/lib/data";
import type { AttachSource } from "../chat/AttachPicker";
import { HomeSlot } from "./chat/ChatSlots";
import { ChatCourse } from "./chat/ChatCourse";
import { courseColor, type TutorSessionRow } from "./tutor/sessions";
import { weakestConcept } from "./tutor/sessionView";
import type { usePlanPages } from "./tutor/planPages";
import tutorStyles from "./tutor/tutor.module.css";

type Plans = ReturnType<typeof usePlanPages>;
type CourseProps = React.ComponentProps<typeof ChatCourse>;
/** What the student typed, with any files they attached to it. */
type OnType = CourseProps["onType"];

/** Wireframe T1: type to start a chat, or pick what to learn. */
export function LoopHome({ onType, attach, screenshotUser, courses, onCourse, busy, courseId, nodes, plans }: {
  onType: OnType;
  attach: AttachSource;
  /** Whose screenshots the box can carry (components/chat/Screenshots.tsx). */
  screenshotUser?: string | null;
  courses: EnrolledCourse[];
  onCourse: (id: string) => void;
  busy: boolean;
  courseId: string | null;
  nodes: GraphNode[];
  plans: Plans;
}) {
  return (
    <HomeSlot onType={onType} attach={attach} screenshotUser={screenshotUser}
      courses={courses} onCourse={onCourse}
      startWith={weakestConcept(nodes)}
      busy={busy}
      courseId={courseId} nodes={nodes} onPick={(pick) => plans.showNewPlan(courseId, pick)}
    />
  );
}

/** A course's page: its chats, its plans, its concepts and its material. */
export function LoopCourse({ course, onType, screenshotUser, busy, sessions, nodes, edges, conceptsLoading, materials,
  libraryHref, onRetrySessions, onRetryMaterials, onRetryConcepts, onOpen, plans,
}: {
  course: EnrolledCourse;
  onType: OnType;
  /** Whose screenshots the box can carry (components/chat/Screenshots.tsx). */
  screenshotUser?: string | null;
  busy: boolean;
  sessions: TutorSessionRow[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  conceptsLoading: boolean;
  materials: CourseProps["materials"];
  libraryHref: string | null;
  /** Null unless that read failed (tutor/useTutorLists.ts offers the retry). */
  onRetrySessions: (() => void) | null;
  onRetryMaterials: (() => void) | null;
  onRetryConcepts: (() => void) | null;
  onOpen: (row: TutorSessionRow) => void;
  plans: Plans;
}) {
  return (
    <div className={tutorStyles.scroll}>
      <ChatCourse onType={onType} screenshotUser={screenshotUser} busy={busy}
        course={course} color={courseColor(course)}
        sessions={sessions}
        concepts={nodes.filter((n) => !n.is_subject_root)} conceptsLoading={conceptsLoading} edges={edges}
        materials={materials}
        libraryHref={libraryHref}
        onRetrySessions={onRetrySessions}
        onRetryMaterials={onRetryMaterials} onRetryConcepts={onRetryConcepts}
        onOpen={onOpen}
        onLearn={(k) => plans.showNewPlan(course.course_id, { concept: k.id })}
        onStartPlanSession={plans.startSession} onAllPlans={plans.showPlans} onNewPlan={plans.showNewPlan}
      />
    </div>
  );
}
