// What the Tutor gives its two plan pages (Plans, board 10; New plan, board 9):
// tutor/planPages.tsx builds these from LoopLearn's state.
import type { EnrolledCourse } from "@/lib/api";
import type { GraphEdge, GraphNode } from "@/lib/data";
import type { Plan } from "@/lib/plans/types";
import type { PlanPick } from "./newPlan/model";

/** A course as the plan pages show it: its code ("CS 112", else its name) and
 *  its dot colour, as the Tutor's sidebar paints it. */
export type PlanCourse = EnrolledCourse & { code: string; color: string };

export type PlanPageProps = {
  userId: string;
  /** The courses the Tutor lists (the active semester's). */
  courses: PlanCourse[];
  /** Plans: the Tutor's current course. New plan: the course the plan is for. */
  courseId: string | null;
  /** Every course's concepts (the Tutor's graph; course roots included): a
   *  concept's name and level (`skill`, lib/levels.ts). */
  nodes: GraphNode[];
  /** The graph's links: New plan orders its concepts by them, prerequisites
   *  first, as the Study roadmap does. */
  edges: GraphEdge[];
  /** Go into a plan: its next session, started or resumed (with every session
   *  done, its course's page). Rejects when the backend refuses. */
  onOpenPlan: (plan: Plan) => Promise<void>;
  /** New plan, for a course (default: the current one). */
  onNewPlan: (courseId?: string | null) => void;
  /** Start (or resume) a plan's session (1-based `index`) and show it. Rejects
   *  when the backend refuses: the page says so. */
  onStartSession: (planId: string, index: number) => Promise<void>;
  /** A plan was made ("Create, start later"): its course's page. */
  onCreated: (plan: Plan) => void;
  /** New plan: what a start elsewhere asked to have picked ("Prepare for
   *  Midterm 1", "Learn recursion"); absent, the options' default. */
  pick?: PlanPick | null;
};
