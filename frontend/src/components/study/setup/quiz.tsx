/** STUB (drop at merge): the real module is written by the quiz tool's port. */
import type { StudyToolSetup } from "./types";

type Settings = Record<string, never>;

export const quizSetup: StudyToolSetup<Settings> = {
  id: "quiz",
  title: "Quiz",
  purpose: "Test yourself on the exam",
  defaults: () => ({}),
  normalize: () => null,
  chips: (_settings, ctx) => [{ key: "scope", label: ctx.exam?.title ?? ctx.courseLabel }],
  startLabel: () => "Start quiz",
  useStart: () => ({ start: () => {}, busy: false, error: null }),
  Dialog: null,
};
