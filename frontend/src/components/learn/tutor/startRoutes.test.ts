/** Where a start from another surface goes (tutor/startRoutes.ts). */
import { describe, expect, it } from "vitest";
import { linkStart } from "./startRoutes";

const link = (over: Partial<{ note: string; topic: string; concept: string }>) => ({ note: "", topic: "", concept: "", ...over });

describe("linkStart", () => {
  it("Send to tutor is a chat on the note's title, even with the note's concepts", () => {
    expect(linkStart(link({ note: "n1", topic: "Week 3", concept: "a,b" }))).toEqual({ to: "chat", text: "Week 3", noteId: "n1" });
  });
  it("a concept's Learn is New plan with that concept picked (the first of several)", () => {
    expect(linkStart(link({ topic: "Recursion", concept: " c-rec , c-stack" }))).toEqual({ to: "plan", pick: { concept: "c-rec" } });
  });
  it("a bare topic is a plan-less session on it; nothing else starts anything", () => {
    expect(linkStart(link({ topic: "Recursion" }))).toEqual({ to: "session", topic: "Recursion" });
    expect(linkStart(link({}))).toBeNull();
    expect(linkStart(link({ concept: " , " }))).toBeNull();
  });
});
