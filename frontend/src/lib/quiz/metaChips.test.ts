import { describe, it, expect } from "vitest";
import {
  isReturningConcept,
} from "./metaChips";

describe("isReturningConcept", () => {
  it("is on after any prior study", () => {
    expect(isReturningConcept(0, null)).toBe(false);
    expect(isReturningConcept(1, null)).toBe(true);
    expect(isReturningConcept(0, "2026-11-01T00:00:00Z")).toBe(true);
  });
});
