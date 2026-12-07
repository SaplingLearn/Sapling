import { describe, expect, it } from "vitest";

import type { LoopSessionStatus } from "@/lib/api";
import { EMPTY_DRAFT, asMsg, draftAnswer, groundedExtra, statusPhase, toChat } from "./messages";

describe("minting a chat row", () => {
  it("gives every row its own id and keeps role and text", () => {
    const a = asMsg("user", "hello");
    const b = asMsg("user", "hello");
    expect(a.id).not.toBe(b.id);
    expect(a).toMatchObject({ role: "user", content: "hello" });
  });

  it("merges the extras a caller adds", () => {
    expect(asMsg("assistant", "hi", { interrupted: true })).toMatchObject({ interrupted: true, role: "assistant" });
  });

  it("marks a reply grounded only when the server says passages were in the prompt (W4.3)", () => {
    expect(groundedExtra({ materials_grounded: true })).toEqual({ materialsGrounded: true });
    expect(groundedExtra({ materials_grounded: false })).toEqual({});
    expect(groundedExtra({})).toEqual({});
  });
});

describe("a resumed transcript", () => {
  it("keeps user and assistant rows in order and drops anything else", () => {
    expect(toChat([
      { id: "1", role: "user", content: "q" },
      { id: "2", role: "system", content: "ignored" },
      { id: "3", role: "assistant", content: "a" },
    ])).toEqual([
      { id: "1", role: "user", content: "q" },
      { id: "3", role: "assistant", content: "a" },
    ]);
  });

  it("is empty with nothing stored", () => {
    expect(toChat(undefined)).toEqual([]);
  });
});

describe("what a draft submits", () => {
  it("sends the option and its reason for mc_reason", () => {
    expect(draftAnswer({ ...EMPTY_DRAFT, option: "B", reason: "because" }, "mc_reason"))
      .toEqual({ option: "B", reason: "because", idk: false });
  });

  it("sends the answer alone for a written format", () => {
    expect(draftAnswer({ ...EMPTY_DRAFT, answer: "42" }, "free_text")).toEqual({ answer: "42", idk: false });
  });

  it("carries confidence only once it is chosen (A127)", () => {
    expect(draftAnswer({ ...EMPTY_DRAFT, answer: "42", confidence: "sure" }, "free_text"))
      .toEqual({ answer: "42", idk: false, confidence: "sure" });
    expect(draftAnswer({ ...EMPTY_DRAFT, answer: "42" }, "free_text")).not.toHaveProperty("confidence");
  });
});

describe("the phase GET /status reports", () => {
  const status = (fields: Partial<LoopSessionStatus>) => fields as LoopSessionStatus;

  it("reads the document's own phase while the loop is teaching", () => {
    expect(statusPhase(status({ loop_phase: "teach", phase: "check" }))).toBe("check");
  });

  it("reads the loop phase otherwise", () => {
    expect(statusPhase(status({ loop_phase: "plan", phase: "teach" }))).toBe("plan");
  });
});
