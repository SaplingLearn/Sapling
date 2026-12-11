/** STUB (drop at merge): the real module is written by the guide tool's port. */
import type { StudyToolSetup } from "./types";

type Settings = Record<string, never>;

export const guideSetup: StudyToolSetup<Settings> = {
  id: "guide",
  title: "Study guide",
  purpose: "Read a guide made for it",
  defaults: () => ({}),
  normalize: () => null,
  chips: (_settings, ctx) => [{ key: "scope", label: ctx.exam?.title ?? ctx.courseLabel }],
  startLabel: () => "Start reading",
  useStart: () => ({ start: () => {}, busy: false, error: null }),
  Dialog: null,
};
