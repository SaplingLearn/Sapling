import { describe, expect, it } from "vitest";

import {
  close, hrefOf, libraryIn, merge, mounted, move, moveInOne, newLibrary, open as openTab, reopen, split, start, swap,
  tabAt, tabFor, visit, without, type Workspace,
} from "./workspaceModel";

const t = (docId: string) => tabFor(docId, "original");
/** The row, with the Library as "*". */
const ids = (w: Workspace) => w.tabs.map(x => x.docId || "*").join("");
const open = (...docs: string[]) => docs.reduce((w, d) => visit(w, t(d)), start([]));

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

  it("never has the same notes in two windows", () => {
    const notes = tabFor("a", "notes");
    const library = newLibrary(start([]));
    // The notes in the left window, on its page or behind "b"; a Library in the right one.
    for (const active of [notes.id, t("b").id]) {
      const two = start([
        { id: 1, col: 0, tabs: [notes, t("b")], active },
        { id: 2, col: 1, tabs: [library], active: library.id },
      ]);
      const right = visit(two, library);
      for (const w of [openTab(right, notes), visit(right, notes), swap(right, library.id, notes)]) {
        expect(w.tabs.filter(x => x.id === notes.id)).toHaveLength(1);
        expect(w.active).toBe(notes.id);
      }
    }
  });

  it("opens a link beside the tabs from last time", () => {
    const before = start([{ id: 1, col: 0, tabs: [t("a"), t("b")], active: t("a").id }]);
    expect(ids(visit(before, t("z")))).toBe("azb");
  });
});

