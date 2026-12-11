// @vitest-environment jsdom
/**
 * The selected tab's line: one line, under the selected tab, sliding over
 * from the tab that had it. jsdom has no layout, so the tabs' offsets are
 * given here; the slide itself is a fake Web Animations call.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ExamTabs, tabStep, type ExamTabsProps } from "./ExamTabs";
import { ALL_TAB } from "./hubModel";
import { HUB_EASE, HUB_SWITCH_MS } from "./hubMotion";
import type { Assessment } from "./studyModel";

const TODAY = new Date(2026, 10, 8, 12);
const exam = (id: string, title: string, iso: string): Assessment => ({ id, type: "Exam", rawType: "exam", title, iso });
const EXAMS = [exam("e1", "Exam 1", "2026-11-01"), exam("e2", "Midterm 2", "2026-11-18"), exam("fin", "Final", "2026-12-15")];
/** Where each tab sits in the row: left edge and width. All concepts comes first. */
const PLACE: Record<string, [number, number]> = { [ALL_TAB]: [0, 80], e1: [108, 60], e2: [196, 90], fin: [314, 45] };

const tabsProps = (selected: string | null, over: Partial<ExamTabsProps> = {}): ExamTabsProps => ({
  courseId: "c1", courseLabel: "CS101", exams: EXAMS, exam: EXAMS.find(e => e.id === selected) ?? null,
  upcoming: [], soon: 0, today: TODAY, bellOpen: false, onBell: () => {}, onSelectExam: () => {}, conceptCount: 12,
  onPickDeadline: () => {}, onAdd: () => {}, onManage: () => {}, ...over,
});

type Slide = { el: HTMLElement; frames: Keyframe[]; timing: KeyframeAnimationOptions; cancel: ReturnType<typeof vi.fn> };
let slides: Slide[];
let reduced: boolean;
const realMatchMedia = window.matchMedia;
const lines = () => [...document.querySelectorAll<HTMLElement>("[data-tab-line]")];

beforeEach(() => {
  slides = [];
  reduced = false;
  window.matchMedia = ((query: string) => ({ matches: reduced && query.includes("reduce") })) as unknown as typeof window.matchMedia;
  const placeOf = (el: HTMLElement) => PLACE[el.dataset.tab ?? ""] ?? [0, 0];
  Object.defineProperty(HTMLElement.prototype, "offsetLeft", { configurable: true, get(this: HTMLElement) { return placeOf(this)[0]; } });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get(this: HTMLElement) { return placeOf(this)[1]; } });
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[], timing: KeyframeAnimationOptions) {
    const slide = { el: this, frames, timing, cancel: vi.fn() };
    slides.push(slide);
    return slide as unknown as Animation;
  } as unknown as typeof HTMLElement.prototype.animate;
});
afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  for (const prop of ["offsetLeft", "offsetWidth", "animate"]) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[prop];
});

