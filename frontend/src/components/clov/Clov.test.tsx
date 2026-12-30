// @vitest-environment jsdom
/** Clov over the Library's pages: what it reads, where an answer goes, and when
 *  it makes room. */
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ phone: false }));
vi.mock("@/lib/clovApi", async original => ({
  ...(await original<typeof import("@/lib/clovApi")>()), askClov: vi.fn(),
}));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1" }) }));
vi.mock("@/lib/useIsMobile", () => ({ useIsMobile: () => env.phone }));

import { askClov } from "@/lib/clovApi";
import type { CrisisSupport } from "@/lib/crisisSupport";
import crisisFixture from "@/test-utils/crisisSupport.json";

import { Clov } from "./Clov";
import { aboutLine } from "./ClovBubble";
import { ClovDesk, useClovPage, type ClovAsk } from "./clovDesk";
import type { ClovTab } from "./useClovSources";

const ask = vi.mocked(askClov);
const CARD = crisisFixture as CrisisSupport;
const tab = (docId: string, view: ClovTab["view"], name = `Doc ${docId}`): ClovTab => ({ id: `${view}:${docId}`, docId, view, name });
const ORIGINAL = tab("a", "original");
const NOTES = tab("a", "notes");

const insert = vi.fn();
const from = { ask: (_: ClovAsk) => {} };
function NotesPage({ of }: { of: ClovTab }) {
  const askClovAbout = useClovPage({ ...of, text: () => "typed just now", insert });
  React.useEffect(() => { from.ask = askClovAbout; }, [askClovAbout]);
  return <div data-testid="page"><textarea aria-label="editor" /></div>;
}

function open(tabs: ClovTab[] = [ORIGINAL, NOTES], screenIds = tabs.map(t => t.id)) {
  const ui = (list: ClovTab[], ids: string[]) => (
    <ClovDesk>
      {list.filter(t => t.view === "notes").map(t => <NotesPage key={t.id} of={t} />)}
      <Clov tabs={list} screen={ids} />
    </ClovDesk>
  );
  const view = render(ui(tabs, screenIds));
  return (list: ClovTab[], ids: string[]) => view.rerender(ui(list, ids));
}

const button = () => screen.getByTestId("clov-button");
const reads = () => within(screen.getByRole("list", { name: "Clov reads" })).getAllByRole("listitem").map(li => li.textContent);
const input = () => screen.getByTestId("clov-input");
const thread = () => screen.queryByTestId("clov-thread");
async function send(text: string) {
  if (!thread()) fireEvent.click(button());
  const before = ask.mock.calls.length;
  fireEvent.change(input(), { target: { value: text } });
  fireEvent.click(screen.getByTestId("clov-send"));
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(before + 1));
  await act(async () => {});
  return ask.mock.calls[before][1];
}

beforeEach(() => {
  env.phone = false;
  insert.mockReset();
  ask.mockReset().mockResolvedValue({ reply: "Row swaps flip the sign." });
});
afterEach(cleanup);

