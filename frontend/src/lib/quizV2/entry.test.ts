/**
 * How the rest of the app asks for a quiz (Phase 3 step 12; spec §9.1).
 *
 * Six surfaces link in and every one of them does it with a URL, so these
 * tests are about one promise: a link that means something to the Study hub
 * means the same thing here. The second half is about `?return=`, the only
 * parameter that can move a student somewhere we did not choose.
 */
import { describe, expect, it } from "vitest";

import { DEFAULT_ENTRY, backTarget, entryFor, readEntry, safeReturnPath } from "./entry";

const entry = (query: string) => readEntry(new URLSearchParams(query));

describe("what was asked for", () => {
  it("reads a single-concept deep link", () => {
    expect(entry("concept=n1").concepts).toEqual(["n1"]);
  });

  it("reads a tray of several", () => {
    // The Builder's selection arrives as one parameter. Supporting only
    // `?concept=` would mean a tray of four silently became a quiz about
    // one of them.
    expect(entry("concepts=n1,n2,n3").concepts).toEqual(["n1", "n2", "n3"]);
  });

  it("keeps the order they were asked for", () => {
    expect(entry("concepts=n3,n1").concepts).toEqual(["n3", "n1"]);
  });

  it("asks for a concept once however many times the link names it", () => {
    expect(entry("concept=n1&concepts=n1,n2").concepts).toEqual(["n1", "n2"]);
  });

  it("drops the empty tokens a trailing comma leaves", () => {
    expect(entry("concepts=n1,,n2,").concepts).toEqual(["n1", "n2"]);
  });

  it("has nothing to pre-select from a bare link", () => {
    expect(entry("").concepts).toEqual([]);
    expect(readEntry(null).concepts).toEqual([]);
  });

  it("reads the session a resume card points at", () => {
    expect(entry("session=qs_1&from=hub").sessionId).toBe("qs_1");
  });

  it("reads the course", () => {
    expect(entry("course=c1").courseId).toBe("c1");
  });
});

describe("start=1 (§9.1)", () => {
  it("is set only by the exact value", () => {
    // Not truthiness: `?start=0` reads as "do not", and a loose check would
    // have it build a quiz the student did not ask for.
    expect(entry("start=1").start).toBe(true);
    expect(entry("start=0").start).toBe(false);
    expect(entry("start=yes").start).toBe(false);
    expect(entry("").start).toBe(false);
  });
});

describe("where Back goes", () => {
  it("knows the surfaces that link in", () => {
    expect(backTarget("hub", null)?.href).toBe("/study");
    expect(backTarget("guide", null)?.label).toBe("Study Guide");
    expect(backTarget("tree", null)?.label).toBe("Knowledge Tree");
    expect(backTarget("builder", null)?.href).toBe("/quiz");
  });

  it("offers nothing when there is nowhere to go", () => {
    // A link to somewhere they have never been is worse than none.
    expect(backTarget(null, null)).toBeNull();
    expect(backTarget("somewhere-else", null)).toBeNull();
  });

  it("lets an explicit return path win", () => {
    // The hub's quiz buttons already send `from=link&return=/study`, and
    // the surface that sent them knows where they were better than a
    // category name does.
    expect(backTarget("hub", "/study?course=c1")?.href).toBe("/study?course=c1");
  });

  it("keeps the known label beside an explicit path", () => {
    expect(backTarget("hub", "/study?course=c1")?.label).toBe("Study Hub");
  });

  it("names an unlabelled return without pretending to know the screen", () => {
    expect(backTarget("link", "/notetaker")?.label).toBe("where you were");
  });

  it("names Graph Mode by its path, over the dashboard its links come from", () => {
    expect(backTarget("dashboard", "/dashboard/graph")).toEqual({ label: "Graph Mode", href: "/dashboard/graph" });
    expect(backTarget("dashboard", "/dashboard/graph?node=a")?.label).toBe("Graph Mode");
    expect(backTarget("dashboard", "/dashboard?node=a")?.label).toBe("Dashboard");
  });
});

describe("the return path is never trusted", () => {
  it("takes a same-origin path", () => {
    expect(safeReturnPath("/study")).toBe("/study");
    expect(safeReturnPath("/study?course=c1#top")).toBe("/study?course=c1#top");
  });

  it("refuses an absolute URL", () => {
    // An `?return=https://…` on a link a student has every reason to trust
    // is an open redirect.
    expect(safeReturnPath("https://evil.example/x")).toBeNull();
    expect(safeReturnPath("javascript://x")).toBeNull();
  });

  it("refuses a protocol-relative path", () => {
    // `//evil.com` starts with a slash and leaves the site anyway.
    expect(safeReturnPath("//evil.example")).toBeNull();
  });

  it("refuses a backslash some browsers read as a slash", () => {
    expect(safeReturnPath("/\\evil.example")).toBeNull();
  });

  it("refuses a bare relative path", () => {
    expect(safeReturnPath("study")).toBeNull();
    expect(safeReturnPath("")).toBeNull();
    expect(safeReturnPath(null)).toBeNull();
  });

  it("drops a refused path rather than falling back to it", () => {
    // Dropped, not cleaned: sanitising an attacker-supplied value is a
    // game we lose eventually. With no `from` either, there is no link.
    expect(backTarget(null, "https://evil.example")).toBeNull();
  });
});

describe("what the session records as its entry (§3.1)", () => {
  // `quiz_v2_sessions.entry` is a CHECK constraint over eight values while
  // the URL has been spelling `from` as `hub` / `link` / `nav` since #537.
  // Sending one where the other is expected does not mislabel a row — the
  // insert is refused and the quiz never generates.
  const ALLOWED = [
    "hub_up_next",
    "builder",
    "study_guide",
    "tree",
    "quick_review",
    "files",
    "notes",
    "dashboard",
  ];

  it("translates the back-link vocabulary into the session's", () => {
    expect(entryFor("hub", null)).toBe("hub_up_next");
    expect(entryFor("guide", null)).toBe("study_guide");
    expect(entryFor("reviews", null)).toBe("quick_review");
    expect(entryFor("tree", null)).toBe("tree");
  });

  it("reads the generic kinds off where they return to", () => {
    // The hub's own quiz buttons send `from=link&return=/study`. Calling
    // that "builder" would lose the one entry the §13 reports care about.
    expect(entryFor("link", "/study?course=c1")).toBe("hub_up_next");
    expect(entryFor("nav", "/study-guide/g1")).toBe("study_guide");
    expect(entryFor("link", "/dashboard")).toBe("dashboard");
  });

  it("matches a prefix only at a path boundary", () => {
    // `/studying` is not `/study`.
    expect(entryFor("link", "/studying")).toBe(DEFAULT_ENTRY);
  });

  it("falls back rather than sending a value the database refuses", () => {
    expect(entryFor(null, null)).toBe(DEFAULT_ENTRY);
    expect(entryFor("something-new", null)).toBe(DEFAULT_ENTRY);
    expect(entryFor("link", "https://evil.example/study")).toBe(DEFAULT_ENTRY);
  });

  it("only ever answers with a value the column allows", () => {
    const froms = [null, "hub", "guide", "tree", "reviews", "builder", "link", "nav", "zzz"];
    const returns = [null, "/study", "/study-guide", "/dashboard", "/notetaker", "/zzz"];
    for (const from of froms) {
      for (const to of returns) {
        expect(ALLOWED).toContain(entryFor(from, to));
      }
    }
  });

  it("rides the parsed entry so the screen does not re-derive it", () => {
    expect(readEntry(new URLSearchParams("from=hub")).entry).toBe("hub_up_next");
  });
});
