import { describe, expect, it } from "vitest";

import {
  afterClose, close, hrefOf, libraryIn, mounted, move, newLibrary, open as openTab, reopen, start, swap, tabAt, tabFor, visit,
  without, type Workspace,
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
