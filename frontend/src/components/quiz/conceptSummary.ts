/**
 * The concept a quiz screen is about, as the question and results screens draw
 * it, and its graph neighbours for the results' "what's around it". Built from
 * the student's loaded graph; shared by the quiz route (QuizScreen) and the
 * Tutor's embedded practice run, so both name and colour a concept the same way.
 */
import type { EnrolledCourse } from "@/lib/api";
import { apiToGraphNode } from "@/lib/data";
import { siblingsFor } from "@/lib/graph/neighbourhood";
import { carriesSkill } from "@/lib/levels";
import { colorFor } from "@/lib/quiz/proposals";
import type { GraphEdge, GraphNode } from "@/lib/types";
import type { QuizConceptSummary } from "./question/QuestionChrome";

/** The node's course, by its abstract course id. */
export function courseOf(node: GraphNode | null, courses: EnrolledCourse[]): EnrolledCourse | null {
  return courses.find(c => c.course_id === node?.course_id) ?? null;
}

/** `fallbackId` names the concept while its node is not (yet) loaded. */
export function conceptSummaryOf(node: GraphNode | null, courses: EnrolledCourse[], fallbackId: string): QuizConceptSummary {
  const course = courseOf(node, courses);
  return {
    id: node?.id ?? fallbackId,
    name: node?.concept_name ?? "This concept",
    courseCode: course?.course_code ?? "",
    color: node ? colorFor(node, course) : "",
    tier: node?.mastery_tier ?? "unexplored",
    mastery: node?.mastery_score ?? 0,
    ladder: !!node && carriesSkill(node),
    timesStudied: node?.times_studied ?? 0,
    lastStudiedAt: node?.last_studied_at ?? null,
  };
}

/** The concept's siblings on the graph (`siblingsFor` works on the adapted
 *  `lib/data` node shape, which `apiToGraphNode` is the one adapter to). */
export function conceptSiblings(node: GraphNode | null, nodes: GraphNode[], courses: EnrolledCourse[], edges: GraphEdge[]) {
  if (!node) return [];
  return siblingsFor(node.id, nodes.map(n => apiToGraphNode(n, courses)), edges);
}