describe("closing", () => {
  it("goes to the next tab, then the one before, then the Library", () => {
    const w = visit(open("a", "b", "c"), t("b"));
    expect(close(w, [t("b").id]).active).toBe(t("c").id);
    expect(close(w, [t("b").id, t("c").id]).active).toBe(t("a").id);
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

describe("windows", () => {
  const id = (docId: string) => t(docId).id;
  /** Each window's row; the tab on its page in brackets, the front window's in both. */
  const row = (w: Workspace, i: number) => w.windows[i].tabs.map(x => {
    const name = x.docId || "*";
    if (x.id !== w.windows[i].active) return name;
    return i === w.front ? `[[${name}]]` : `[${name}]`;
  }).join("");
  /** Columns apart by |, the windows of one by /. */
  const show = (w: Workspace) => [0, 1].map(col => w.windows
    .flatMap((win, i) => (win.col === col ? [row(w, i)] : [])).join(" / ")).filter(Boolean).join(" | ");
  /** a and b on the left, c on the right and in front. */
  const two = () => split(open("a", "b", "c"), id("c"), "right");

  it("takes a tab out to a window on that side, and leaves the rest in the other", () => {
    expect(show(two())).toBe("a[b] | [[c]]");
    expect(show(split(open("a", "b", "c"), id("a"), "left"))).toBe("[[a]] | b[c]");
  });

  it("has a Library in the other when there was only one tab", () => {
    expect(show(split(open("a"), id("a"), "right"))).toBe("[*] | [[a]]");
  });

  it("opens in the window asked for, and else in the one in front", () => {
    const w = two();
    expect(show(visit(w, newLibrary(w)))).toBe("a[b] | c[[*]]");
    expect(show(visit(w, newLibrary(w), 0))).toBe("ab[[*]] | [c]");
    expect(show(visit(w, t("z")))).toBe("a[b] | c[[z]]");
    expect(show(visit(w, t("a")))).toBe("[[a]]b | [c]");
  });

  it("turns a Library into the document picked in it, in its own window", () => {
    const w = visit(two(), newLibrary(two()), 0);
    expect(show(openTab(w, t("z")))).toBe("ab[[z]] | [c]");
    // On the other window's page: it is gone to, and the Library stays.
    expect(show(openTab(w, t("c")))).toBe("ab[*] | [[c]]");
    // Behind the other window's page: it comes here.
    const behind = visit(visit(w, t("d"), 1), w.tabs[2]);
    expect(show(behind)).toBe("ab[[*]] | c[d]");
    expect(show(openTab(behind, t("c")))).toBe("ab[[c]] | [d]");
  });

  it("moves a tab to a place in the other window, and along its own", () => {
    expect(show(move(two(), id("a"), 0, 1))).toBe("[b] | [[a]]c");
    expect(show(move(two(), id("b"), Infinity, 1))).toBe("[a] | c[[b]]");
    expect(show(move(two(), id("a"), 1))).toBe("[b]a | [[c]]");
  });

  it("is one window again when the last tab of one leaves, closes, or they are merged", () => {
    expect(show(move(two(), id("c"), 1, 0))).toBe("a[[c]]b");
    expect(show(close(two(), [id("c")]))).toBe("a[[b]]");
    expect(show(close(two(), [id("a"), id("b")]))).toBe("[[c]]");
    expect(show(merge(two()))).toBe("ab[[c]]");
  });

  it("goes to the next tab of the same window when one closes", () => {
    const w = visit(two(), t("a"));
    expect(show(close(w, [id("a")]))).toBe("[[b]] | [c]");
    expect(show(close(w, [id("b")]))).toBe("[[a]] | [c]");
  });

  it("reopens a tab in the window it was in", () => {
    const w = close(two(), [id("a")]);
    expect(show(w)).toBe("[b] | [[c]]");
    expect(show(reopen(w).next)).toBe("a[b] | [[c]]");
    expect(show(reopen(close(two(), [id("c")])).next)).toBe("a[[b]]c");
  });

  it("moves a tab as if in one row, where both are shown in one", () => {
    expect(show(moveInOne(two(), id("a"), 1))).toBe("[b]a | [[c]]");
    expect(show(moveInOne(two(), id("a"), 2))).toBe("[b] | c[[a]]");
    expect(show(moveInOne(two(), id("c"), 0))).toBe("[[c]]ab");
  });

  /** Four, one tab in each: a over b on the left, c over d on the right. */
  const four = () => {
    const beside = split(open("a", "b", "c", "d"), id("c"), "right");
    const left = split(visit(beside, t("b")), id("b"), "bottom");
    return split(left, id("d"), "bottom", 2);
  };

  it("goes up to four, in two columns of two", () => {
    expect(show(split(open("a", "b"), id("b"), "bottom"))).toBe("[a] / [[b]]");
    expect(show(split(open("a", "b"), id("b"), "top"))).toBe("[[b]] / [a]");
    expect(show(four())).toBe("[a] / [b] | [c] / [[d]]");
    const more = visit(four(), t("e"));
    for (const edge of ["left", "right", "top", "bottom"] as const) {
      for (const onto of [0, 1, 2, 3]) expect(split(more, id("e"), edge, onto)).toBe(more);
    }
  });

  it("splits a window other than the tab's own", () => {
    expect(show(split(two(), id("a"), "top", 1))).toBe("[b] | [[a]] / [c]");
    // Its own window went, so there is a column free on both sides of the other.
    expect(show(split(two(), id("c"), "left", 0))).toBe("[[c]] | a[b]");
    expect(show(split(two(), id("c"), "bottom", 0))).toBe("a[b] / [[c]]");
    expect(split(two(), id("a"), "left", 1).windows).toHaveLength(2);
  });

  it("puts a new column beside two on top of each other", () => {
    const stacked = split(open("a", "b", "c"), id("c"), "bottom");
    const w = split({ ...stacked, rows: [0.7, 0.5] }, id("a"), "left", 1);
    expect(show(w)).toBe("[[a]] | [b] / [c]");
    expect(w.rows).toEqual([0.5, 0.7]);
  });

  it("closes the gap when a window goes", () => {
    expect(show(close(four(), [id("a")]))).toBe("[b] | [c] / [[d]]");
    const right = close({ ...four(), rows: [0.3, 0.6] }, [id("a"), id("b")]);
    expect([show(right), right.rows[0]]).toEqual(["[c] / [[d]]", 0.6]);
    expect(show(merge(four()))).toBe("abc[[d]]");
  });

  it("reopens a tab in its own window though others went", () => {
    const w = close(close(visit(four(), t("e")), [id("e")]), [id("a")]);
    const back = reopen({ ...w, closed: w.closed.slice(1) });
    expect(show(back.next)).toBe("[b] | [c] / [[d]]e");
  });

  it("keeps both pages", () => {
    const more = ["d", "e", "f", "g", "h"].reduce((w, d) => visit(w, t(d)), two());
    expect(mounted(more, () => false).map(x => x.docId)).toContain("b");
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
