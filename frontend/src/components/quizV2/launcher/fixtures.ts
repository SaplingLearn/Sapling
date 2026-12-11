/** One course's worth of quiz home data, for the launcher's tests. */

import type { QuizV2ConceptTile, QuizV2Config } from "@/lib/quizV2/types";

export const CONFIG = {
  types: [
    { key: "mc", name: "Multiple choice", group: "Recall", recommended_ms: 45000 },
    { key: "short", name: "Short answer", group: "Explain", recommended_ms: 90000 },
  ],
  presets: [
    { key: "ai_next_exam", name: "Best for next exam", blurb: "Weighted to your next exam", types: ["mc", "short"] },
    { key: "exam_style", name: "Exam-style", blurb: "", types: ["mc"] },
    { key: "learn", name: "Learn", blurb: "", types: ["short"] },
    { key: "custom", name: "Custom mix", blurb: "", types: [] },
  ],
  lengths: [
    { key: "quick", name: "Quick", items: 5 },
    { key: "standard", name: "Standard", items: 12 },
    { key: "deep", name: "Deep", items: 20 },
  ],
  defaults: { preset: "ai_next_exam", length: "standard" },
} as unknown as QuizV2Config;

const tile = (
  concept_id: string,
  name: string,
  need: number,
  mastery: number,
  unit: string,
  exams: string[],
): QuizV2ConceptTile => ({ concept_id, name, need, mastery, stale: false, unit, exams });

/** In the order the server sends them: neediest first. */
export const TILES: QuizV2ConceptTile[] = [
  tile("n4", "Hashing", 5, 0, "Unit 2", []),
  tile("n1", "Recursion", 3, 0.2, "Unit 1", ["Midterm 1"]),
  tile("n2", "Loops", 2, 0.5, "Unit 1", ["Midterm 1", "Final"]),
  tile("n3", "Graphs", 1, 0.8, "Unit 2", ["Final"]),
];

/** A course whose outline has no exam and no units. */
export const PLAIN_TILES: QuizV2ConceptTile[] = TILES.map((t) => ({ ...t, unit: "", exams: [] }));

export const SETUP = { concepts: TILES, presets: [], lengths: [] };

export const NOTHING_DUE = { due: [], due_total: 0, upcoming: [], questions: 0, minutes: 0 };

export const DUE = {
  due: [
    { concept_id: "n2", name: "Loops", mastery: 0.5 },
    { concept_id: "n1", name: "Recursion", mastery: 0.2, misconception: true },
  ],
  due_total: 6,
  upcoming: [],
  questions: 4,
  minutes: 3,
};

export const COURSES = [
  { course_id: "c1", course_code: "CS 111", course_name: "Intro to CS" },
  { course_id: "c2", course_code: "MA 123", course_name: "Calculus" },
];

const doc = (id: string, file_name: string, category: string, nodes: string[], course_id = "c1") => ({
  id,
  file_name,
  category,
  course_id,
  concept_notes: nodes.map((node_id) => ({ node_id, name: node_id })),
});

export const DOCUMENTS = [
  doc("d1", "Lecture 3.pdf", "lecture_notes", ["n1", "n2"]),
  doc("d2", "Homework 2.pdf", "assignment", ["n2", "n3"]),
  doc("d3", "Syllabus.pdf", "syllabus", []),
  doc("d9", "Other course.pdf", "slides", ["n1"], "c2"),
];
