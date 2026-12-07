// Plans (board 10): what a plan's card and row read off the Tutor's state:
// its course (code and dot colour) and its concepts' names and levels (the
// course graph's `skill`; an ended plan's own snapshot).
import { useMemo } from "react";
import type { GraphNode } from "@/lib/data";
import { planConceptLevels, skillByIdOf, type ConceptLevel } from "@/lib/plans/usePlans";
import type { Plan } from "@/lib/plans/types";
import type { PlanCourse } from "../pageProps";

export type PlanLookup = {
  courseOf: (courseId: string) => PlanCourse | undefined;
  /** The plan's concepts with their levels, in its learning order. */
  levelsOf: (plan: Plan) => ConceptLevel[];
  /** How many of those are Proficient ("2 of 6 ready"; an ended plan: at the end). */
  readyOf: (plan: Plan) => number;
};

export function planLookup(courses: readonly PlanCourse[], nodes: readonly GraphNode[]): PlanLookup {
  const byCourse = new Map(courses.map((c) => [c.course_id, c]));
  const skillById = skillByIdOf(nodes);
  const names = new Map(nodes.map((n) => [n.id, n.name]));
  // A concept the course no longer has (merged or deleted since the plan was
  // made) is left out, never shown under a stand-in name; the count is of
  // the concepts shown.
  const levelsOf = (plan: Plan) => planConceptLevels(plan.concept_ids.filter((id) => names.has(id)), plan, skillById, (id) => names.get(id) ?? "");
  return {
    courseOf: (courseId) => byCourse.get(courseId),
    levelsOf,
    readyOf: (plan) => levelsOf(plan).filter((c) => c.level === "profic").length,
  };
}

export function usePlanLookup(courses: readonly PlanCourse[], nodes: readonly GraphNode[]): PlanLookup {
  return useMemo(() => planLookup(courses, nodes), [courses, nodes]);
}
