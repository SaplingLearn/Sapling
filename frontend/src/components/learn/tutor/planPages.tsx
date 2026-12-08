"use client";
// The Tutor's two plan pages, Plans (board 10) and New plan (board 9), as
// `view` values of LoopLearn's main column ("plans", "newPlan"): they fade in
// through its ChangeFade like every Tutor page. Everything they need is built
// here, so LoopLearn only calls the hook, routes the two views to `render`
// and hands `showPlans` / `showNewPlan` to the course page and the sidebar.
import React, { useState } from "react";
import type { EnrolledCourse } from "@/lib/api";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { startPlanSession } from "@/lib/plans/api";
import type { Plan } from "@/lib/plans/types";
import { nextSession } from "@/lib/plans/usePlans";
import { NewPlan } from "../plans/NewPlan";
import type { PlanPick } from "../plans/newPlan/model";
import type { PlanCourse, PlanPageProps } from "../plans/pageProps";
import { PlansPage } from "../plans/PlansPage";
import { courseColor } from "./sessions";

export type PlanView = "plans" | "newPlan";

export const isPlanView = (view: string): view is PlanView => view === "plans" || view === "newPlan";

/** The Tutor's courses as the plan pages show them (code, sidebar colour). */
export function planCourses(courses: readonly EnrolledCourse[] | null): PlanCourse[] {
  return (courses ?? []).map((c) => ({ ...c, code: c.course_code || c.course_name, color: courseColor(c) }));
}

export function usePlanPages({ userId, courses, courseId, nodes, edges, setView, closeDrawer, showCourse, openSession }: {
  userId: string | null | undefined;
  courses: EnrolledCourse[] | null;
  /** The Tutor's current course. */
  courseId: string | null;
  /** Every course's concepts (the Tutor's whole graph). */
  nodes: GraphNode[];
  /** The graph's links (New plan's concept order). */
  edges: GraphEdge[];
  setView: (view: PlanView) => void;
  closeDrawer: () => void;
  showCourse: (courseId: string) => void;
  /** Show a tutor session by id (an open one resumes, in whichever course it is). */
  openSession: (sessionId: string) => void;
}) {
  // the course New plan is for (the one it was opened from), and what a start
  // elsewhere asked to have picked
  const [newPlanFor, setNewPlanFor] = useState<{ courseId: string | null; pick: PlanPick | null }>({ courseId: null, pick: null });
  const newPlanCourse = newPlanFor.courseId;
  const showPlans = () => { setView("plans"); closeDrawer(); };
  /** New plan for a course (default: the current one), with `pick` picked ("Prepare for Midterm 1", "Learn recursion"). */
  const showNewPlan = (forCourse?: string | null, pick: PlanPick | null = null) => {
    setNewPlanFor({ courseId: forCourse ?? courseId, pick });
    setView("newPlan");
    closeDrawer();
  };
  /** Start (or resume) a plan's session and show it, unless `still` says the
   *  student has moved on meanwhile; rejects when the backend refuses. */
  const startSession = async (planId: string, index: number, still: () => boolean = () => true) => {
    if (!userId) return;
    const { session_id } = await startPlanSession(userId, planId, index);
    if (still()) openSession(session_id);
  };
  /** Go into a plan (a sidebar row, a Plans card's Open): its next session,
   *  started, or resumed when it is open; with every session done, its
   *  course's page. Rejects when the backend refuses. */
  const openPlan = async (plan: Plan) => {
    const next = nextSession(plan);
    if (!next) {
      showCourse(plan.course_id);
      return;
    }
    await startSession(plan.id, next.index);
  };
  /** A plan's course page, where it is shown ("Create, start later"). */
  const showPlanCourse = (plan: Plan) => showCourse(plan.course_id);

  const render = (view: PlanView): React.ReactNode => {
    if (!userId) return null;
    const props: PlanPageProps = {
      userId, courses: planCourses(courses), courseId: view === "newPlan" ? newPlanCourse ?? courseId : courseId, nodes, edges,
      onOpenPlan: openPlan, onNewPlan: showNewPlan, onCreated: showPlanCourse,
      onStartSession: startSession,
      pick: view === "newPlan" ? newPlanFor.pick : null,
    };
    // a new pick is a new form (the form reads it once)
    return view === "plans" ? <PlansPage {...props} /> : <NewPlan key={`${props.courseId ?? ""}:${JSON.stringify(newPlanFor.pick)}`} {...props} />;
  };
  return { showPlans, showNewPlan, startSession, openPlan, render };
}
