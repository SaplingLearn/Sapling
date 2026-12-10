/**
 * The one registry of the Tutor's artifact kinds (lib/artifactKinds.ts; the
 * backend owns it and pins this twin line for line). What each hiding flag
 * takes away, and that the pane's kinds are exactly the registry's.
 */
import { describe, expect, it } from "vitest";
import { ARTIFACT_KINDS, ARTIFACT_ORDER, hiddenArtifactKinds } from "./artifactKinds";
import { KIND, ORDER } from "@/components/learn/chat/artifacts/model";

describe("the artifact kinds", () => {
  it("is the pane's order, labels and icons", () => {
    expect(ORDER).toEqual(ARTIFACT_ORDER);
    for (const k of ARTIFACT_ORDER) expect([KIND[k].label, KIND[k].icon]).toEqual([ARTIFACT_KINDS[k].label, ARTIFACT_KINDS[k].icon]);
  });

  it("hides each kind with its own section", () => {
    const hidden = (...on: string[]) => [...hiddenArtifactKinds((f) => on.includes(f))].sort();
    expect(hidden()).toEqual([]);
    expect(hidden("hide_quiz")).toEqual(["mistakes", "practice"]);
    expect(hidden("hide_study")).toEqual(["flashcards", "guide"]);
    expect(hidden("hide_notetaker")).toEqual(["notes"]);
    expect(hidden("hide_library")).toEqual(["material"]); // the course's files are the Library's
    // the Tutor's own lessons, plan, summary and map follow no section
    expect(hidden("hide_quiz", "hide_study", "hide_notetaker", "hide_library")).toEqual(["flashcards", "guide", "material", "mistakes", "notes", "practice"]);
  });

  it("makes a study guide (through Study's own maker), and never a mistake log", () => {
    expect(ARTIFACT_KINDS.guide.maker).toBe("yes");
    expect(ARTIFACT_KINDS.mistakes.maker).toBe("no");
  });
});
