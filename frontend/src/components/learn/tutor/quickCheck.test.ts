/** A chat's quick check (tutor/quickCheck.ts). */
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ checkLoopChatConcept: vi.fn() }));
vi.mock("@/lib/api", () => api);

import { chatCheck, chatConcept, chatTargetOf } from "./quickCheck";

afterEach(() => vi.resetAllMocks());

const concepts = [{ id: "l", name: "Lists" }, { id: "ll", name: "Linked lists" }, { id: "s", name: "Stacks" }, { id: "x", name: "OS" }];
const said = (...lines: string[]) => lines.map((content) => ({ role: "assistant", content }));

describe("chatConcept", () => {
  it("the status's concept when it is the course's", () => {
    expect(chatConcept("s", said("nothing"), concepts)).toEqual({ id: "s", name: "Stacks" });
  });
  it("else the course concept the latest turns name, as words, the longest first", () => {
    expect(chatConcept(null, said("How do linked lists grow?"), concepts)?.id).toBe("ll");
    expect(chatConcept("gone", said("A stack of Stacks."), concepts)?.id).toBe("s");
    expect(chatConcept(null, said("Hostel costs"), concepts)).toBeNull(); // "os" inside a word; too short anyway
    expect(chatConcept(null, [], concepts)).toBeNull();
  });
  it("only the latest few turns count", () => {
    expect(chatConcept(null, said("Stacks", "a", "b", "c", "d"), concepts)).toBeNull();
  });
  it("is only ever a chat's", () => {
    const nodes = [...concepts, { id: "root", name: "Stacks course", is_subject_root: true }];
    expect(chatTargetOf("plan", null, said("Stacks"), nodes)).toBeNull();
    expect(chatTargetOf("chat", null, said("Stacks"), nodes)?.id).toBe("s");
  });
});

describe("chatCheck", () => {
  it("answers as Check me does: the check, a pending grade, or none for that concept", async () => {
    const check = { question_hash: "q" };
    api.checkLoopChatConcept.mockResolvedValueOnce({ outcome: "posed", phase: "check", check, node_id: "s" });
    expect(await chatCheck("c1", "u1", "s")).toEqual({ phase: "check", check });
    expect(api.checkLoopChatConcept).toHaveBeenCalledWith("c1", "u1", "s");
    api.checkLoopChatConcept.mockResolvedValueOnce({ outcome: "pending_grade", phase: "check", pending_grade: { question_hash: "q" } });
    expect(await chatCheck("c1", "u1", "s")).toEqual({ phase: "check", pending_grade: { question_hash: "q" } });
    api.checkLoopChatConcept.mockResolvedValueOnce({ outcome: "no_check", phase: "teach", check: null, node_id: "s", preparing: true });
    expect(await chatCheck("c1", "u1", "s")).toEqual({ phase: "teach", check: null, preparing: true, checks_unavailable_node_ids: ["s"] });
  });
});