describe("ExamTabs' selected line", () => {
  it("is one line, inside the selected tab, and nothing slides on first paint", () => {
    render(<ExamTabs {...tabsProps("e2")} />);
    expect(lines()).toHaveLength(1);
    expect(screen.getByRole("tab", { selected: true }).contains(lines()[0])).toBe(true);
    expect(lines()[0].getAttribute("aria-hidden")).toBe("true");
    // The tab's name is still only its title and date.
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Midterm 2Wed, Nov 18");
    expect(slides).toEqual([]);
  });

  it("slides from the tab that was selected, starting at its place and width, on the hub's clock", () => {
    const { rerender } = render(<ExamTabs {...tabsProps("e2")} />);
    rerender(<ExamTabs {...tabsProps("e1")} />);
    expect(lines()).toHaveLength(1);
    expect(screen.getByRole("tab", { name: /Exam 1/ }).contains(lines()[0])).toBe(true);
    expect(slides).toHaveLength(1);
    expect(slides[0].el).toBe(lines()[0]);
    // From Midterm 2 (88, 90 wide) to Exam 1 (0, 60 wide): 88px right and half as wide again.
    expect(slides[0].frames).toEqual([{ transform: "translateX(88px) scaleX(1.5)" }, { transform: "none" }]);
    // The whole length of the switch: the line never waits for the content swap.
    expect(slides[0].timing).toEqual({ delay: 0, duration: HUB_SWITCH_MS, easing: HUB_EASE });
    expect(lines()[0]).toHaveTwStyle({ transformOrigin: "0 50%" });
  });

  it("a second switch mid-slide cancels the first and starts from the tab just left", () => {
    const { rerender } = render(<ExamTabs {...tabsProps("e2")} />);
    rerender(<ExamTabs {...tabsProps("e1")} />);
    rerender(<ExamTabs {...tabsProps("fin")} />);
    expect(slides).toHaveLength(2);
    expect(slides[0].cancel).toHaveBeenCalledTimes(1);
    expect(slides[1].frames[0]).toEqual({ transform: `translateX(-206px) scaleX(${60 / 45})` });
    expect(lines()).toHaveLength(1);
    expect(screen.getByRole("tab", { name: /Final/ }).contains(lines()[0])).toBe(true);
  });

  it("does not slide in from a tab that is no longer there", () => {
    const { rerender } = render(<ExamTabs {...tabsProps("e2")} />);
    rerender(<ExamTabs {...tabsProps("fin", { exams: [EXAMS[2]] })} />);
    // The last exam went: the line is simply under All concepts.
    rerender(<ExamTabs {...tabsProps(null, { exams: [] })} />);
    expect(slides).toEqual([]);
    expect(lines()).toHaveLength(1);
    expect(screen.getByRole("tab", { name: /All concepts/ }).contains(lines()[0])).toBe(true);
  });

  it("slides between All concepts and an exam like between two exams", () => {
    const { rerender } = render(<ExamTabs {...tabsProps(null)} />);
    expect(slides).toEqual([]);
    rerender(<ExamTabs {...tabsProps("e2")} />);
    // From All concepts (0, 80 wide) to Midterm 2 (196, 90 wide).
    expect(slides[0].frames).toEqual([{ transform: `translateX(-196px) scaleX(${80 / 90})` }, { transform: "none" }]);
    rerender(<ExamTabs {...tabsProps(null)} />);
    expect(slides[1].frames[0]).toEqual({ transform: `translateX(196px) scaleX(${90 / 80})` });
    expect(screen.getByRole("tab", { name: /All concepts/ }).contains(lines()[0])).toBe(true);
  });

  it("under reduced motion the line is simply under the new tab", () => {
    reduced = true;
    const { rerender } = render(<ExamTabs {...tabsProps("e2")} />);
    rerender(<ExamTabs {...tabsProps("fin")} />);
    expect(slides).toEqual([]);
    expect(screen.getByRole("tab", { name: /Final/ }).contains(lines()[0])).toBe(true);
    expect(lines()[0].style.transform).toBe("");
  });

  it("unmounting cancels a slide in flight", () => {
    const { rerender, unmount } = render(<ExamTabs {...tabsProps("e2")} />);
    rerender(<ExamTabs {...tabsProps("e1")} />);
    unmount();
    expect(slides[0].cancel).toHaveBeenCalledTimes(1);
  });
});

