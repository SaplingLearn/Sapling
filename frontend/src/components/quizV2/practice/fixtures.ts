/** Shared by the practice tests: a paper, a homework set and a library. */
import type {
  QuizV2Blueprint,
  QuizV2SourceSet,
  QuizV2SourceSetSummary,
} from "@/lib/quizV2/types";

export const TYPE_NAMES: Record<string, string> = {
  mc: "Multiple choice",
  calc: "Calculate",
  short: "Short answer",
};
export const typeName = (key: string) => TYPE_NAMES[key] ?? key;

const row = (
  set: string,
  position: number,
  patch: Partial<QuizV2Blueprint>,
): QuizV2Blueprint => ({
  id: `${set}_${position}`,
  set_id: set,
  position,
  type: "mc",
  points: 4,
  skill: "identify the stage",
  stem_summary: "Which stage has the chromosomes at the equator?",
  include: true,
  concept: "Meiosis",
  ...patch,
});

export const EXAM: QuizV2SourceSet = {
  id: "ss_exam",
  kind: "exam",
  status: "ready",
  titles: ["Midterm 1"],
  questions: [
    row("ss_exam", 0, {}),
    row("ss_exam", 1, {
      type: "calc",
      points: 6,
      concept: "Osmosis",
      stem_summary: "Water potential of a cell in a salt solution",
    }),
    row("ss_exam", 2, { type: "mc", points: 2, concept: "Meiosis", include: false }),
  ],
};

export const HOMEWORK: QuizV2SourceSet = {
  id: "ss_hw",
  kind: "homework",
  status: "ready",
  titles: ["Homework 4"],
  questions: [
    row("ss_hw", 0, { type: "short", points: null, concept: "Cell cycle", stem_summary: "Predict the effect of a stuck checkpoint" }),
    row("ss_hw", 1, { type: "calc", points: null, concept: "Osmosis", stem_summary: "Dilution from 2M to 0.5M" }),
  ],
};

export const SUMMARIES: QuizV2SourceSetSummary[] = [
  {
    id: "ss_exam",
    kind: "exam",
    status: "ready",
    created_at: "2026-11-24T10:00:00Z",
    question_count: 3,
    included_count: 2,
    points: 12,
    titles: ["Midterm 1"],
    practice: [
      { session_id: "qs_1", status: "completed", created_at: "2026-11-24T10:00:00Z", total: 18, answered: 18, earned: 12.96 },
      { session_id: "qs_2", status: "completed", created_at: "2026-11-27T10:00:00Z", total: 18, answered: 18, earned: 14.58 },
      { session_id: "qs_4", status: "ready", created_at: "2026-11-30T10:00:00Z", total: 18, answered: 0, earned: 0 },
    ],
  },
  {
    id: "ss_hw",
    kind: "homework",
    status: "ready",
    created_at: "2026-11-28T10:00:00Z",
    question_count: 8,
    included_count: 8,
    points: 0,
    titles: ["Homework 4"],
    practice: [
      { session_id: "qs_3", status: "in_progress", created_at: "2026-11-28T12:00:00Z", total: 8, answered: 5, earned: 5 },
    ],
  },
];
