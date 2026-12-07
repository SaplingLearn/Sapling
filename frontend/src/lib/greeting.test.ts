import { describe, expect, it } from "vitest";
import { DAY_LINES, LINES, dayPart, greeting, linesAt } from "./greeting";

// 2026-12-08 is a Tuesday: no day of its own.
const tue = (h: number, m = 0) => new Date(2026, 11, 8, h, m);
const said = (d: Date, name: string | null = "Sam") => linesAt(d).map((l) => l(name));

describe("dayPart", () => {
  it("follows the student's hour", () => {
    expect(dayPart(tue(5))).toBe("early");
    expect(dayPart(tue(8))).toBe("morning");
    expect(dayPart(tue(12))).toBe("afternoon");
    expect(dayPart(tue(17))).toBe("evening");
    expect(dayPart(tue(22))).toBe("late");
    expect(dayPart(tue(0, 30))).toBe("late");
    expect(dayPart(tue(4, 59))).toBe("late");
  });
});

describe("greeting", () => {
  it("never wishes a good morning past midnight", () => {
    for (const h of [22, 23, 0, 1, 4]) {
      expect(greeting(tue(h, 30), "Sam")).not.toMatch(/morning/i);
      expect(said(tue(h, 30))).toContain(greeting(tue(h, 30), "Sam"));
    }
  });

  it("is one of the part's lines, the same all day part long", () => {
    const g = greeting(tue(9), "Sam");
    expect(said(tue(9))).toContain(g);
    expect(greeting(tue(11, 45), "Sam")).toBe(g);
  });

  it("speaks to the student by name", () => {
    const all = [...Object.values(LINES).flat(), ...DAY_LINES.flatMap((s) => s.lines)];
    for (const line of all) expect(line("Sam")).toMatch(/, Sam\??$/);
  });

  it("reads well without a name", () => {
    for (const part of Object.values(LINES)) {
      for (const line of part) expect(line(null)).not.toMatch(/,\s*[?]?$|null|undefined/);
    }
    for (const s of DAY_LINES) for (const line of s.lines) expect(line(null)).not.toMatch(/,\s*$|null/);
  });

  it("has lines of its own on Monday morning, Friday afternoon and the weekend", () => {
    expect(said(new Date(2026, 11, 7, 9))).toContain("Welcome to a new week, Sam"); // Monday
    expect(said(new Date(2026, 11, 11, 14))).toContain("You made it to Friday, Sam"); // Friday
    expect(said(new Date(2026, 11, 12, 10))).toContain("Happy Saturday, Sam");
    expect(said(new Date(2026, 11, 13, 15))).toContain("Happy Sunday, Sam");
    expect(said(new Date(2026, 11, 12, 23))).toContain("You're up late, Sam"); // a weekend night is still a night
  });
});
