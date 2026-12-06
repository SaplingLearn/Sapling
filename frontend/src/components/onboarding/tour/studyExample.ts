import { useContext } from "react";
import { ActiveTourPathContext } from "./tourNavigation";
import type { EnrolledCourse } from "@/lib/api";
import { apiToGraphNode, type GraphEdge, type GraphNode as DashboardNode } from "@/lib/data";
import { LABEL_ZOOM, type GraphLayoutPreset } from "@/lib/graph/radialLayout";
import type { GraphNode } from "@/lib/types";
import type { StudyRecords } from "@/components/study/useStudyData";

type SampleConcept = readonly [string, Exclude<GraphNode["mastery_tier"], "subject_root">, number, x: number, y: number];

function sampleCourse(key: string, name: string, color: string, concepts: readonly SampleConcept[], prerequisites: ReadonlyArray<readonly [number, number, ("related" | "prerequisite")?]>) {
  const course: EnrolledCourse = {
    enrollment_id: `tour-example-${key}`,
    course_id: `tour-example-${key}`,
    course_code: `${name} (sample)`,
    course_name: name,
    school: "",
    department: "",
    color,
    nickname: null,
    node_count: concepts.length,
    enrolled_at: "",
    term: "",
  };
  const common = { subject: name, course_id: course.course_id, times_studied: 0, last_studied_at: null };
  const root: GraphNode = {
    ...common, id: `subject_root__${course.course_id}`, concept_name: name,
    mastery_tier: "subject_root", mastery_score: 0, is_subject_root: true,
  };
  const nodes: GraphNode[] = concepts.map(([concept_name, mastery_tier, mastery_score]) => ({
    ...common, id: `${course.course_id}-${concept_name.toLowerCase().replaceAll(" ", "-")}`, concept_name, mastery_tier, mastery_score,
  }));
  const spokes: GraphEdge[] = nodes.map(node => ({
    source: root.id, target: node.id, strength: 0.7, relationship_type: "related",
  }));
  const studyLinks: GraphEdge[] = prerequisites.map(([from, to, relationship_type = "prerequisite"]) => ({
    source: nodes[from].id, target: nodes[to].id, strength: 0.85, relationship_type,
  }));
  const seats = nodes.map((node, index) => {
    const [, , , x, y] = concepts[index];
    return [node.id, { x, y }] as const;
  });
  return { course, nodes: [root, ...nodes], spokes, studyLinks, seats };
}

const biology = sampleCourse("biology", "Biology", "#557b38", [
  ["Plant cells", "mastered", 0.94, -95, -18],
  ["Chlorophyll", "learning", 0.65, 80, -54],
  ["Photosynthesis", "learning", 0.55, -54, 95],
  ["Light reactions", "struggling", 0.35, 146, 22],
  ["Calvin cycle", "unexplored", 0, 90, 102],
  ["Carbon fixation", "unexplored", 0, -144, 145],
], [[1, 3], [3, 4], [2, 5]]);

const statistics = sampleCourse("statistics", "Statistics", "#3e6f8a", [
  ["Descriptive statistics", "mastered", 0.92, -81, -73],
  ["Probability", "mastered", 0.87, 125, 24],
  ["Sampling", "learning", 0.64, -53, 87],
  ["Sampling distributions", "struggling", 0.38, 42, 131],
  ["Confidence intervals", "learning", 0.53, 128, 99],
  ["Hypothesis testing", "unexplored", 0, 75, 213],
], [[2, 3], [3, 4], [3, 5]]);

