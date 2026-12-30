// @vitest-environment jsdom
/** The reading graphic's order of events, on a fake clock, over a fake file. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

import type { PdfPages, TextMatch } from "@/lib/pdf/openPdf";
import { FLY_MS, GROW_MS, LAND_AT_MS, READ_MS, SWEEP_MS, TURN_MS } from "@/lib/upload/readingScript";
import { __resetReducedMotionStoreForTests } from "@/lib/usePrefersReducedMotion";

import { ReadingScene, type ReadingSceneProps } from "./ReadingScene";

const COURSE = { id: "c1", label: "CS 131", color: "#4E7A8C" };
const BOX = { x: 0.2, y: 0.3, w: 0.2, h: 0.03 };

function fakePdf(where: Record<string, number> = {}, pageCount = 5): PdfPages {
  return {
    pageCount,
    pageSize: vi.fn(async () => ({ width: 800, height: 450 })),
    render: vi.fn(async () => {}),
    layWords: async () => {},
    find: vi.fn(async (text: string): Promise<TextMatch | null> => (where[text] ? { page: where[text], boxes: [BOX] } : null)),
    findOn: async () => [],
    close: vi.fn(),
  };
}

function motion(reduced: boolean) {
  __resetReducedMotionStoreForTests();
  vi.spyOn(window, "matchMedia").mockImplementation(query => ({
    matches: reduced, media: query, onchange: null, addEventListener() {}, removeEventListener() {},
    addListener() {}, removeListener() {}, dispatchEvent: () => false,
  }));
}

/** In small steps: the script waits for sheets React only draws as each `act` ends. */
async function wait(ms: number) {
  for (let t = 0; t <= ms; t += STEP) await act(async () => { await vi.advanceTimersByTimeAsync(STEP); });
}
const STEP = 20;
const concepts = () => screen.queryAllByTestId("scene-concept").map(c => c.querySelector("title")?.textContent);
const pageShown = () => document.querySelector('[data-phase="resting"] [data-page]')?.getAttribute("data-page");
const marks = () => screen.queryAllByTestId("pdf-page-mark").length;

function scene(props: Partial<ReadingSceneProps>) {
  const all: ReadingSceneProps = { pdf: null, course: COURSE, planted: [], found: null, active: true, testid: "scene", ...props };
  const view = render(<ReadingScene {...all} />);
  return { ...view, update: (next: Partial<ReadingSceneProps>) => view.rerender(<ReadingScene {...all} {...next} />) };
}

beforeEach(() => {
  vi.useFakeTimers();
  motion(false);
  // jsdom lays nothing out and draws nothing: the scene needs room, a leaf's
  // place on the screen, and a canvas it can ask.
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(400);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(300);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  Object.assign(SVGElement.prototype, { getScreenCTM: () => ({ a: 1, b: 0, c: 0, d: 1, e: 500, f: 0 }) });
});

afterEach(() => {
  cleanup();
  delete (SVGElement.prototype as { getScreenCTM?: unknown }).getScreenCTM;
  vi.restoreAllMocks();
  __resetReducedMotionStoreForTests();
  vi.useRealTimers();
});

describe("ReadingScene while the file is read", () => {
  it("turns the pages, and says how many there are but not which it is on", async () => {
    scene({ pdf: fakePdf() });
    await wait(0);
    expect(pageShown()).toBe("1");
    await wait(READ_MS + TURN_MS);
    expect(pageShown()).toBe("2");
    expect(screen.getByTestId("scene-pages")).toHaveTextContent(/^5 pages$/);
    expect(concepts()).toEqual([]);
  });

  it("goes back to the start after the last page", async () => {
    scene({ pdf: fakePdf({}, 2) });
    await wait(0);
    await wait((READ_MS + TURN_MS) * 2);
    expect(pageShown()).toBe("1");
  });

  it("stops turning when the work stops with nothing found", async () => {
    const pdf = fakePdf();
    const { update } = scene({ pdf });
    await wait(0);
    update({ pdf, active: false });
    await wait(READ_MS * 4);
    expect(pageShown()).toBe("1");
  });
});