describe("ExamTabs' tabs (WAI-ARIA tabs, automatic activation)", () => {
  /** A row whose selection follows `onSelectExam`, as the hub's does. */
  function Row({ initial, onSelect }: { initial: string; onSelect?: (id: string) => void }) {
    const [selected, setSelected] = React.useState(initial);
    return <ExamTabs {...tabsProps(selected, { onSelectExam: id => { onSelect?.(id); setSelected(id); } })} />;
  }
  const tabStops = () => screen.getAllByRole("tab").filter(t => t.tabIndex === 0).map(t => t.dataset.tab);

  it("controls the readiness band and the roadmap, and only the selected tab is in the Tab order", () => {
    render(<ExamTabs {...tabsProps("e2")} />);
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab.getAttribute("aria-controls")).toBe("study-hub-readiness study-hub-roadmap");
    }
    expect(tabStops()).toEqual(["e2"]);
  });

  it("All concepts is the first tab, and with no exam selected it is the selected tab and the Tab stop", () => {
    const onSelect = vi.fn();
    render(<ExamTabs {...tabsProps(null, { onSelectExam: onSelect })} />);
    expect(screen.getAllByRole("tab").map(t => t.dataset.tab)).toEqual([ALL_TAB, "e1", "e2", "fin"]);
    const all = screen.getByRole("tab", { selected: true });
    expect(all.dataset.tab).toBe(ALL_TAB);
    expect(all.contains(lines()[0])).toBe(true);
    expect(tabStops()).toEqual([ALL_TAB]);
    // Clicking it asks for the whole course back.
    fireEvent.click(all);
    expect(onSelect).toHaveBeenCalledWith(ALL_TAB);
  });

  it("an exam that is not in the row selects All concepts", () => {
    render(<ExamTabs {...tabsProps("e2", { exams: [EXAMS[0]] })} />);
    expect(screen.getByRole("tab", { selected: true }).dataset.tab).toBe(ALL_TAB);
    expect(tabStops()).toEqual([ALL_TAB]);
  });

  it("All concepts says how many concepts the course has", () => {
    const { rerender } = render(<ExamTabs {...tabsProps(null)} />);
    expect(screen.getByRole("tab", { name: /All concepts/ }).textContent).toBe("All concepts12 concepts");
    rerender(<ExamTabs {...tabsProps(null, { conceptCount: 1 })} />);
    expect(screen.getByRole("tab", { name: /All concepts/ }).textContent).toBe("All concepts1 concept");
    rerender(<ExamTabs {...tabsProps(null, { conceptCount: 0 })} />);
    expect(screen.getByRole("tab", { name: /All concepts/ }).textContent).toBe("All concepts0 concepts");
  });

  it("the arrow keys, Home and End select the tab they land on and move focus to it", () => {
    const onSelect = vi.fn();
    render(<Row initial="e2" onSelect={onSelect} />);
    const list = screen.getByRole("tablist", { name: "Exams" });
    const tab = (id: string) => screen.getAllByRole("tab").find(t => t.dataset.tab === id)!;
    tab("e2").focus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(tab("fin"));
    expect(tab("fin").getAttribute("aria-selected")).toBe("true");
    expect(tabStops()).toEqual(["fin"]);
    // The arrows wrap round the row, All concepts included.
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(tab(ALL_TAB));
    expect(tab(ALL_TAB).getAttribute("aria-selected")).toBe("true");
    expect(tabStops()).toEqual([ALL_TAB]);
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(tab("e1"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(tab(ALL_TAB));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(tab("fin"));
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(document.activeElement).toBe(tab(ALL_TAB));
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement).toBe(tab("fin"));
    expect(onSelect.mock.calls.map(([id]) => id)).toEqual(["fin", ALL_TAB, "e1", ALL_TAB, "fin", ALL_TAB, "fin"]);
    // Any other key is the page's.
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(onSelect).toHaveBeenCalledTimes(7);
    expect(list.contains(document.activeElement)).toBe(true);
  });

  it("with no exam the tab list holds only All concepts, and the add link follows it outside the list", () => {
    const onAdd = vi.fn();
    render(<ExamTabs {...tabsProps(null, { exams: [], onAdd })} />);
    const list = screen.getByRole("tablist", { name: "Exams" });
    expect(screen.getAllByRole("tab").map(t => t.dataset.tab)).toEqual([ALL_TAB]);
    expect(screen.getByRole("tab", { selected: true }).dataset.tab).toBe(ALL_TAB);
    const add = screen.getByRole("button", { name: "+ Add Exam or Deadline" });
    expect(list.contains(add)).toBe(false);
    // It comes after the list, and there is no "+" button beside it.
    expect(list.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add exam or deadline" })).toBeNull();
    fireEvent.click(add);
    expect(onAdd).toHaveBeenCalledTimes(1);
  });
});

describe("tabStep", () => {
  it("wraps the arrows and jumps to the ends; any other key is not a move", () => {
    expect([tabStep("ArrowRight", 2, 3), tabStep("ArrowLeft", 0, 3), tabStep("Home", 2, 3), tabStep("End", 0, 3)]).toEqual([0, 2, 0, 2]);
    expect(tabStep("Enter", 1, 3)).toBeNull();
  });
});