export const TOUR_COURSE = biology.course;
export const TOUR_COURSES = [biology.course, statistics.course];
export const STUDY_TOUR_GRAPH = {
  nodes: [...biology.nodes, ...statistics.nodes],
  edges: [...biology.studyLinks, ...statistics.studyLinks],
};
// Positions are traced from the reference, in its 1050 × 702 coordinate space.
const dashboardCourses = [
  {
    root: [203, 142], starters: [0, 5, 6],
    course: sampleCourse("programming", "Programming", "#397cf5", [
      ["Functions", "mastered", 0.95, 126, 130],
      ["Variables", "unexplored", 0, 81, 86],
      ["Conditionals", "learning", 0.6, 80, 176],
      ["Loops", "learning", 0.65, 63, 238],
      ["Recursion", "mastered", 0.9, 134, 283],
      ["Lists", "mastered", 0.92, 177, 216],
      ["Debugging", "mastered", 0.89, 306, 175],
      ["Testing", "learning", 0.7, 273, 108],
      ["Tracing", "unexplored", 0, 252, 55],
      ["Scope", "struggling", 0.31, 354, 97],
    ], [[0, 1], [0, 2], [2, 3, "related"], [3, 4], [0, 5], [0, 7], [7, 6], [7, 8, "related"], [7, 9]]),
  },
  {
    root: [746, 171], starters: [0, 5, 7],
    course: sampleCourse("structures", "Data Structures", "#10b981", [
      ["Trees", "mastered", 0.94, 724, 96],
      ["Search trees", "learning", 0.63, 631, 78],
      ["Traversal", "learning", 0.7, 540, 102],
      ["Heaps", "struggling", 0.36, 796, 54],
      ["Priority queues", "unexplored", 0, 894, 53],
      ["Graphs", "mastered", 0.93, 706, 250],
      ["Adjacency lists", "struggling", 0.35, 611, 265],
      ["Hash tables", "mastered", 0.97, 896, 205],
      ["Collision handling", "mastered", 0.88, 878, 267],
      ["Graph search", "learning", 0.69, 785, 286],
    ], [[0, 1], [1, 2, "related"], [0, 3], [3, 4, "related"], [5, 6], [5, 9], [9, 8], [8, 7]]),
  },
  {
    root: [208, 477], starters: [0, 6],
    course: sampleCourse("discrete", "Discrete Math", "#f59e0b", [
      ["Propositional logic", "mastered", 0.91, 116, 410],
      ["Truth tables", "struggling", 0.35, 35, 375],
      ["Proof techniques", "learning", 0.63, 208, 391],
      ["Induction", "learning", 0.59, 293, 360],
      ["Strong induction", "unexplored", 0, 388, 380],
      ["Contradiction", "unexplored", 0, 277, 438],
      ["Sets", "mastered", 0.95, 80, 562],
      ["Relations", "learning", 0.66, 167, 592],
      ["Equivalence", "learning", 0.57, 265, 595],
      ["Partitions", "struggling", 0.32, 357, 573],
    ], [[0, 1], [0, 2], [2, 3], [3, 4], [2, 5, "related"], [6, 7], [7, 8], [8, 9]]),
  },
  {
    root: [777, 471], starters: [0, 3, 5],
    course: sampleCourse("systems", "Computer Systems", "#8957f5", [
      ["Memory", "mastered", 0.94, 636, 422],
      ["Memory layout", "learning", 0.64, 633, 359],
      ["Stack frames", "struggling", 0.32, 548, 449],
      ["Machine code", "learning", 0.68, 895, 417],
      ["Instruction format", "unexplored", 0, 919, 359],
      ["Pointers", "mastered", 0.92, 766, 553],
      ["Pointer arithmetic", "learning", 0.57, 694, 594],
      ["Registers", "mastered", 0.86, 850, 522],
      ["Addressing modes", "learning", 0.62, 918, 478],
      ["Indirect addressing", "unexplored", 0, 911, 570],
    ], [[0, 1], [0, 2], [3, 4, "related"], [3, 8], [8, 7], [5, 6], [5, 7, "related"], [7, 9, "related"]]),
  },
];

const dashboardEnrollments = dashboardCourses.map(({ course }) => course.course);
// Graph units are scaled for the regular Dashboard's opening zoom.
const REFERENCE_SCALE = 1 / LABEL_ZOOM.hidden;
export const DASHBOARD_TOUR_LAYOUT: GraphLayoutPreset = {
  centers: new Map(dashboardCourses.map(({ root: [x, y], course }) => [
    course.nodes[0].id, { x: (x - 525) * REFERENCE_SCALE, y: (y - 351) * REFERENCE_SCALE },
  ])),
  seats: new Map(dashboardCourses.flatMap(({ root: [x, y], course }) => course.seats.map(([id, point]) => [
    id, { x: (point.x - x) * REFERENCE_SCALE, y: (point.y - y) * REFERENCE_SCALE },
  ] as const))),
  spokes: new Set(dashboardCourses.flatMap(({ starters, course }) => starters.map(index => course.nodes[index + 1].id))),
};

export const DASHBOARD_TOUR_GRAPH = {
  edges: dashboardCourses.flatMap(({ course }) => [...course.spokes, ...course.studyLinks]),
  nodes: dashboardCourses.flatMap(({ course }) => course.nodes.map(node => apiToGraphNode(node, dashboardEnrollments))),
};

export const STUDY_TOUR_RECORDS: StudyRecords = {
  assignments: [],
  attempts: [],
  guides: [],
  daily: null,
  reloadAssignments: async () => {},
  saveGoal: async () => false,
};

export function useDashboardTourGraph(nodes: DashboardNode[], edges: GraphEdge[], courses: EnrolledCourse[]) {
  const sampleGraph = useContext(ActiveTourPathContext) === "/dashboard" && nodes.every(node => node.is_subject_root);
  return sampleGraph ? { ...DASHBOARD_TOUR_GRAPH, courses: dashboardEnrollments, layoutPreset: DASHBOARD_TOUR_LAYOUT, sampleGraph } : { nodes, edges, courses, sampleGraph };
}
