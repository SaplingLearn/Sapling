// @vitest-environment jsdom
/**
 * The style control's inert state: a block style only ever applies to a
 * highlighted selection or to an empty line (see `useNoteEditor.formatBlock`),
 * and with neither the control must say so rather than failing silently.
 *
 * These drive `NotesToolbar` directly with controlled `formats`/`canApplyStyle`
 * props, rather than through a real contenteditable selection, because the
 * label's "what style is the caret in" reporting depends on
 * `document.queryCommandValue`, which jsdom does not implement (CLAUDE.md).
 * Feeding `formats.block` directly pins the label and the inert styling
 * without that dependency; `Notes.test.tsx` covers the decision itself
 * (whether `formatBlock` runs, including the empty-line case) against a real
 * Selection/Range.
 */
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { NotesToolbar } from "./NotesToolbar";
import { NO_FORMATS, type Formats } from "./toolbarModel";

function renderToolbar(overrides: {
  formats?: Partial<Formats>;
  canApplyStyle?: boolean;
  menu?: "style" | "insert" | null;
  onMenu?: (m: "style" | "insert" | null) => void;
  setBlockStyle?: (block: string) => void;
} = {}) {
  const onMenu = overrides.onMenu ?? vi.fn();
  const setBlockStyle = overrides.setBlockStyle ?? vi.fn();
  const barRef = React.createRef<HTMLDivElement>();
  render(
    <NotesToolbar
      formats={{ ...NO_FORMATS, ...overrides.formats }}
      canApplyStyle={overrides.canApplyStyle ?? false}
      clovOpen={false}
      barRef={barRef}
      menu={overrides.menu ?? null}
      onMenu={onMenu}
      menuClosing={false}
      exec={vi.fn()}
      insertHTML={vi.fn()}
      insertCode={vi.fn()}
      insertLink={vi.fn()}
      insertEquation={vi.fn()}
      insertBlock={vi.fn()}
      insertGraph={vi.fn()}
      setBlockStyle={setBlockStyle}
    />,
  );
  return { onMenu, setBlockStyle };
}

describe("NotesToolbar: the style control", () => {
  it("is inert with nothing highlighted and no empty line, and says so", () => {
    const { onMenu } = renderToolbar({ canApplyStyle: false });
    const trigger = screen.getByTestId("notes-style-trigger");

    expect(trigger).toHaveAttribute("aria-disabled", "true");
    expect(trigger.title).toBe(
      "Select text, or place the caret on an empty line, to change its style",
    );

    fireEvent.mouseDown(trigger);
    expect(onMenu).not.toHaveBeenCalled();
  });

  it("still names the caret's own style while inert", () => {
    renderToolbar({ canApplyStyle: false, formats: { block: "h2" } });
    expect(screen.getByTestId("notes-style-trigger").textContent).toContain("Heading 2");
  });

  it("opens normally once something is highlighted", () => {
    const { onMenu } = renderToolbar({ canApplyStyle: true });
    const trigger = screen.getByTestId("notes-style-trigger");

    expect(trigger).toHaveAttribute("aria-disabled", "false");
    expect(trigger.title).toBe("Text style");

    fireEvent.mouseDown(trigger);
    expect(onMenu).toHaveBeenCalledWith("style");
  });

  it("applies a pick through setBlockStyle and closes the menu", () => {
    const { onMenu, setBlockStyle } = renderToolbar({ canApplyStyle: true, menu: "style" });
    fireEvent.mouseDown(screen.getByRole("option", { name: "Heading 1" }));

    expect(setBlockStyle).toHaveBeenCalledWith("<h1>");
    expect(onMenu).toHaveBeenCalledWith(null);
  });
});
