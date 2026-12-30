// @vitest-environment jsdom
/** Clov's suggestions over the notes: never part of them until accepted. */
import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Suggestions } from "./Suggestions";
import { useSuggestions, type SuggestionsState } from "./useSuggestions";

const HTML = "<p>One is here</p><p>Two is here</p>";
const record = vi.fn();
const flash = vi.fn();
const now: { state: SuggestionsState | null } = { state: null };

const Editor = React.memo(function Editor({ at }: { at: React.RefObject<HTMLDivElement | null> }) {
  return <div ref={at} data-notes="" tabIndex={-1} data-testid="editor" dangerouslySetInnerHTML={{ __html: HTML }} />;
});

function Page({ readOnly = false }: { readOnly?: boolean }) {
  const [editorRef, boxRef] = [React.useRef<HTMLDivElement>(null), React.useRef<HTMLDivElement>(null)];
  const state = useSuggestions({ editorRef, boxRef, readOnly, page: () => editorRef.current!.innerHTML, record, flash });
  React.useEffect(() => { now.state = state; });
  return <div ref={boxRef}><Editor at={editorRef} /><Suggestions state={state} /></div>;
}

const editor = () => screen.getByTestId("editor");
const cards = () => screen.queryAllByTestId("notes-suggestion");
const suggest = (...edits: [string, string][]) => act(async () => {
  now.state!.suggest(edits.map(([old, words]) => ({ old, new: words, add: false })));
});

beforeEach(() => {
  [record, flash].forEach(fn => fn.mockReset());
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe("useSuggestions", () => {
  it("leaves the notes as they are until one is accepted", async () => {
    render(<Page />);
    await suggest(["One is here", "One is there"], ["Two is here", "Two is there"]);
    expect(cards()).toHaveLength(2);
    expect(editor().innerHTML).toBe(HTML);
    fireEvent.click(within(cards()[0]).getByText("Accept"));
    expect(editor().textContent).toBe("One is thereTwo is here");
    expect(record).toHaveBeenCalledExactlyOnceWith(HTML, expect.any(Function), expect.any(Function));
    // The keyboard goes on to the next.
    expect(within(cards()[0]).getByText("Accept")).toHaveFocus();
    fireEvent.click(within(cards()[0]).getByText("Reject"));
    expect(cards()).toHaveLength(0);
    expect(editor().textContent).toBe("One is thereTwo is here");
    expect(editor()).toHaveFocus();
  });

  it("accepts all of them as one step", async () => {
    render(<Page />);
    await suggest(["One is here", "1"], ["Two is here", "2"]);
    act(() => now.state!.settle(true));
    expect(editor().textContent).toBe("12");
    expect(record).toHaveBeenCalledTimes(1);
    record.mock.calls[0][1]();
    expect(editor().innerHTML).toBe(HTML);
    record.mock.calls[0][2]();
    expect(editor().textContent).toBe("12");
  });

  it("says when the student has changed the line, and when there is no such line", async () => {
    render(<Page />);
    await suggest(["One is here", "1"], ["Nowhere", "2"]);
    expect(cards()).toHaveLength(1);
    expect(flash).toHaveBeenCalledWith("One change could not be placed in your notes");
    await act(async () => { editor().children[0].textContent = "My own words"; });
    expect(cards()[0]).toHaveTextContent("You changed this line");
    expect(within(cards()[0]).queryByText("Accept")).toBeNull();
    fireEvent.click(within(cards()[0]).getByText("Dismiss"));
    expect(editor().textContent).toBe("My own wordsTwo is here");
  });

  it("goes when the notes can no longer be changed", async () => {
    const view = render(<Page />);
    await suggest(["One is here", "1"]);
    view.rerender(<Page readOnly />);
    expect(cards()).toHaveLength(0);
    await suggest(["One is here", "1"]);
    expect(cards()).toHaveLength(0);
    expect(editor().hasAttribute("data-suggested")).toBe(false);
  });
});
