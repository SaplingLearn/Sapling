import { describe, expect, it } from "vitest";

import { allOf, anyOf } from "./predicates";

describe("the screen's busy and visibility unions", () => {
  it("anyOf is true once one flag is set", () => {
    expect(anyOf(false, false, true)).toBe(true);
    expect(anyOf(false, false)).toBe(false);
  });

  it("allOf is true only when every flag is", () => {
    expect(allOf(true, true)).toBe(true);
    expect(allOf(true, false)).toBe(false);
  });

  it("reads an empty list as nothing set and nothing missing", () => {
    expect(anyOf()).toBe(false);
    expect(allOf()).toBe(true);
  });
});
