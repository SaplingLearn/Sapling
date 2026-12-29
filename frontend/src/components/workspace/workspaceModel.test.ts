import { describe, expect, it } from "vitest";

import {
  afterClose, close, hrefOf, libraryIn, mounted, move, newLibrary, open as openTab, pairOf, partnerOf, putBeside, reopen,
  resize, separate, sideOf, start, swap, tabAt, tabFor, visit, without, type Workspace,
} from "./workspaceModel";

const t = (docId: string) => tabFor(docId, "original");
/** The row, with the Library as "*". */
const ids = (w: Workspace) => w.tabs.map(x => x.docId || "*").join("");
const open = (...docs: string[]) => docs.slice(1).reduce((w, d) => visit(w, t(d)), start([], t(docs[0])));

describe("addresses", () => {
  it("names the Library, an original and its notes, both ways", () => {
    expect(tabAt("/library").view).toBe("library");
    expect(tabAt("/library/").view).toBe("library");
    for (const tab of [tabFor("a b/c", "original"), tabFor("a", "notes")]) {
      expect(tabAt(hrefOf(tab))).toEqual(tab);
    }
    expect(tabAt("/library/100%")?.docId).toBe("100%");
  });
});

describe("opening", () => {
  it("puts a new tab after the one it came from", () => {
    expect(ids(visit(visit(open("a", "b"), t("a")), t("c")))).toBe("acb");
  });

  it("puts each new Library tab last, and turns it into the document picked there", () => {
    const from = visit(open("a", "b"), t("a"));
    const w = visit(from, newLibrary(from));
    expect(ids(w)).toBe("ab*");
    const two = visit(w, newLibrary(w));
    expect(ids(two)).toBe("ab**");
    expect(ids(openTab(two, t("c")))).toBe("ab*c");
    expect(ids(openTab(w, t("c")))).toBe("abc");
    expect(openTab(w, t("c")).active).toBe(t("c").id);
    // Already open: that tab comes to the front, and the Library goes.
    expect(ids(openTab(w, t("a")))).toBe("ab");
    expect(openTab(w, t("a")).active).toBe(t("a").id);
  });

  it("takes /library to the tab named, the one in front, or the last one", () => {
    const one = visit(open("a"), libraryIn(open("a")));
    const two = visit(one, newLibrary(one));
    const [, first, second] = two.tabs;
    expect(libraryIn(two, first.id)).toBe(first);
    expect(libraryIn(two, "library:9")).toBe(second);
    expect(libraryIn(visit(two, first))).toBe(first);
    expect(libraryIn(visit(two, t("a")))).toBe(second);
  });

  it("goes to a document that is already open", () => {
    const w = visit(open("a", "b"), t("a"));
    expect(ids(w)).toBe("ab");
    expect(w.active).toBe(t("a").id);
  });

  it("opens a link beside the tabs from last time", () => {
    expect(ids(start([t("a"), t("b")], t("z")))).toBe("abz");
  });
});

describe("closing", () => {
  it("goes to the next tab, then the one before, then the Library", () => {
    const w = visit(open("a", "b", "c"), t("b"));
    expect(afterClose(w, [t("b").id])).toEqual(t("c"));
    expect(afterClose(w, [t("b").id, t("c").id])).toEqual(t("a"));
    expect(afterClose(w, w.tabs.map(x => x.id))).toBeNull();
    const none = close(w, w.tabs.map(x => x.id));
    expect(ids(none)).toBe("*");
    expect(none.active).toBe(none.tabs[0].id);
    const again = close(none, [none.active]);
    expect([ids(again), again.closed]).toEqual(["*", none.closed]);
  });

  it("leaves the front tab alone when another closes", () => {
    const w = open("a", "b", "c");
    expect(close(w, [t("a").id]).active).toBe(t("c").id);
  });

  it("brings closed tabs back where they stood, the last one first", () => {
    let w = close(open("a", "b", "c"), [t("b").id]);
    w = close(w, [t("a").id]);
    const one = reopen(w);
    expect(one.tab).toEqual(t("a"));
    expect(ids(reopen(one.next).next)).toBe("abc");
    expect(reopen(open("a")).tab).toBeNull();
  });

  it("does not bring back a tab that was opened again since", () => {
    expect(reopen(visit(close(open("a"), [t("a").id]), t("a"))).tab).toBeNull();
  });

  it("forgets the tabs of a document that is gone", () => {
    const w = without(close(open("a", "b"), [t("a").id]), ["a", "b"]);
    expect(ids(w)).toBe("*");
    expect(reopen(w).tab).toBeNull();
  });
});