describe("what Clov reads", () => {
  it("reads the original and its notes together, the notes as they are typed", async () => {
    open([ORIGINAL, NOTES], [NOTES.id, ORIGINAL.id]);
    expect(thread()).toBeNull();
    fireEvent.click(button());
    expect(reads()).toEqual(["Notes: Doc a", "Doc a"]);
    expect(screen.getByText("Ask me about Doc a and your notes on it.")).toBeTruthy();

    fireEvent.click(screen.getByText("What's missing from my notes?"));
    await screen.findByTestId("clov-answer");
    expect(ask).toHaveBeenCalledWith("u1", {
      message: "What's missing from my notes?", quote: null, history: [],
      sources: [
        { document_id: "a", view: "notes", notes: "typed just now" },
        { document_id: "a", view: "original", notes: null },
      ],
    });
  });

  it("leaves one out, and adds one that is open behind", async () => {
    const B = tab("b", "original");
    open([ORIGINAL, NOTES, B], [ORIGINAL.id, NOTES.id]);
    fireEvent.click(button());
    fireEvent.click(screen.getByLabelText("Leave out Notes: Doc a"));
    expect(reads()).toEqual(["Doc a"]);
    fireEvent.keyDown(screen.getByTestId("clov-add"), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Doc b" }));
    expect(reads()).toEqual(["Doc a", "Doc b"]);
    expect((await send("Compare them")).sources.map(s => s.document_id)).toEqual(["a", "b"]);
  });

  it("follows the student, says when the subject changed, and reads the list with nothing open", async () => {
    const B = tab("b", "original");
    const show = open([ORIGINAL, B], [ORIGINAL.id]);
    await send("one");
    await send("two");
    expect(screen.getAllByText("About Doc a")).toHaveLength(1);
    show([ORIGINAL, B], [B.id]);
    await send("three");
    expect(screen.getByText("About Doc b")).toBeTruthy();
    show([ORIGINAL, B], []);
    expect(reads()).toEqual(["Your Library"]);
    expect((await send("four")).sources).toEqual([]);
  });

  it("reads one left out again once it has been off the screen", () => {
    const show = open([ORIGINAL], [ORIGINAL.id]);
    fireEvent.click(button());
    fireEvent.click(screen.getByLabelText("Leave out Doc a"));
    expect(reads()).toEqual(["Your Library"]);
    show([ORIGINAL], []);
    show([ORIGINAL], [ORIGINAL.id]);
    expect(reads()).toEqual(["Doc a"]);
  });

  it("names what it reads in words", () => {
    expect(aboutLine([NOTES])).toBe("your notes on Doc a");
    expect(aboutLine([NOTES, ORIGINAL, tab("b", "notes")])).toBe("Doc a and your notes on it and your notes on Doc b");
  });
});

describe("where an answer goes", () => {
  it("goes into the notes on the page, though the original is in front", async () => {
    open([ORIGINAL, NOTES], [ORIGINAL.id, NOTES.id]);
    await send("Why?");
    fireEvent.click(screen.getByText("Add to Notes"));
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ text: "Row swaps flip the sign." }));
  });

  it("is only to copy when no notes are on the page", async () => {
    open([ORIGINAL], [ORIGINAL.id]);
    await send("Why?");
    expect(screen.getByText("Copy")).toBeTruthy();
    expect(screen.queryByText("Add to Notes")).toBeNull();
  });

  it("takes the place of the passage that was to be improved", async () => {
    open();
    act(() => from.ask({ quote: "a passage", message: "Improve it.", rewrite: true }));
    fireEvent.click(await screen.findByText("Replace Selection"));
    expect(ask.mock.calls[0][1]).toMatchObject({ quote: "a passage", message: "Improve it." });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ rewriteOn: NOTES.id }));
  });

  it("holds a passage until the question is written", async () => {
    open();
    act(() => from.ask({ quote: "a passage" }));
    expect(ask).not.toHaveBeenCalled();
    expect(input()).toHaveFocus();
    expect((await send("What is this?")).quote).toBe("a passage");
    expect((await send("And now?")).quote).toBeNull();
  });
});

describe("making room", () => {
  const editor = () => screen.getByLabelText("editor");

  it("leaves the latest answer showing while the student types, and opens again from it", async () => {
    open();
    await send("Why?");
    editor().focus();
    fireEvent.input(editor(), { target: { value: "x" } });
    expect(thread()).toBeNull();
    fireEvent.click(within(screen.getByTestId("clov-peek")).getByRole("button", { name: /Show the conversation/ }));
    expect(thread()).toBeTruthy();
    expect(input()).toHaveFocus();
  });

  it("goes to its button when there is nothing to leave showing", () => {
    open();
    fireEvent.click(button());
    fireEvent.input(editor(), { target: { value: "x" } });
    expect(thread()).toBeNull();
    expect(screen.queryByTestId("clov-peek")).toBeNull();
  });

  it("gives way to the student's own scrolling only, and not to a question half written", () => {
    open();
    fireEvent.click(button());
    const page = screen.getByTestId("page");
    fireEvent.scroll(page);
    expect(thread(), "the page scrolled itself").toBeTruthy();
    fireEvent.change(input(), { target: { value: "half a" } });
    fireEvent.wheel(page);
    fireEvent.scroll(page);
    expect(thread(), "a question is half written").toBeTruthy();
    fireEvent.change(input(), { target: { value: "" } });
    fireEvent.wheel(page);
    fireEvent.scroll(page);
    expect(thread()).toBeNull();
  });

  it("shows an answer that comes while it is out of the way", async () => {
    let answer: (r: { reply: string }) => void = () => {};
    ask.mockReturnValue(new Promise(done => { answer = done; }));
    open();
    await send("Why?");
    fireEvent.input(editor(), { target: { value: "x" } });
    expect(screen.getByLabelText("Clov is thinking")).toBeTruthy();
    await act(async () => answer({ reply: "Because." }));
    expect(screen.getByTestId("clov-peek").textContent).toContain("Because.");
    expect(thread()).toBeNull();
    fireEvent.click(screen.getByLabelText("Hide this answer"));
    expect(screen.queryByTestId("clov-peek")).toBeNull();
  });

  it("opens, comes back and leaves by the keyboard, to where the student was", () => {
    open();
    const altC = () => fireEvent.keyDown(document.activeElement ?? document.body, { code: "KeyC", key: "ç", altKey: true });
    editor().focus();
    altC();
    expect(input()).toHaveFocus();
    editor().focus();
    altC();
    expect(input()).toHaveFocus();
    fireEvent.keyDown(input(), { key: "Escape" });
    expect(thread()).toBeNull();
    expect(editor()).toHaveFocus();
  });
});