describe("ReadingScene once the concepts come", () => {
  it("goes to the words, marks them, lifts them, and grows the leaf as they land", async () => {
    const pdf = fakePdf({ Graphs: 3 });
    const onSettled = vi.fn();
    const { update } = scene({ pdf, onSettled });
    await wait(0);
    update({ pdf, onSettled, found: ["Graphs"] });
    await wait(TURN_MS + STEP * 2);
    expect(pageShown()).toBe("3");
    expect(marks()).toBe(1);
    expect(concepts()).toEqual([]);

    await wait(SWEEP_MS - STEP);
    expect(screen.getByTestId("reading-lifted-words")).toBeInTheDocument();
    expect(concepts()).toEqual([]);

    await wait(LAND_AT_MS);
    expect(concepts()).toEqual(["Graphs"]);
    await wait(FLY_MS - LAND_AT_MS);
    expect(screen.queryByTestId("reading-lifted-words")).toBeNull();
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it("takes them in the server's order, and points at no page for one it cannot find", async () => {
    const pdf = fakePdf({ Graphs: 3, Trees: 2 });
    const onSettled = vi.fn();
    scene({ pdf, onSettled, found: ["Graphs", "Heaps", "Trees"], active: false });
    const one = TURN_MS + SWEEP_MS + FLY_MS + STEP * 4;
    await wait(TURN_MS + SWEEP_MS + LAND_AT_MS + STEP * 3);
    expect(concepts()).toEqual(["Graphs"]);
    await wait(FLY_MS - LAND_AT_MS);
    expect(concepts()).toEqual(["Graphs", "Heaps"]);
    expect(marks()).toBe(0);
    expect(screen.queryByTestId("reading-lifted-words")).toBeNull();
    expect(onSettled).not.toHaveBeenCalled();
    await wait(GROW_MS + one);
    expect(concepts()).toEqual(["Graphs", "Heaps", "Trees"]);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it("spends 1.1 to 1.4 seconds on a concept", () => {
    const each = TURN_MS + SWEEP_MS + FLY_MS;
    expect(each).toBeGreaterThanOrEqual(1100);
    expect(each).toBeLessThanOrEqual(1400);
  });

  it("sends a concept already on the tree to the leaf it has", async () => {
    scene({ pdf: fakePdf({ Trees: 2 }), planted: ["Graphs", "Trees"], found: ["trees"], active: false });
    await wait(TURN_MS + SWEEP_MS + FLY_MS);
    expect(concepts()).toEqual(["Graphs", "Trees"]);
    const answering = screen.getAllByTestId("scene-concept").map(c => c.querySelectorAll("circle").length);
    expect(answering).toEqual([0, 1]);
  });

  it("holds another file's concepts back while words are on their way to a leaf", async () => {
    const pdf = fakePdf({ Graphs: 3 });
    const { update } = scene({ pdf, found: ["Graphs"] });
    await wait(TURN_MS + SWEEP_MS + STEP * 3);
    expect(screen.getByTestId("reading-lifted-words")).toBeInTheDocument();
    update({ pdf, found: ["Graphs"], planted: ["Heaps"] });
    expect(concepts()).toEqual([]);
    await wait(FLY_MS);
    expect(concepts()).toEqual(["Graphs", "Heaps"]);
  });

  it("takes this file's concepts back off the tree when it fails, and plays them again", async () => {
    const pdf = fakePdf();
    const { update } = scene({ pdf, planted: ["Heaps"], found: ["Graphs"] });
    await wait(GROW_MS);
    expect(concepts()).toEqual(["Heaps", "Graphs"]);
    update({ pdf, planted: ["Heaps"], found: null, active: false });
    await wait(0);
    expect(concepts()).toEqual(["Heaps"]);
    update({ pdf, planted: ["Heaps"], found: ["Graphs"] });
    await wait(GROW_MS);
    expect(concepts()).toEqual(["Heaps", "Graphs"]);
  });

  it("still grows every concept when the pages will not draw", async () => {
    const pdf = fakePdf({ Graphs: 3 });
    pdf.pageSize = vi.fn(async () => { throw new Error("damaged page"); });
    const onSettled = vi.fn();
    scene({ pdf, found: ["Graphs", "Trees"], onSettled });
    await wait(10);
    expect(concepts()).toEqual(["Graphs", "Trees"]);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });
});

describe("ReadingScene without motion or without pages", () => {
  it("puts every leaf and one marked page in place at once under reduced motion", async () => {
    motion(true);
    const pdf = fakePdf({ Trees: 2 });
    const { update } = scene({ pdf });
    await wait(READ_MS * 3);
    expect(pageShown()).toBe("1");
    update({ pdf, found: ["Graphs", "Trees"] });
    await wait(0);
    expect(concepts()).toEqual(["Graphs", "Trees"]);
    expect(pageShown()).toBe("2");
    expect(marks()).toBe(1);
    expect(screen.queryByTestId("reading-lifted-words")).toBeNull();
  });

  it("is the tree alone when there are no pages", () => {
    const onSettled = vi.fn();
    scene({ pdf: null, planted: ["Heaps"], found: ["Graphs"], onSettled });
    expect(screen.queryByTestId("scene-pages")).toBeNull();
    expect(concepts()).toEqual(["Heaps", "Graphs"]);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it("does not take the leaves back when a PDF opens after the concepts came", async () => {
    const { update } = scene({ pdf: null, found: ["Graphs"] });
    update({ pdf: fakePdf({ Graphs: 3 }), found: ["Graphs"] });
    expect(concepts()).toEqual(["Graphs"]);
    await wait(0);
    expect(concepts()).toEqual(["Graphs"]);
    expect(pageShown()).toBe("1");
  });
});

describe("ReadingScene coming and going", () => {
  it("leaves no timer running and draws no more once it is gone", async () => {
    const pdf = fakePdf({ Graphs: 3 });
    const onSettled = vi.fn();
    const { unmount } = scene({ pdf, found: ["Graphs", "Trees"], onSettled });
    await wait(TURN_MS);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    const drawn = vi.mocked(pdf.render).mock.calls.length;
    await wait(10_000);
    expect(pdf.render).toHaveBeenCalledTimes(drawn);
    expect(onSettled).not.toHaveBeenCalled();
  });

  it("is decoration to a screen reader, beside a named tree", async () => {
    scene({ pdf: fakePdf() });
    await wait(0);
    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(screen.getByRole("img")).toHaveAccessibleName(/CS 131 tree/);
  });
});
