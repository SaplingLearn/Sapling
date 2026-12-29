import { describe, expect, it } from "vitest";

import {
  LIBRARY, afterClose, close, hrefOf, mounted, move, reopen, start, swap, tabAt, tabFor, visit,
  without, type Workspace,
} from "./workspaceModel";

const t = (docId: string) => tabFor(docId, "original");
const ids = (w: Workspace) => w.tabs.map(x => x.docId).join("");
const open = (...docs: string[]) => docs.reduce((w, d) => visit(w, t(d)), start([], null));

describe("addresses", () => {
  it("names the Library, an original and its notes, both ways", () => {
    expect(tabAt("/library")).toBeNull();
    expect(tabAt("/library/")).toBeNull();
    for (const tab of [tabFor("a b/c", "original"), tabFor("a", "notes")]) {
      expect(tabAt(hrefOf(tab))).toEqual(tab);
    }
    expect(tabAt("/library/100%")?.docId).toBe("100%");
  });
});

describe("opening", () => {
  it("puts a new tab after the one it came from, and at the end from the Library", () => {
    const w = visit(visit(open("a", "b"), t("a")), t("c"));
    expect(ids(w)).toBe("acb");
    expect(ids(visit(visit(w, null), t("d")))).toBe("acbd");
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
    expect(close(w, w.tabs.map(x => x.id)).active).toBe(LIBRARY);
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
    expect(w.tabs).toHaveLength(0);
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
