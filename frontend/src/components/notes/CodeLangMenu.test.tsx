// @vitest-environment jsdom
/** A code block's language menu is Sapling's own, and leaves no trace of itself in the note. */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { BLOCKS } from "@/lib/notes/blocks";
import { notesHtml } from "@/lib/notes/codeEditors";
import { useNoteBlocks } from "@/lib/notes/useNoteBlocks";
import { CodeLangMenu, useCodeLangMenu } from "./CodeLangMenu";

const onChange = vi.fn();
function Note({ readOnly = false }: { readOnly?: boolean }) {
  const boxRef = React.useRef<HTMLDivElement>(null);
  const menu = useCodeLangMenu({ boxRef, readOnly, onChange });
  const blocks = useNoteBlocks({
    onChange, refresh: () => {}, onCodeLang: menu.toggle, onMakeCards: () => {}, page: () => "", record: () => {},
  });
  const [html] = React.useState({ __html: BLOCKS.code("python") });
  return (
    <div ref={boxRef}>
      <div data-notes="" data-testid="note" onClick={blocks.onClick} onKeyDown={blocks.onKeyDown} dangerouslySetInnerHTML={html} />
      <CodeLangMenu menu={menu} />
    </div>
  );
}
afterEach(() => { cleanup(); onChange.mockReset(); });

const button = () => screen.getByRole("button", { name: /^Code language/ });

describe("the language menu", () => {
  it("opens on the language in use and changes it", async () => {
    render(<Note />);
    await userEvent.click(button());
    const python = await screen.findByRole("menuitemradio", { name: "Python" });
    expect(python).toHaveAttribute("aria-checked", "true");
    await waitFor(() => expect(python).toHaveFocus());
    expect(button()).toHaveAttribute("aria-expanded", "true");
    expect(notesHtml(screen.getByTestId("note")), "an open menu is not part of the note").not.toContain("aria-expanded");

    await userEvent.click(screen.getByRole("menuitemradio", { name: "Java" }));
    expect(button()).toHaveTextContent("Java");
    expect(screen.getByTestId("note").querySelector<HTMLElement>(".blk")!.dataset.lang).toBe("java");
    expect(onChange).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(button()).toHaveFocus());
    expect(button()).not.toHaveAttribute("aria-expanded");
  });

  it("works from the keyboard: Down opens it, a letter finds one, Escape closes it", async () => {
    render(<Note />);
    button().focus();
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(screen.getByRole("menuitemradio", { name: "Python" })).toHaveFocus());
    await userEvent.keyboard("r");
    await waitFor(() => expect(screen.getByRole("menuitemradio", { name: "Rust" })).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    await waitFor(() => expect(button()).toHaveFocus());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("closes when its button is pressed again, and never opens in a finalized note", async () => {
    const { rerender } = render(<Note />);
    await userEvent.click(button());
    await screen.findByRole("menu");
    await userEvent.click(button());
    expect(screen.queryByRole("menu")).toBeNull();
    rerender(<Note readOnly />);
    await userEvent.click(button());
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
