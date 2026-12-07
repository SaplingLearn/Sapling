// @vitest-environment jsdom
/**
 * The frame around every question (Phase 3 step 3; §9.2, §9.4, §9.5).
 *
 * One rule runs through all of these: the frame must not move. A layout that
 * shifts under a student mid-question pulls their eye off the question, so
 * the stopwatch keeps its width when hidden, the XP chip is absent rather
 * than empty, and the progress bar animates its fill and not its box.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  QuizProgress,
  QuizSourceChip,
  QuizStopwatch,
  QuizWagerBar,
  QuizXpChip,
  WAGERS,
} from "./SessionChrome";

afterEach(cleanup);

describe("progress", () => {
  it("announces where the student is", () => {
    render(<QuizProgress done={3} total={12} />);
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "3");
    expect(bar).toHaveAttribute("aria-valuemax", "12");
    expect(bar).toHaveAccessibleName("Question 4 of 12");
  });

  it("does not announce a question past the end", () => {
    render(<QuizProgress done={12} total={12} />);
    expect(screen.getByRole("progressbar")).toHaveAccessibleName(
      "Question 12 of 12",
    );
  });

  it("says which question, and fills by how many are behind it", () => {
    // On question 2 with its verdict in: still "Question 2", two filled.
    render(<QuizProgress position={1} done={2} total={5} />);
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAccessibleName("Question 2 of 5");
    expect(bar).toHaveAttribute("aria-valuenow", "2");
  });

  it("counts the retry round as its own", () => {
    render(<QuizProgress position={0} done={0} total={2} retry />);
    expect(screen.getByRole("progressbar")).toHaveAccessibleName("Retry 1 of 2");
  });

  it("survives a session with no items", () => {
    render(<QuizProgress done={0} total={0} />);
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
  });
});

describe("the stopwatch (§9.5)", () => {
  const props = {
    elapsedMs: 65_000,
    paused: false,
    hidden: false,
    pace: "on-track" as const,
    onToggleHidden: () => undefined,
    onTogglePaused: () => undefined,
  };

  it("shows the time", () => {
    render(<QuizStopwatch {...props} />);
    expect(screen.getByText("1:05")).toBeInTheDocument();
  });

  it("offers a way back when hidden, rather than dashes", () => {
    // Dashes read as a clock that broke. The cluster keeps its width
    // either way, so the header does not jump when the student toggles it.
    const { rerender } = render(<QuizStopwatch {...props} />);
    const before = screen.getByTestId("quiz-v2-stopwatch").className;
    rerender(<QuizStopwatch {...props} hidden />);
    expect(screen.getByTestId("quiz-v2-stopwatch").className).toBe(before);
    expect(screen.queryByText("1:05")).toBeNull();
    expect(screen.getByTestId("quiz-v2-stopwatch-show")).toHaveTextContent("Show stopwatch");
  });

  it("offers pause and resume as the opposite of the current state", () => {
    const { rerender } = render(<QuizStopwatch {...props} />);
    expect(screen.getByRole("button", { name: "Pause stopwatch" })).toBeInTheDocument();
    rerender(<QuizStopwatch {...props} paused />);
    expect(screen.getByRole("button", { name: "Resume stopwatch" })).toBeInTheDocument();
  });

  it("says the pace in a word, at a width that never changes", () => {
    // The pace is the whole reason the time is on screen; the word is
    // fixed-width so the buttons beside it do not shuffle as it changes.
    const { rerender } = render(<QuizStopwatch {...props} pace="ahead" />);
    expect(screen.getByText("ahead")).toBeInTheDocument();
    rerender(<QuizStopwatch {...props} pace="on-track" />);
    expect(screen.getByText("on pace").className).toContain("w-12");
  });

  it("calls back when toggled", () => {
    const onToggleHidden = vi.fn();
    const onTogglePaused = vi.fn();
    render(
      <QuizStopwatch {...props} onToggleHidden={onToggleHidden} onTogglePaused={onTogglePaused} />,
    );
    fireEvent.click(screen.getByLabelText("Hide stopwatch"));
    fireEvent.click(screen.getByLabelText("Pause stopwatch"));
    expect(onToggleHidden).toHaveBeenCalledOnce();
    expect(onTogglePaused).toHaveBeenCalledOnce();
  });

  it("does not shout about being over the budget", () => {
    // Being over the suggested time is not an error, and alarm styling on a
    // student who is thinking carefully is the wrong message.
    render(<QuizStopwatch {...props} pace="over" />);
    expect(screen.getByText("over").className).not.toContain("err");
  });
});

describe("the XP chip (§9.4)", () => {
  it("shows the total", () => {
    render(<QuizXpChip total={23_410} enabled />);
    expect(screen.getByText(/23,410 XP/)).toBeInTheDocument();
  });

  it("renders NOTHING when the flag is off", () => {
    // Not "0 XP", which would tell a student they earned nothing rather
    // than that the feature is not on for them.
    const { container } = render(<QuizXpChip total={0} enabled={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows a gain", () => {
    render(<QuizXpChip total={100} delta={118} enabled />);
    expect(screen.getByText("+118")).toBeInTheDocument();
  });

  it("shows a loss without alarm styling", () => {
    // XP going down is decay or a wrong answer — both normal. Red would
    // make a working system look broken.
    render(<QuizXpChip total={100} delta={-40} enabled />);
    const delta = screen.getByText("-40");
    expect(delta).toBeInTheDocument();
    expect(delta.className).not.toContain("err");
  });

  it("omits a zero change rather than showing +0", () => {
    render(<QuizXpChip total={100} delta={0} enabled />);
    expect(screen.queryByText(/[+-]?0$/)).not.toBeInTheDocument();
  });
});

describe("the wager bar (§9.2)", () => {
  it("is a radiogroup, so arrow keys work and the count is announced", () => {
    render(<QuizWagerBar value={null} onChange={() => undefined} />);
    expect(screen.getByRole("radiogroup")).toHaveAccessibleName("How sure are you?");
    expect(screen.getAllByRole("radio")).toHaveLength(WAGERS.length);
  });

  it("says it is required", () => {
    render(<QuizWagerBar value={null} onChange={() => undefined} />);
    expect(screen.getByRole("radiogroup")).toHaveAttribute("aria-required", "true");
  });

  it("marks the chosen one", () => {
    render(<QuizWagerBar value="fairly" onChange={() => undefined} />);
    expect(screen.getByRole("radio", { name: /Fairly sure/ })).toBeChecked();
  });

  it("reports a choice", () => {
    const onChange = vi.fn();
    render(<QuizWagerBar value={null} onChange={onChange} />);
    fireEvent.click(screen.getByRole("radio", { name: /Certain/ }));
    expect(onChange).toHaveBeenCalledWith("certain");
  });

  it("shows the keyboard shortcut beside each", () => {
    render(<QuizWagerBar value={null} onChange={() => undefined} />);
    for (const wager of WAGERS) {
      expect(screen.getByText(wager.key)).toBeInTheDocument();
    }
  });

  it("cannot be changed while disabled", () => {
    const onChange = vi.fn();
    render(<QuizWagerBar value={null} onChange={onChange} disabled />);
    fireEvent.click(screen.getByRole("radio", { name: /Certain/ }));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("the source chip (§6.2 step 4)", () => {
  it("names the document and where in it", () => {
    render(<QuizSourceChip kind="material" docTitle="Lecture 7" locator="slide 5" />);
    expect(screen.getByText("Lecture 7, slide 5")).toBeInTheDocument();
  });

  it("says General practice rather than showing an empty chip", () => {
    // An empty chip reads as a citation that failed to load.
    render(<QuizSourceChip kind="general" />);
    expect(screen.getByText("General practice")).toBeInTheDocument();
  });

  it("says Course syllabus for a catalog item", () => {
    render(<QuizSourceChip kind="catalog" />);
    expect(screen.getByText("Course syllabus")).toBeInTheDocument();
  });

  it("falls back rather than rendering a bare comma", () => {
    render(<QuizSourceChip kind="material" />);
    expect(screen.getByText("Your material")).toBeInTheDocument();
  });
});

describe("anchors a journey can hold on to (docs/frontend-testids.md)", () => {
  // The chrome had no testids at all, so an E2E journey could assert what
  // a question said but never that the clock ran, the progress moved or a
  // wager was offered — the four things §9.2 and §9.5 are actually about.
  it("names the progress bar", () => {
    render(<QuizProgress done={3} total={12} />);
    expect(screen.getByTestId("quiz-v2-progress")).toBeInTheDocument();
  });

  it("names the clock, and its two different switches", () => {
    // Hiding and pausing are different things: hidden still counts.
    render(
      <QuizStopwatch
        elapsedMs={9000}
        paused={false}
        hidden={false}
        pace="on-track"
        onToggleHidden={vi.fn()}
        onTogglePaused={vi.fn()}
      />,
    );
    expect(screen.getByTestId("quiz-v2-stopwatch")).toBeInTheDocument();
    expect(screen.getByTestId("quiz-v2-stopwatch-time")).toHaveTextContent("0:09");
    expect(screen.getByTestId("quiz-v2-stopwatch-pause")).toHaveAccessibleName(
      "Pause stopwatch",
    );
  });

  it("names each wager, by the value the server stores", () => {
    const onChange = vi.fn();
    render(<QuizWagerBar value={null} onChange={onChange} />);
    expect(screen.getByTestId("quiz-v2-wager")).toHaveAttribute("role", "radiogroup");
    fireEvent.click(screen.getByTestId("quiz-v2-wager-certain"));
    expect(onChange).toHaveBeenCalledWith("certain");
  });

  it("names the XP chip, and still renders none when the flag is off", () => {
    const { rerender } = render(<QuizXpChip total={24500} delta={118} enabled />);
    expect(screen.getByTestId("quiz-v2-xp")).toHaveTextContent("24,500 XP");
    rerender(<QuizXpChip total={24500} delta={118} enabled={false} />);
    expect(screen.queryByTestId("quiz-v2-xp")).toBeNull();
  });
});
