/** STUB (drop at merge): the real module is written by the cards tool's port. */
import type { StudyToolSetup } from "./types";

type Settings = Record<string, never>;

export const cardsSetup: StudyToolSetup<Settings> = {
  id: "cards",
  title: "Flashcards",
  purpose: "Quick recall, spaced out",
  defaults: () => ({}),
  normalize: () => null,
  chips: (_settings, ctx) => [{ key: "scope", label: ctx.exam?.title ?? ctx.courseLabel }],
  startLabel: () => "Start flashcards",
  useStart: () => ({ start: () => {}, busy: false, error: null }),
  Dialog: null,
};
