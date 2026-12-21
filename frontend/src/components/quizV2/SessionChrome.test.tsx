// @vitest-environment jsdom
/**
 * What sits above every question (§9.2): where the student is, and which
 * concept this one is about.
 *
 * One rule runs through all of these: the line must not move. A layout that
 * shifts under a student mid-question pulls their eye off the question, so
 * the progress bar animates its fill and not its box.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ConceptChip, QuizProgress, WAGERS, sourceLabel } from "./SessionChrome";

afterEach(cleanup);

describe("progress", () => {
  it("announces where the student is", () => {
    render(<QuizProgress done={3} total={12} />);
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "3");
    expect(bar).toHaveAttribute("aria-valuemin", "0");
    expect(bar).toHaveAttribute("aria-valuemax", "12");
    expect(bar).toHaveAccessibleName("Question 4 of 12");
  });

  it("draws a short bar per question at the line's right end, with the count beside them", () => {
    render(<QuizProgress done={3} total={12} kind="Data & graphs" />);
    const bar = screen.getByRole("progressbar");
    const steps = screen.getByTestId("quiz-v2-progress-steps");
    expect(bar).toContainElement(steps);
    expect(steps.children).toHaveLength(12);
    // Three behind, on the fourth.
    expect([...steps.children].map((s) => s.getAttribute("data-state")).slice(2, 5)).toEqual([
      "done",
      "current",
      "todo",
    ]);
    expect(steps.children[0]).toHaveClass("h-1.5", "w-6", "rounded-full", "bg-accent");
    expect(screen.getByTestId("quiz-v2-progress-label")).toHaveTextContent(/^4\/12$/);
    // The line: the kind and the concept on the left, the dots last.
    expect(screen.getByTestId("quiz-v2-progress").lastElementChild).toBe(bar);
  });

  it("does not announce a question past the end", () => {
    render(<QuizProgress done={12} total={12} />);
    expect(screen.getByRole("progressbar")).toHaveAccessibleName("Question 12 of 12");
  });

  it("says which question, and counts how many are behind it", () => {
    // On question 2 with its verdict in: still "Question 2", two done.
    render(<QuizProgress position={1} done={2} total={5} />);
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAccessibleName("Question 2 of 5");
    expect(bar).toHaveAttribute("aria-valuenow", "2");
  });

  it("says the retry round once, in the count", () => {
    render(<QuizProgress position={0} done={0} total={2} retry />);
    expect(screen.getByRole("progressbar")).toHaveAccessibleName("Retry 1 of 2");
    expect(screen.getByTestId("quiz-v2-progress-label")).toHaveTextContent("Retry 1/2");
    // No second "Retry round" chip on the left.
    expect(screen.getByTestId("quiz-v2-meta").textContent).toBe("");
  });

  it("survives a session with no items", () => {
    render(<QuizProgress done={0} total={0} />);
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
  });

  it("carries the question's kind and its concept, and nothing else, on the left", () => {
    render(<QuizProgress done={0} total={3} kind="Sort" chip={<ConceptChip name="Mitosis" />} />);
    const meta = screen.getByTestId("quiz-v2-meta");
    expect(meta.children).toHaveLength(2);
    expect(screen.getByTestId("quiz-v2-type-name")).toHaveTextContent("Sort");
    expect(screen.getByTestId("quiz-v2-concept")).toHaveTextContent("Mitosis");
  });
});


describe("the concept chip", () => {
  it("is the house chip, with a dot AND the name", () => {
    render(<ConceptChip name="Mitosis" color="var(--state-progress)" />);
    const chip = screen.getByTestId("quiz-v2-concept");
    expect(chip.className).toContain("chip");
    expect(chip).toHaveTextContent("Mitosis");
    expect(chip.querySelector("[aria-hidden=true]")).not.toBeNull();
  });
});

describe("how sure (§9.2)", () => {
  it("has three answers, in the order their keys run", () => {
    expect(WAGERS.map((w) => w.value)).toEqual(["unsure", "fairly", "certain"]);
    expect(WAGERS.map((w) => w.key)).toEqual(["1", "2", "3"]);
  });
});

describe("where a question came from (§6.2 step 4)", () => {
  it("names the document and where in it", () => {
    expect(sourceLabel("material", "Lecture 7", "slide 5")).toBe("Lecture 7, slide 5");
  });

  it("says General practice rather than nothing", () => {
    expect(sourceLabel("general")).toBe("General practice");
  });

  it("says Course syllabus for a catalog item", () => {
    expect(sourceLabel("catalog")).toBe("Course syllabus");
  });

  it("falls back rather than rendering a bare comma", () => {
    expect(sourceLabel("material")).toBe("Your material");
  });

  it("never calls the course's or a classmate's material the student's own", () => {
    // Trov #172 (F7): the chip said "Your material" for every untitled
    // passage, a classmate's upload and the course's slides included.
    expect(sourceLabel("material", null, null, "course_material")).toBe("Course material");
    expect(sourceLabel("material", null, null, "class_upload")).toBe("Class material");
    expect(sourceLabel("material", null, null, "your_notes")).toBe("Your notes");
    expect(sourceLabel("material", null, null, "your_work")).toBe("Your work");
    // A title still wins: it names the document itself.
    expect(sourceLabel("material", "Lecture 7", null, "course_material")).toBe("Lecture 7");
  });
});

describe("anchors a journey can hold on to (docs/frontend-testids.md)", () => {
  it("names the progress line", () => {
    render(<QuizProgress done={3} total={12} />);
    expect(screen.getByTestId("quiz-v2-progress")).toBeInTheDocument();
    expect(screen.getByTestId("quiz-v2-meta")).toBeInTheDocument();
  });
});
