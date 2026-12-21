/**
 * The admin console's section registry: every console section has exactly one
 * card, a `?section=` value opens only a section the console draws, and a
 * page of its own keeps its own link.
 */
import { describe, expect, it } from "vitest";

import { CONSOLE_SECTIONS, SECTION_GROUPS, consoleSection, sectionHref } from "./sections";

const all = SECTION_GROUPS.flatMap((g) => g.sections);

describe("admin sections", () => {
  it("gives every console section exactly one card", () => {
    const inConsole = all.filter((s) => !s.href).map((s) => s.key).sort();
    expect(inConsole).toEqual([...CONSOLE_SECTIONS].sort());
  });

  it("has no two cards with one key, and a label and a line on each", () => {
    expect(new Set(all.map((s) => s.key)).size).toBe(all.length);
    for (const s of all) {
      expect(s.label.trim(), s.key).not.toBe("");
      expect(s.blurb.trim().endsWith("."), s.key).toBe(true);
    }
  });

  it("links a console section by its key and a page by its own path", () => {
    expect(sectionHref(all.find((s) => s.key === "journal")!)).toBe("/admin?section=journal");
    expect(sectionHref(all.find((s) => s.key === "usage")!)).toBe("/admin/analytics");
    expect(sectionHref(all.find((s) => s.key === "check-items")!)).toBe("/admin/check-items");
  });

  it("opens only a section the console draws", () => {
    expect(consoleSection("journal")?.label).toBe("Journal");
    expect(consoleSection("analytics")?.label).toBe("Overview");
    for (const param of [null, "", "nope", "usage", "check-items", "Users"]) {
      expect(consoleSection(param), String(param)).toBeNull();
    }
  });
});