describe("Sapling's own answers", () => {
  it("shows a support card in full, keeps it there, and leaves that turn out of the next one", async () => {
    ask.mockResolvedValueOnce({ reply: "the card as text", crisis_support: CARD });
    open();
    await send("something hard");
    expect(await screen.findByTestId("crisis-support-card")).toBeTruthy();
    expect(screen.queryByText("the card as text")).toBeNull();
    expect(screen.queryByText("Add to Notes")).toBeNull();
    fireEvent.input(screen.getByLabelText("editor"), { target: { value: "x" } });
    expect(screen.getByTestId("crisis-support-card")).toBeTruthy();
    expect((await send("What is a minor?")).history).toEqual([]);
  });

  it("shows the card beside a reply, and with an error", async () => {
    ask.mockResolvedValueOnce({ reply: "Row swaps flip the sign.", crisis_support: CARD, crisis_support_alongside: true });
    open();
    await send("Why?");
    expect(screen.getByTestId("crisis-support-card")).toBeTruthy();
    expect(within(screen.getByTestId("clov-answer")).getByText("Row swaps flip the sign.")).toBeTruthy();
    expect(screen.getByText("Add to Notes")).toBeTruthy();

    ask.mockRejectedValueOnce(Object.assign(new Error("429"), { body: { crisis_support: CARD } }));
    await send("And?");
    expect(screen.getAllByTestId("crisis-support-card")).toHaveLength(2);
    expect(within(screen.getAllByTestId("clov-answer")[1]).getByText(/couldn't answer that just now/i)).toBeTruthy();
  });

  it("does not let one refused question refuse the ones after it", async () => {
    ask.mockResolvedValueOnce({ reply: "That's one of your open learning checks.", integrity: "refused" });
    open();
    await send("a pasted check");
    expect(screen.getByTestId("clov-answer").textContent).toContain("open learning checks");
    expect(screen.queryByText("Add to Notes")).toBeNull();
    expect((await send("What is a minor?")).history).toEqual([]);
  });
});

it("starts over, and an answer on its way to the old chat never lands in the new one", async () => {
  let answer: (r: { reply: string }) => void = () => {};
  open();
  await send("one");
  ask.mockReturnValueOnce(new Promise(done => { answer = done; }));
  await send("two");
  fireEvent.click(screen.getByText("New Chat"));
  await act(async () => answer({ reply: "Too late." }));
  expect(screen.queryByTestId("clov-answer")).toBeNull();
  expect((await send("three")).history).toEqual([]);
});

it("sends nothing for an empty box", () => {
  open();
  fireEvent.click(button());
  fireEvent.click(screen.getByTestId("clov-send"));
  expect(ask).not.toHaveBeenCalled();
});

it("is a sheet over the whole page on a phone", async () => {
  env.phone = true;
  open();
  fireEvent.click(button());
  const sheet = await screen.findByRole("dialog", { name: "Ask Clov" });
  fireEvent.change(within(sheet).getByTestId("clov-input"), { target: { value: "Why?" } });
  fireEvent.click(within(sheet).getByTestId("clov-send"));
  expect(await within(sheet).findByTestId("clov-answer")).toBeTruthy();
});
