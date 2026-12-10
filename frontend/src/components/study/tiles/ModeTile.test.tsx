// @vitest-environment jsdom
/**
 * The Quiz / Flashcards box: its rows top to bottom, what is left out when a
 * row has nothing to say, and that every link is a real one the hub can take
 * over.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: React.forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement>>(function LinkStub(props, ref) {
    return <a ref={ref} {...props} />;
  }),
}));

import { TOOL } from "../hubUi";
import { ModeTile, type ModeTileProps } from "./ModeTile";
import { QuizFigures } from "./tileParts";

afterEach(cleanup);

const QUIZ: ModeTileProps = {
  tool: "quiz",
  title: "Practice quiz",
  meta: "7 concepts",
  tag: { label: "Moves mastery", tone: "accent" },
  row: { label: "Last quiz · Nov 26", name: "Higher-order functions", trailing: <QuizFigures delta={6} deltaOf="Higher-order functions" score={50} />, href: "/quiz/session/s1" },
  primary: { label: "Start quiz", href: "/quiz?course=c1&start=1" },
  secondary: { label: "Adjust", href: "/quiz?course=c1" },
  all: { label: "All quizzes", href: "/quiz?course=c1" },
  onNavigate: () => {},
};

function renderTile(over: Partial<ModeTileProps> = {}) {
  render(<ModeTile {...QUIZ} {...over} />);
  return screen.getByRole("region");
}

describe("ModeTile", () => {
  it("is a box named by the tool's heading, with the tool's glyph tint and its All link", () => {
    const box = renderTile();
    const heading = within(box).getByRole("heading", { level: 2, name: "Quiz" });
    expect(box.getAttribute("aria-labelledby")).toBe(heading.id);
    const glyph = heading.previousElementSibling as HTMLElement;
    expect(glyph.getAttribute("aria-hidden")).toBe("true");
    expect(glyph.style.background).toBe(TOOL.quiz.bg);
    expect(within(box).getByRole("link", { name: "All quizzes" }).getAttribute("href")).toBe("/quiz?course=c1");
  });

  it("names the Flashcards box from the same tool table", () => {
    const box = renderTile({ tool: "cards", all: { label: "All sets", href: "/flashcards?course=c1" } });
    expect(within(box).getByRole("heading", { level: 2, name: "Flashcards" })).toBeTruthy();
    expect(within(box).getByRole("link", { name: "All sets" })).toBeTruthy();
  });

  it("reads top to bottom: header, title, meta, tag, row, actions", () => {
    const box = renderTile();
    const text = [...box.children].map(row => row.textContent?.replace(/\s+/g, " ").trim());
    expect(text).toEqual([
      "QuizAll quizzes",
      "Practice quiz",
      "7 concepts",
      "Moves mastery",
      "Last quiz · Nov 26Higher-order functionsMastery change +6%Score 50%",
      "Start quizAdjust",
    ]);
  });

  it("is the panel box: 18px padding, large radius, hairline border, full height", () => {
    const box = renderTile();
    expect(box).toHaveTwStyle({ padding: "18px", borderRadius: "16px", height: "100%", backgroundColor: "var(--bg-panel)", borderColor: "var(--border)" });
    expect(screen.getByText("Practice quiz")).toHaveTwStyle({ fontSize: "18px" });
  });

  it("tags in the accent or the info chip", () => {
    renderTile();
    expect(screen.getByText("Moves mastery").className).toBe("chip chip--accent");
    cleanup();
    renderTile({ tag: { label: "1 due · about 2 min", tone: "info" } });
    expect(screen.getByText("1 due · about 2 min").className).toBe("chip chip--info");
  });

  it("the row is a link when it leads somewhere, with the mastery change and score at its end", () => {
    renderTile();
    const row = screen.getByTestId("mode-tile-row");
    expect(row.tagName).toBe("A");
    expect(row.getAttribute("href")).toBe("/quiz/session/s1");
    expect(within(row).getByText("Last quiz · Nov 26")).toBeTruthy();
    expect(within(row).getByText("Higher-order functions")).toBeTruthy();
    expect(within(row).getByTitle("Mastery change: Higher-order functions +6%").textContent).toBe("Mastery change +6%");
  });

  it("the row is plain text with no href, and takes any trailing node", () => {
    renderTile({ row: { label: "Set", name: "All of CS101", trailing: "8 cards" } });
    const row = screen.getByTestId("mode-tile-row");
    expect(row.tagName).toBe("DIV");
    expect(row.textContent).toBe("SetAll of CS1018 cards");
  });

  it("leaves out the tag, the row and the secondary action when there are none", () => {
    const box = renderTile({ tag: null, row: null, secondary: null });
    expect(screen.queryByText("Moves mastery")).toBeNull();
    expect(screen.queryByTestId("mode-tile-row")).toBeNull();
    expect(within(box).getAllByRole("link").map(a => a.textContent)).toEqual(["All quizzes", "Start quiz"]);
  });

  it("its actions are links shaped like buttons, the primary one filled", () => {
    renderTile();
    const start = screen.getByRole("link", { name: "Start quiz" });
    const adjust = screen.getByRole("link", { name: "Adjust" });
    expect(start.getAttribute("href")).toBe("/quiz?course=c1&start=1");
    expect(start.className).toContain("btn btn--primary");
    expect(adjust.getAttribute("href")).toBe("/quiz?course=c1");
    expect(adjust.className).toContain("btn");
    expect(adjust.className).not.toContain("btn--primary");
    // Pinned to the bottom of the box, whatever the rows above hold.
    expect(start.parentElement!).toHaveTwStyle({ marginTop: "auto" });
  });

  it("draws an action that opens something over the page as a button, which never navigates", () => {
    const onClick = vi.fn();
    const onNavigate = vi.fn();
    renderTile({ secondary: { label: "Adjust", onClick, testId: "study-quiz-adjust" }, onNavigate });
    expect(screen.queryByRole("link", { name: "Adjust" })).toBeNull();
    const adjust = screen.getByRole("button", { name: "Adjust" });
    expect(adjust).toBe(screen.getByTestId("study-quiz-adjust"));
    expect(adjust.className).toContain("btn");
    expect(adjust.className).not.toContain("btn--primary");
    fireEvent.click(adjust);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("hands a plain click on any link to onNavigate; a modified click stays the browser's", () => {
    const onNavigate = vi.fn();
    renderTile({ onNavigate });
    for (const name of ["All quizzes", "Start quiz", "Adjust"]) {
      const link = screen.getByRole("link", { name });
      expect(fireEvent.click(link, { metaKey: true })).toBe(true);
      expect(fireEvent.click(link)).toBe(false);
      expect(onNavigate).toHaveBeenLastCalledWith(link.getAttribute("href"));
    }
    expect(fireEvent.click(screen.getByTestId("mode-tile-row"))).toBe(false);
    expect(onNavigate).toHaveBeenLastCalledWith("/quiz/session/s1");
    expect(onNavigate).toHaveBeenCalledTimes(4);
  });
});

describe("QuizFigures", () => {
  it("shows a drop with a minus and leaves out what was not recorded", () => {
    const { container } = render(<QuizFigures delta={-4} score={null} />);
    expect(container.textContent).toBe("Mastery change −4%");
    cleanup();
    expect(render(<QuizFigures delta={null} score={82} />).container.textContent).toBe("Score 82%");
  });
});
