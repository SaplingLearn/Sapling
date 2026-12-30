// @vitest-environment jsdom
import { fireEvent, render, renderHook, act, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LinkPopover } from "./LinkPopover";
import { useNoteLinks, type NoteLinks } from "./useNoteLinks";

function setup(html: string, readOnly = false) {
  const box = document.createElement("div");
  const ed = document.createElement("div");
  ed.innerHTML = html;
  box.append(ed);
  document.body.replaceChildren(box);
  const lastRange = { current: null as Range | null };
  const exec = vi.fn();
  const hook = renderHook(() => useNoteLinks({
    editorRef: { current: ed }, boxRef: { current: box }, editor: { exec, lastRange }, readOnly, onOpen: vi.fn(),
  }));
  const select = (node: Node, from: number, to: number) => {
    const r = document.createRange();
    r.setStart(node, from);
    r.setEnd(node, to);
    lastRange.current = r;
  };
  return { ed, exec, hook, select };
}

describe("useNoteLinks", () => {
  it("links the selected words, without the space after them", () => {
    const { ed, exec, hook, select } = setup("<p>two words here</p>");
    select(ed.querySelector("p")!.firstChild!, 4, 10);
    act(() => hook.result.current.open());
    expect(hook.result.current.panel).toMatchObject({ asksText: false, editing: false });
    act(() => { hook.result.current.apply("example.com", ""); });
    expect(exec).toHaveBeenCalledWith("createLink", "https://example.com/");
    expect(hook.result.current.panel).toBeNull();
  });

  it("with only a caret, inserts a link carrying its own text", () => {
    const { ed, exec, hook, select } = setup("<p>words</p>");
    select(ed.querySelector("p")!.firstChild!, 5, 5);
    act(() => hook.result.current.open());
    expect(hook.result.current.panel).toMatchObject({ asksText: true });
    act(() => { hook.result.current.apply("example.com", "Source"); });
    expect(exec).toHaveBeenCalledWith("insertHTML", '<a href="https://example.com/">Source</a>');
  });

  it("opens on the link the caret is in, and stays shut once finalized", () => {
    const html = '<p><a href="https://a.co/">old</a></p>';
    const live = setup(html);
    live.select(live.ed.querySelector("a")!.firstChild!, 1, 1);
    act(() => live.hook.result.current.open());
    expect(live.hook.result.current.panel).toMatchObject({ href: "https://a.co/", text: "old", editing: true });
    act(() => live.hook.result.current.remove());
    expect(live.exec).toHaveBeenCalledWith("unlink");

    const final = setup(html, true);
    act(() => final.hook.result.current.open());
    expect(final.hook.result.current.panel).toBeNull();
  });
});

describe("LinkPopover", () => {
  const links = (over: Partial<NoteLinks>) => ({
    panel: null, card: null, apply: vi.fn(() => true), close: vi.fn(), remove: vi.fn(),
    holdCard: vi.fn(), hideSoon: vi.fn(), dropCard: vi.fn(), editHovered: vi.fn(), ...over,
  }) as unknown as NoteLinks;
  const panel = { id: 1, x: 10, y: 20, href: "", text: "", asksText: true, editing: false };

  it("says when what was typed is no address, and Escape hands the caret back", () => {
    const l = links({ panel, apply: vi.fn(() => false) });
    render(<LinkPopover links={l} readOnly={false} onCopied={vi.fn()} />);
    const url = screen.getByTestId("notes-link-url");
    expect(url).toHaveFocus();
    fireEvent.change(url, { target: { value: "chapter" } });
    fireEvent.click(screen.getByTestId("notes-link-apply"));
    expect(screen.getByRole("status")).toHaveTextContent("Enter a web or email address");
    fireEvent.keyDown(url, { key: "Escape" });
    expect(l.close).toHaveBeenCalledWith(true);
  });

  it("closes on a press outside it", () => {
    const l = links({ panel });
    render(<LinkPopover links={l} readOnly={false} onCopied={vi.fn()} />);
    fireEvent.mouseDown(document.body);
    expect(l.close).toHaveBeenCalled();
  });

  it("the card offers Edit only while the notes can be edited", () => {
    const l = links({ card: { x: 0, y: 0, href: "https://a.co/x" } });
    const { rerender } = render(<LinkPopover links={l} readOnly={false} onCopied={vi.fn()} />);
    expect(screen.getByTestId("notes-link-card")).toHaveTextContent("a.co/x");
    expect(screen.getByTestId("notes-link-edit")).toBeInTheDocument();
    rerender(<LinkPopover links={l} readOnly onCopied={vi.fn()} />);
    expect(screen.queryByTestId("notes-link-edit")).toBeNull();
  });
});
