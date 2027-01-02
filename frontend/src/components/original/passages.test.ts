// @vitest-environment jsdom
/** Words of an original: finding them, and taking them into the notes. */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/notesApi", () => ({ getDocumentNotes: vi.fn(), saveDocumentNotes: vi.fn() }));
import { getDocumentNotes, saveDocumentNotes } from "@/lib/notesApi";
import type { DocumentNotes } from "@/lib/types";

import { addPassage, withPage } from "./addPassage";
import { holderOf, showInText } from "./showInText";
import { triesFor } from "./useShowWords";

const stored = (over: Partial<DocumentNotes>) => vi.mocked(getDocumentNotes).mockResolvedValue({
  document_id: "d1", user_id: "u1", title: "T", content: "<p>Mine</p>", final: false, exists: true,
  created_at: "a", updated_at: "v7", ...over,
});
beforeEach(() => vi.mocked(saveDocumentNotes).mockReset());

describe("a passage into notes that are not open", () => {
  it("goes at the end, over the version it was read at", async () => {
    stored({});
    expect(await addPassage("d1", "u1", "x < y (p. 7)")).toBe("ready");
    expect(saveDocumentNotes).toHaveBeenCalledWith("d1", "u1", {
      content: "<p>Mine</p><blockquote>x &lt; y (p. 7)</blockquote>", base_version: "v7",
    });
  });

  it("starts notes with only itself when there are none", async () => {
    stored({ exists: false, content: "<p>ignored</p>" });
    await addPassage("d1", "u1", "Words");
    expect(saveDocumentNotes).toHaveBeenCalledWith("d1", "u1", { content: "<blockquote>Words</blockquote>", base_version: null });
  });

  it("never changes finalized notes, and leaves unfinished ones unfinished", async () => {
    stored({ final: true });
    expect(await addPassage("d1", "u1", "Words")).toBe("final");
    expect(saveDocumentNotes).not.toHaveBeenCalled();
    stored({ unfinished: true });
    expect(await addPassage("d1", "u1", "Words")).toBe("unfinished");
  });

  it("is one line, whole words, with its page", () => {
    expect(withPage("the photo-\nsynthesis\n  lab, well-known", 7)).toBe("the photosynthesis lab, well-known (p. 7)");
  });
});

describe("where the words are", () => {
  it("is the smallest part of a text that holds them, whatever its layout", () => {
    const root = document.createElement("div");
    root.innerHTML = "<div><p id='a'>Something else.</p><p id='b'>Late <b>work</b> loses\n10&nbsp;percent, a day.</p></div>";
    expect(holderOf(root, "late work loses 10 percent a day")?.id).toBe("b");
    expect(holderOf(root, "never said")).toBeNull();
    expect(holderOf(root, " … ")).toBeNull();
  });

  it("is shown once the text is drawn, and said to be missing when it never is", () => {
    vi.useFakeTimers();
    const root = document.body.appendChild(document.createElement("div"));
    const seen = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element) { seen(this.id); };
    const missing = vi.fn();
    showInText(root, "one two three four five six seven", missing);
    root.innerHTML = "<p id='a'>One two three four five.</p><p id='b'>Six seven.</p>";
    vi.advanceTimersByTime(200);
    expect(seen).toHaveBeenCalledExactlyOnceWith("a");
    vi.advanceTimersByTime(10_000);
    expect(root.querySelector(".bg-highlight")).toBeNull();
    expect(missing).not.toHaveBeenCalled();
    showInText(root, "never said", missing);
    vi.advanceTimersByTime(10_000);
    expect(missing).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it("is looked for in a PDF by either end when the whole is not found", () => {
    expect(triesFor("late work loses ten")).toEqual(["late work loses ten"]);
    expect(triesFor("one two three four five six seven eight nine")).toEqual([
      "one two three four five six seven eight nine", "one two three four five", "five six seven eight nine",
    ]);
  });
});
