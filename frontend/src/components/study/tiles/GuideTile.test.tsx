// @vitest-environment jsdom
/**
 * The Study guide box as somewhere to carry on reading: the guide's title and
 * one plain line (no chips), a segment per section, the section to read next
 * and one button that goes on; the empty state in the same box.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: React.forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement>>(function LinkStub(props, ref) {
    return <a ref={ref} {...props} />;
  }),
}));

import { GuideTile, type GuideTileProps } from "./GuideTile";

afterEach(cleanup);

type Guide = NonNullable<GuideTileProps["guide"]>;

const GUIDE: Guide = {
  title: "Midterm exam 1",
  madeLabel: "Made Jul 6",
  statusLabel: "",
  tags: ["Midterm exam 1", "Exam prep"],
  sectionsDone: 1,
  sectionsTotal: 3,
  next: "Tracing functions and slices",
  minutes: 14,
  action: "Continue",
};
const LINKS = { openHref: "/study/guide/g1", newHref: "/study/guide?course=c1&assignment=e1", allHref: "/study/guide" };

function renderTile(guide: Partial<Guide> | null = {}, over: Partial<GuideTileProps> = {}) {
  render(<GuideTile guide={guide && { ...GUIDE, ...guide }} {...LINKS} onNavigate={() => {}} {...over} />);
  return screen.getByRole("region", { name: "Study guide" });
}

describe("GuideTile with a guide", () => {
  it("is a box headed Study guide, with New guide and All guides on the right", () => {
    const box = renderTile();
    expect(within(box).getByRole("heading", { level: 2, name: "Study guide" })).toBeTruthy();
    expect(within(box).getByRole("heading", { level: 3, name: "Midterm exam 1" })).toBeTruthy();
    expect(within(box).getAllByRole("link").map(a => a.textContent)).toEqual(["New guide", "All guides", "Continue"]);
  });

  it("says what it is for, when it was made and how long it reads on one plain line, with no chips", () => {
    const box = renderTile();
    expect(screen.getByTestId("guide-tile-about").textContent).toBe("Midterm exam 1 · Exam prep · Made Jul 6 · 14 min read");
    expect(box.querySelector(".chip")).toBeNull();
    cleanup();
    renderTile({ tags: [], madeLabel: "", minutes: 0, statusLabel: "Could not finish" });
    expect(screen.getByTestId("guide-tile-about").textContent).toBe("Could not finish");
  });

  it("draws one segment per section, the read ones filled, and says the count", () => {
    renderTile();
    const progress = screen.getByTestId("guide-tile-progress");
    expect(within(progress).getByRole("img", { name: "1 of 3 sections read" })).toBeTruthy();
    expect([...progress.querySelectorAll("[data-done]")].map(seg => seg.getAttribute("data-done"))).toEqual(["true", "false", "false"]);
  });

  it("never fills more segments than there are sections, and words one section in the singular", () => {
    renderTile({ sectionsDone: 5, sectionsTotal: 1 });
    expect(screen.getByRole("img", { name: "1 of 1 section read" })).toBeTruthy();
  });

  it("names the section to read next, or that every one is read", () => {
    renderTile();
    expect(screen.getByTestId("guide-tile-next").textContent).toBe("Up nextTracing functions and slices");
    cleanup();
    renderTile({ sectionsDone: 3, next: null, action: "Read again" });
    expect(screen.getByTestId("guide-tile-next").textContent).toBe("Read throughEvery section is read");
    expect(screen.getByRole("link", { name: "Read again" })).toBeTruthy();
  });

  it("draws no bar and no next section for a guide with no sections yet", () => {
    renderTile({ sectionsDone: 0, sectionsTotal: 0, next: null, statusLabel: "Not finished" });
    expect(screen.queryByTestId("guide-tile-progress")).toBeNull();
    expect(screen.queryByTestId("guide-tile-next")).toBeNull();
  });

  it("goes on from a primary link to the guide", () => {
    renderTile();
    const go = screen.getByRole("link", { name: "Continue" });
    expect(go.getAttribute("href")).toBe(LINKS.openHref);
    expect(go.className).toContain("btn btn--primary");
  });

  it("hands a plain click on each link to onNavigate", () => {
    const onNavigate = vi.fn();
    renderTile({}, { onNavigate });
    for (const name of ["New guide", "All guides", "Continue"]) {
      const link = screen.getByRole("link", { name });
      expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
      expect(fireEvent.click(link)).toBe(false);
      expect(onNavigate).toHaveBeenLastCalledWith(link.getAttribute("href"));
    }
    expect(onNavigate).toHaveBeenCalledTimes(3);
  });
});

describe("GuideTile with no guide", () => {
  it("keeps the box and its heading, and offers a new study guide", () => {
    const onNavigate = vi.fn();
    const box = renderTile(null, { openHref: null, onNavigate });
    expect(within(box).getByRole("heading", { level: 2, name: "Study guide" })).toBeTruthy();
    const empty = screen.getByTestId("guide-tile-empty");
    expect(within(empty).getByRole("heading", { level: 3, name: "No study guide yet" })).toBeTruthy();
    const make = within(empty).getByRole("link", { name: "New study guide" });
    expect(make.getAttribute("href")).toBe(LINKS.newHref);
    expect(make.className).toContain("btn btn--primary");
    expect(fireEvent.click(make)).toBe(false);
    expect(onNavigate).toHaveBeenCalledWith(LINKS.newHref);
  });

  it("has one way to make a guide, and still lists All guides", () => {
    const box = renderTile(null, { openHref: null });
    expect(within(box).getAllByRole("link").map(a => a.textContent)).toEqual(["All guides", "New study guide"]);
  });
});
