import { describe, expect, it } from "vitest";
import {
  HERO_PRACTICE_NOTE,
  IMPORT_PRACTICE_NOTE,
  REVIEW_DONE_NOTE,
} from "./flashcardsCopy";

describe("W8.4 flashcards copy", () => {
  it("keeps generate and review honest about retrieval vs mastery", () => {
    expect(HERO_PRACTICE_NOTE).toMatch(/Retrieval practice/i);
    expect(HERO_PRACTICE_NOTE).toMatch(/Study/);
    expect(IMPORT_PRACTICE_NOTE).toMatch(/don't set concept mastery/i);
    expect(REVIEW_DONE_NOTE).toMatch(/schedule these cards/i);
    expect(REVIEW_DONE_NOTE).toMatch(/Study/);
    expect(REVIEW_DONE_NOTE).not.toMatch(/mastered this deck/i);
  });
});