describe("order", () => {
  it("moves a tab, and stops at the ends", () => {
    const w = open("a", "b", "c");
    expect(ids(move(w, t("a").id, 1))).toBe("bac");
    expect(ids(move(w, t("a").id, 9))).toBe("bca");
    expect(move(w, t("a").id, -1)).toBe(w);
  });

  it("swaps one view for the other in place, or joins the one that is open", () => {
    const notes = tabFor("b", "notes");
    const w = visit(open("a", "b", "c"), t("b"));
    expect(swap(w, t("b").id, notes)).toMatchObject({ active: notes.id });
    expect(swap(w, t("b").id, notes).tabs[1]).toEqual(notes);
    expect(swap(visit(w, notes), t("b").id, notes).tabs.filter(x => x.docId === "b")).toHaveLength(1);
  });
});

describe("two side by side", () => {
  /** The row, with each pair in brackets. */
  const row = (w: Workspace) => w.tabs.map(x => {
    const side = sideOf(w, x.id);
    const name = x.docId || "*";
    return side === "left" ? `[${name}` : side === "right" ? `${name}]` : name;
  }).join("");
  const id = (docId: string) => t(docId).id;
  /** a, b and c open, c in front, with b on its left. */
  const pair = () => putBeside(open("a", "b", "c"), id("b"), "left");

  it("puts a tab on the side it was dropped on, beside the one in front", () => {
    expect(row(pair())).toBe("a[bc]");
    expect(pair().active).toBe(id("b"));
    expect(row(putBeside(open("a", "b", "c"), id("a"), "right"))).toBe("b[ca]");
  });

  it("puts the tab in front beside the one used before it, or a Library to pick in", () => {
    const w = visit(open("a", "b", "c"), t("a"));
    expect(row(putBeside(w, id("a"), "right"))).toBe("b[ca]");
    expect(row(putBeside(open("a"), id("a"), "right"))).toBe("[*a]");
  });

  it("takes the place of the tab on that side of a pair, or changes sides in its own", () => {
    expect(row(putBeside(pair(), id("a"), "left"))).toBe("b[ac]");
    expect(row(putBeside(pair(), id("a"), "right"))).toBe("[ba]c");
    expect(row(putBeside(pair(), id("b"), "right"))).toBe("a[cb]");
    expect(row(putBeside(pair(), id("b"), "left"))).toBe("a[bc]");
    expect(row(putBeside(pair(), id("c"), "left"))).toBe("a[cb]");
  });

  it("changes sides when one is moved past the other, and parts when it is moved away", () => {
    expect(row(move(pair(), id("b"), 2))).toBe("a[cb]");
    expect(row(move(pair(), id("c"), 0))).toBe("cab");
    expect(row(separate(pair(), id("c")))).toBe("abc");
  });

  it("lets nothing come between the two", () => {
    expect(row(move(pair(), id("a"), 1))).toBe("[bc]a");
    const w = move(pair(), id("a"), 2);
    expect(row(move(w, id("a"), 1))).toBe("a[bc]");
    expect(row(visit(pair(), t("z")))).toBe("a[bc]z");
    // Closed where the pair has been made since.
    const closed = close(open("a", "b", "c"), [id("b")]);
    expect(row(reopen(putBeside(closed, id("a"), "left")).next)).toBe("[ac]b");
  });

  it("goes to the other when one closes, and shows it alone", () => {
    const w = close(visit(visit(pair(), t("d")), t("c")), [id("c")]);
    expect([row(w), w.active]).toEqual(["abd", id("b")]);
  });

  it("keeps the pair when a document is picked in a Library beside another", () => {
    const from = visit(open("a", "b"), t("a"));
    const w = putBeside(visit(from, newLibrary(from)), "library:1", "left");
    expect(row(w)).toBe("[*a]b");
    expect(row(openTab(w, t("z")))).toBe("[za]b");
    // Open elsewhere: it comes here. Open right beside: the Library stays.
    expect(row(openTab(w, t("b")))).toBe("[ba]");
    const there = openTab(w, t("a"));
    expect([row(there), there.active]).toEqual(["[*a]b", id("a")]);
  });

  it("keeps the width, and both pages", () => {
    const w = resize(pair(), id("c"), 0.7);
    expect(pairOf(w, id("b"))?.share).toBe(0.7);
    expect(pairOf(putBeside(w, id("a"), "left"), id("a"))?.share).toBe(0.7);
    const more = ["d", "e", "f", "g", "h"].reduce((x, d) => visit(x, t(d)), w);
    expect(mounted(visit(more, t("b")), () => false).map(x => x.docId)).toContain("c");
    expect(partnerOf(w, id("a"))).toBeNull();
  });
});

describe("what stays in the page", () => {
  it("is the front tab and the last four, plus any that are busy", () => {
    const w = open("a", "b", "c", "d", "e", "f", "g");
    expect(mounted(w, () => false).map(x => x.docId).join("")).toBe("cdefg");
    expect(mounted(w, id => id === t("a").id).map(x => x.docId).join("")).toBe("acdefg");
  });

  it("does not change places when the tabs do", () => {
    const w = open("a", "b", "c");
    expect(mounted(move(w, t("a").id, 2), () => false)).toEqual(mounted(w, () => false));
  });
});
