// @vitest-environment jsdom
/**
 * The Study guide box: the guide on the left, its tinted panel on the right,
 * the parts that only draw when there is something to draw, and the empty
 * state in the same box.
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
  statusLabel: "Not started",
  saved: false,
  tags: ["Midterm exam 1", "Exam prep"],
  sectionsDone: 1,
  sectionsTotal: 3,
  mostRoom: "Tracing functions and slices",
  counts: { sections: 3, blocks: 4, practice: 2, minutes: 1 },
};
const LINKS = { openHref: "/study/guide/g1", newHref: "/study/guide?course=c1&assignment=e1", allHref: "/study/guide" };

function renderTile(guide: Partial<Guide> | null = {}, over: Partial<GuideTileProps> = {}) {
  render(<GuideTile guide={guide && { ...GUIDE, ...guide }} {...LINKS} onNavigate={() => {}} {...over} />);
  return screen.getByRole("region", { name: "Study guide" });
}
const figure = (key: string) => {
  const cell = screen.getByTestId(`guide-tile-${key}`);
  return `${cell.querySelector("dd")?.textContent} ${cell.querySelector("dt")?.textContent}`;
};

describe("GuideTile with a guide", () => {
  it("is a box headed Study guide, with New guide and All guides on the right", () => {
    const box = renderTile();
    expect(within(box).getByRole("heading", { level: 2, name: "Study guide" })).toBeTruthy();
    expect(within(box).getByRole("link", { name: "New guide" }).getAttribute("href")).toBe(LINKS.newHref);
    expect(within(box).getByRole("link", { name: "All guides" }).getAttribute("href")).toBe(LINKS.allHref);
    expect(box).toHaveTwStyle({ padding: "18px", borderRadius: "16px", minHeight: "290px" });
  });

  it("shows the guide's title as the next heading down, big, in the display face", () => {
    renderTile();
    const title = screen.getByRole("heading", { level: 3, name: "Midterm exam 1" });
    expect(title.className).toContain("h-serif");
    expect(title).toHaveTwStyle({ fontSize: "30px" });
  });

  it("says when it was made, where it stands and whether it is in the Library", () => {
    renderTile();
    expect(screen.getByTestId("guide-tile-made").textContent).toBe("Made Jul 6 · Not started · Not saved to Library");
    cleanup();
    renderTile({ saved: true, statusLabel: "" });
    expect(screen.getByTestId("guide-tile-made").textContent).toBe("Made Jul 6 · Saved to Library");
    cleanup();
    renderTile({ madeLabel: "", statusLabel: "Could not finish" });
    expect(screen.getByTestId("guide-tile-made").textContent).toBe("Could not finish · Not saved to Library");
  });

  it("lists its tags as chips, and no list when it has none", () => {
    renderTile();
    const tags = screen.getByRole("list", { name: "Guide tags" });
    expect(within(tags).getAllByRole("listitem").map(li => li.textContent)).toEqual(["Midterm exam 1", "Exam prep"]);
    expect(within(tags).getByText("Exam prep").className).toBe("chip");
    cleanup();
    renderTile({ tags: [] });
    expect(screen.queryByRole("list", { name: "Guide tags" })).toBeNull();
  });

  it("opens the guide from a primary link, pinned low", () => {
    renderTile();
    const open = screen.getByRole("link", { name: "Open guide" });
    expect(open.getAttribute("href")).toBe("/study/guide/g1");
    expect(open.className).toContain("btn btn--primary");
    expect(open.parentElement!).toHaveTwStyle({ marginTop: "auto" });
  });

  it("has a tinted panel with the section given the most room", () => {
    renderTile();
    const panel = screen.getByTestId("guide-tile-panel");
    expect(panel).toHaveTwStyle({ backgroundColor: "var(--bg-subtle)", borderRadius: "10px" });
    expect(within(panel).getByText("Most room")).toBeTruthy();
    expect(within(panel).getByText("Tracing functions and slices")).toBeTruthy();
  });

  it("draws one progress segment per section, the read ones filled, and says the count", () => {
    renderTile();
    const progress = screen.getByTestId("guide-tile-progress");
    expect(progress.textContent).toBe("Progress1 of 3 sections");
    const bar = within(progress).getByRole("img", { name: "1 of 3 sections done" });
    expect([...bar.children].map(seg => seg.getAttribute("data-done"))).toEqual(["true", "false", "false"]);
    expect(bar.children[0]).toHaveTwStyle({ backgroundColor: "var(--state-mastery)", height: "6px" });
    expect(bar.children[1]).toHaveTwStyle({ backgroundColor: "var(--state-neutral)" });
  });

  it("never fills more segments than there are sections, and words one section in the singular", () => {
    renderTile({ sectionsDone: 5, sectionsTotal: 1 });
    expect(screen.getByRole("img", { name: "1 of 1 section done" }).children).toHaveLength(1);
  });

  it("draws no progress bar when the total is 0 (how far it is read is not known)", () => {
    renderTile({ sectionsDone: 0, sectionsTotal: 0 });
    expect(screen.queryByTestId("guide-tile-progress")).toBeNull();
    expect(screen.queryByText("Progress")).toBeNull();
  });

  it("leaves out Most room for a guide with no section yet", () => {
    renderTile({ mostRoom: null });
    expect(screen.queryByText("Most room")).toBeNull();
  });

  it("shows the four counts in the display face, each worded for its number", () => {
    renderTile();
    expect(["sections", "blocks", "practice", "minutes"].map(figure)).toEqual(["3 Sections", "4 Blocks", "2 Practice", "1 Minute"]);
    const number = screen.getByTestId("guide-tile-minutes").querySelector("dd")!;
    expect(number.className).toContain("h-serif");
    expect(number).toHaveTwStyle({ fontSize: "26px" });
    cleanup();
    renderTile({ counts: { sections: 1, blocks: 1, practice: 1, minutes: 12 } });
    expect(["sections", "blocks", "practice", "minutes"].map(figure)).toEqual(["1 Section", "1 Block", "1 Practice", "12 Minutes"]);
  });

  it("shows no Open guide without somewhere to open it", () => {
    renderTile({}, { openHref: null });
    expect(screen.queryByRole("link", { name: "Open guide" })).toBeNull();
  });

  it("hands a plain click on each link to onNavigate", () => {
    const onNavigate = vi.fn();
    renderTile({}, { onNavigate });
    for (const name of ["New guide", "All guides", "Open guide"]) {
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
    expect(screen.queryByTestId("guide-tile-panel")).toBeNull();
  });
});
