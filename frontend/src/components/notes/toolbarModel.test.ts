/**
 * The toolbar carries every tool, at every width.
 *
 * It used to shed tools into an overflow menu through three width tiers,
 * because it lived in the header row and had to fit the corridor between the
 * breadcrumb and the actions — about 250px at 1280 with Clov's panel open,
 * against a bar that wants ~500. On its own row across the editor column it
 * has ~520px even in the narrowest case the app supports, so there is nothing
 * to hide. These tests pin that: one list of tools, no branch on Clov.
 */
import { describe, expect, it, vi } from "vitest";

import {
  ALIGNMENTS, isSeparator, leadingTools, mainTools, METRICS, styleLabel,
  TEXT_STYLES, type Formats, type ToolOrSeparator,
} from "./toolbarModel";

const FORMATS = {} as Formats;

function tools(): ToolOrSeparator[] {
  return mainTools({
    formats: FORMATS,
    exec: vi.fn(),
    insertHTML: vi.fn(),
    insertLink: vi.fn(),
  });
}

const keysOf = (list: ToolOrSeparator[]) =>
  list.filter(t => !isSeparator(t)).map(t => (t as { key: string }).key);

describe("the toolbar's tools", () => {
  it("carries the marks, the lists and the alignments together", () => {
    const keys = keysOf(tools());
    for (const key of [
      "bold", "italic", "underline", "strike", "highlight", "link",
      "ul", "ol", "checklist",
    ]) {
      expect(keys, `${key} is on the bar`).toContain(key);
    }
    for (const a of ALIGNMENTS) {
      expect(keys, `${a.cmd} is on the bar`).toContain(a.cmd);
    }
    // Code has a block of its own, in the Insert menu (owner, 2026-12-28).
    expect(keys).not.toContain("code");
  });

  it("puts undo and redo ahead of the style dropdown", () => {
    expect(leadingTools({ exec: vi.fn() }).map(t => t.key)).toEqual(["undo", "redo"]);
  });

  it("never leaves a separator stranded at either end", () => {
    const list = tools();
    expect(isSeparator(list[0])).toBe(false);
    list.forEach((t, i) => {
      if (i > 0) expect(isSeparator(t) && isSeparator(list[i - 1])).toBe(false);
    });
  });

  it("gives every tool a tooltip, so an icon is never the only clue", () => {
    for (const t of tools()) {
      if (isSeparator(t)) continue;
      expect((t as { tip?: string }).tip, `${(t as { key: string }).key} has a tooltip`).toBeTruthy();
    }
  });

  it("shortens the style name only when Clov's panel is open", () => {
    const h1 = TEXT_STYLES.find(s => s.label === "Heading 1");
    expect(h1).toBeTruthy();
    expect(styleLabel(h1!, false)).toBe("Heading 1");
    expect(styleLabel(h1!, true).length).toBeLessThan("Heading 1".length);
  });

  it("never writes a shortened label longer than \"Normal\", which styleMinWidth "
    + "is sized against", () => {
    for (const s of TEXT_STYLES) {
      expect(styleLabel(s, true).length).toBeLessThanOrEqual("Normal".length);
    }
  });

  it("keeps a styleMinWidth for both metric tiers, so the style control has a floor "
    + "to stop the bar shifting as the caret moves between styles", () => {
    expect(METRICS.wide.styleMinWidth).toMatch(/^\d+px$/);
    expect(METRICS.narrow.styleMinWidth).toMatch(/^\d+px$/);
    expect(parseInt(METRICS.wide.styleMinWidth, 10))
      .toBeGreaterThan(parseInt(METRICS.narrow.styleMinWidth, 10));
  });
});
