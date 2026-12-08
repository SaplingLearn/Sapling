import { describe, expect, it } from "vitest";

import type { LoopLearnerState, LoopOpenSession, LoopPanelConcept } from "@/lib/api";
import type { ApprovedPlan } from "@/components/learn/tutor/sessionView";
import { initialLoopState } from "./machine";
import { focusLearner, focusOf, listedTopicOf, sessionArtsInput } from "./panels";

const concept = (id: string): LoopPanelConcept => ({ node_id: id, concept_name: id } as LoopPanelConcept);
const approved = (ids: string[], cursor: number): ApprovedPlan => ({ concepts: ids.map(concept), cursor });

describe("which concept the screen is on", () => {
  it("follows the plan's cursor, and the deep link's concept until a turn names one", () => {
    const plan = approved(["a", "b"], 1);
    expect(focusOf(initialLoopState(), "linked", plan)).toEqual({
      focusNodeId: "linked", currentNodeId: "b", mapNodeId: "b",
    });
    expect(focusOf({ ...initialLoopState(), focusNodeId: "turn" }, "linked", plan).focusNodeId).toBe("turn");
  });

  it("falls back to the focus concept with no approved plan, and to nothing at all", () => {
    expect(focusOf({ ...initialLoopState(), focusNodeId: "turn" }, null, null)).toEqual({
      focusNodeId: "turn", currentNodeId: "turn", mapNodeId: "turn",
    });
    expect(focusOf(initialLoopState(), null, null).mapNodeId).toBeNull();
  });
});

describe("the focus concept's belief (the A135 state hook)", () => {
  const ls = { node_id: "a", p_known: 0.4 } as LoopLearnerState;

  it("is the state of the node the last turn named, else nothing", () => {
    expect(focusLearner({ ...initialLoopState(), focusNodeId: "a", learnerState: { a: ls } })).toBe(ls);
    expect(focusLearner({ ...initialLoopState(), learnerState: { a: ls } })).toBeUndefined();
    expect(focusLearner({ ...initialLoopState(), focusNodeId: "b", learnerState: { a: ls } })).toBeUndefined();
  });
});

describe("the topic the picker lists for the session on screen", () => {
  const sessions = [{ session_id: "s1", topic: "Gradient descent", started_at: "", phase: "teach" }] as LoopOpenSession[];

  it("is that row's topic while it is listed", () => {
    expect(listedTopicOf(sessions, "s1")).toBe("Gradient descent");
  });

  it("is nothing once the close drops it, with no session, and before the list is in", () => {
    expect(listedTopicOf(sessions, "s2")).toBeNull();
    expect(listedTopicOf(sessions, null)).toBeNull();
    expect(listedTopicOf(null, "s1")).toBeNull();
  });

  it("reads an empty topic as none", () => {
    expect(listedTopicOf([{ session_id: "s1", topic: "", started_at: "", phase: "teach" }] as LoopOpenSession[], "s1")).toBeNull();
  });
});

describe("what the session panel is given", () => {
  const base = {
    courseId: "c1", prereqs: [], closed: false, plan: [concept("a")], hasMap: true, materials: null,
    currentNodeId: "a", teaching: true, skills: [], skillWords: false, close: null, checked: [],
    approved: approved(["a", "b"], 1), planning: false, made: [],
  };

  it("names the concept being taught and the approved plan's cursor", () => {
    const input = sessionArtsInput(base);
    expect(input.currentNodeId).toBe("a");
    expect(input.cursor).toBe(1);
  });

  it("names no concept outside teaching, and no cursor while the plan is on screen", () => {
    expect(sessionArtsInput({ ...base, teaching: false }).currentNodeId).toBeNull();
    expect(sessionArtsInput({ ...base, planning: true }).cursor).toBeUndefined();
    expect(sessionArtsInput({ ...base, approved: null }).cursor).toBeUndefined();
  });
});
