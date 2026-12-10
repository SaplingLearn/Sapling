// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  dashboardHref,
  forgetDashboardOrigin,
  graphModeHref,
  graphModeQuizHref,
  markExitToDashboard,
  readDashboardOrigin,
  rememberDashboardOrigin,
  takeExitFocus,
  EXIT_FOCUS_MS,
} from "./href";
import { readEntry } from "@/lib/quizV2/entry";

describe("graphModeHref", () => {
  it("is the bare route when the student was looking at nothing in particular", () => {
    expect(graphModeHref()).toBe("/dashboard/graph");
    expect(graphModeHref({})).toBe("/dashboard/graph");
  });

  it("carries the open card, the term and the search, always in that order", () => {
    expect(graphModeHref({ node: "a", semester: "Fall 2025", q: "tree" }))
      .toBe("/dashboard/graph?node=a&semester=Fall+2025&q=tree");
  });

  it("drops blanks, so All semesters and an empty search leave no param", () => {
    expect(graphModeHref({ node: "a", semester: "", q: "" })).toBe("/dashboard/graph?node=a");
    expect(graphModeHref({ node: null, semester: "  ", q: undefined })).toBe("/dashboard/graph");
  });

  it("trims what it is given, so a space-padded search is not carried as one", () => {
    expect(graphModeHref({ q: "  tree  " })).toBe("/dashboard/graph?q=tree");
  });

  it("escapes ids and queries that would otherwise break the URL", () => {
    expect(graphModeHref({ node: "a b&c=d", q: "a+b" }))
      .toBe("/dashboard/graph?node=a+b%26c%3Dd&q=a%2Bb");
  });

  it("round-trips through URLSearchParams", () => {
    const url = new URL(graphModeHref({ node: "a b&c", semester: "Fall 2025", q: "a+b" }), "https://x.test");
    expect(url.pathname).toBe("/dashboard/graph");
    expect(url.searchParams.get("node")).toBe("a b&c");
    expect(url.searchParams.get("semester")).toBe("Fall 2025");
    expect(url.searchParams.get("q")).toBe("a+b");
  });
});

describe("graphModeQuizHref", () => {
  it("starts one quiz v2 over the circled concepts and comes back to Graph Mode", () => {
    expect(graphModeQuizHref(["a", "b"]))
      .toBe("/quiz?concepts=a%2Cb&from=dashboard&return=%2Fdashboard%2Fgraph&start=1");
  });

  it("is read back by quiz v2's entry as asked: the concepts in order, started, Back to Graph Mode", () => {
    const entry = readEntry(new URL(graphModeQuizHref(["b", "a", "b", " "]), "https://x.test").searchParams);
    expect(entry.concepts).toEqual(["b", "a"]);
    expect(entry.start).toBe(true);
    expect(entry.back).toEqual({ label: "Graph Mode", href: "/dashboard/graph" });
    expect(entry.entry).toBe("dashboard");
  });
});

describe("dashboardHref", () => {
  it("opens the dashboard on the concept the student was on", () => {
    expect(dashboardHref("a")).toBe("/dashboard?node=a");
  });

  it("is the bare dashboard with nothing selected", () => {
    expect(dashboardHref(null)).toBe("/dashboard");
    expect(dashboardHref("")).toBe("/dashboard");
    expect(dashboardHref()).toBe("/dashboard");
  });

  it("escapes the id", () => {
    expect(dashboardHref("a b&c")).toBe("/dashboard?node=a%20b%26c");
  });
});

describe("the remembered dashboard origin", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("reads back what was written, and clears", () => {
    expect(readDashboardOrigin()).toBeNull();
    rememberDashboardOrigin("/dashboard?node=a");
    expect(readDashboardOrigin()).toBe("/dashboard?node=a");
    forgetDashboardOrigin();
    expect(readDashboardOrigin()).toBeNull();
  });

  it("matches the Exit link only while the selection is the one we arrived with", () => {
    rememberDashboardOrigin(dashboardHref("a"));
    expect(readDashboardOrigin()).toBe(dashboardHref("a"));
    // The student picked a different concept on the map: Exit must push the
    // new URL rather than go back to the old one.
    expect(readDashboardOrigin()).not.toBe(dashboardHref("b"));
  });
});

describe("focus back from Exit", () => {
  it("is taken once, and only right after Exit", () => {
    expect(takeExitFocus()).toBe(false);
    markExitToDashboard();
    expect(takeExitFocus()).toBe(true);
    expect(takeExitFocus()).toBe(false);
  });

  it("goes stale, so a later arrival on the dashboard keeps its own focus", () => {
    const now = Date.now();
    const spy = vi.spyOn(Date, "now").mockReturnValue(now);
    markExitToDashboard();
    spy.mockReturnValue(now + EXIT_FOCUS_MS + 1);
    expect(takeExitFocus()).toBe(false);
    spy.mockRestore();
  });
});
