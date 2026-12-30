// @vitest-environment jsdom
/** "Generate from notes": the Study generator's cards, put in the deck that asked. */
import React from "react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ importGenerate: vi.fn() }));

import { importGenerate } from "@/lib/api";
import { BLOCKS } from "@/lib/notes/blocks";
import { DECK } from "@/lib/notes/decks";
import { useDeckMaker } from "./useDeckMaker";

const flash = vi.fn();
const record = vi.fn();
let ed: HTMLElement;
let deck: HTMLElement;

function maker(readOnly = false) {
  const editorRef = { current: ed } as React.RefObject<HTMLElement>;
  return renderHook(props => useDeckMaker({
    editorRef, userId: "u1", flash, record, page: () => "", refresh: () => {}, ...props,
  }), { initialProps: { readOnly } });
}
const fronts = () => [...ed.querySelectorAll(".fc-front")].map(f => f.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = "";
  ed = document.createElement("div");
  ed.innerHTML = `<p>Matrices have determinants.</p>${BLOCKS.card()}`;
  // jsdom has no innerText.
  Object.defineProperty(ed, "innerText", { get: () => ed.querySelector("p")!.textContent });
  document.body.append(ed);
  deck = ed.querySelector<HTMLElement>(DECK)!;
});

describe("generating cards from a note", () => {
  it("asks Study's generator about the note's own words, and takes one Undo", async () => {
    vi.mocked(importGenerate).mockResolvedValue({ cards: [{ front: "Q", back: "A" }] });
    const { result } = maker();
    await act(() => result.current.make(deck));
    expect(importGenerate).toHaveBeenCalledWith("u1", {
      source: "paste", text: "Matrices have determinants.", count: 10, difficulty: "recall",
    });
    expect(fronts()).toEqual(["Q"]);
    expect(record).toHaveBeenCalledTimes(1);
    expect(flash).toHaveBeenCalledWith("Added 1 card");
  });

  it("asks once while it waits, and says so when it fails", async () => {
    let fail: (e: Error) => void = () => {};
    vi.mocked(importGenerate).mockReturnValue(new Promise((_, no) => { fail = no; }));
    const { result } = maker();
    let first: Promise<void>;
    act(() => { first = result.current.make(deck); void result.current.make(deck); });
    expect(importGenerate).toHaveBeenCalledTimes(1);
    expect(deck.textContent).toContain("Generating…");
    await act(async () => { fail(new Error("boom")); await first; });
    expect(deck.dataset.busy).toBeUndefined();
    expect(flash).toHaveBeenCalledTimes(1);
    expect(fronts()).toEqual([""]);
  });

  it("leaves a note alone that was finalized while it waited", async () => {
    let answer: (r: { cards: { front: string; back: string }[] }) => void = () => {};
    vi.mocked(importGenerate).mockReturnValue(new Promise(ok => { answer = ok; }));
    const { result, rerender } = maker();
    let going: Promise<void>;
    act(() => { going = result.current.make(deck); });
    rerender({ readOnly: true });
    await act(async () => { answer({ cards: [{ front: "Q", back: "A" }] }); await going; });
    expect(fronts()).toEqual([""]);
    expect(record).not.toHaveBeenCalled();
  });

  it("wants some notes first", async () => {
    ed.querySelector("p")!.textContent = " ";
    const { result } = maker();
    await act(() => result.current.make(deck));
    expect(importGenerate).not.toHaveBeenCalled();
    expect(flash).toHaveBeenCalledWith("Write some notes first, then make cards from them");
  });
});
