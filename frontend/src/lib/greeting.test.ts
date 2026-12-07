import { describe, expect, it } from "vitest";
import { greeting, greetingPrefix } from "./greeting";

const at = (h: number, m = 0) => new Date(2026, 11, 7, h, m);

describe("greetingPrefix", () => {
  it("follows the student's hour", () => {
    expect(greetingPrefix(at(5))).toBe("Good morning");
    expect(greetingPrefix(at(11, 59))).toBe("Good morning");
    expect(greetingPrefix(at(12))).toBe("Good afternoon");
    expect(greetingPrefix(at(16, 59))).toBe("Good afternoon");
    expect(greetingPrefix(at(17))).toBe("Good evening");
    expect(greetingPrefix(at(21, 59))).toBe("Good evening");
  });

  it("never wishes a good morning past midnight", () => {
    for (const h of [22, 23, 0, 1, 4]) expect(greetingPrefix(at(h, 30))).toBe("Up late");
  });
});

describe("greeting", () => {
  it("adds the name when there is one", () => {
    expect(greeting(at(9), "Sam")).toBe("Good morning, Sam");
    expect(greeting(at(9), null)).toBe("Good morning");
  });
});
