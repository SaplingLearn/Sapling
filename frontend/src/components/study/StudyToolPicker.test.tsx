// @vitest-environment jsdom
/**
 * "Or study your own way": four radio cards and one bar, reached only through
 * `StudyToolSetup` (./setup/types.ts). Fake setups here, never the real tool
 * modules: this pins the hub's half of the contract.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import type { AnyToolSetup } from "./setup";
import type { StudyToolId, StudyToolSetup, ToolContext, ToolSetupDialogProps } from "./setup/types";
import { cardsWithReviews, StudyToolPicker } from "./StudyToolPicker";

type Len = { n: number };
const start = vi.fn();
const navigate = vi.fn();

function FakeDialog({ open, onClose, settings, onSave }: ToolSetupDialogProps<Len>) {
  if (!open) return <span data-testid="fake-dialog-mounted" />;
  return (
    <div role="dialog" aria-label="Quiz setup" data-testid="study-setup-quiz">
      <button type="button" onClick={() => { onSave({ n: settings.n + 1 }); onClose(); }}>Save for next time</button>
    </div>
  );
}

function fake(id: StudyToolId, over: Partial<StudyToolSetup<Len>> = {}): AnyToolSetup {
  return {
    id,
    title: id.toUpperCase(),
    purpose: `Purpose of ${id}`,
    defaults: () => ({ n: 10 }),
    normalize: saved => (saved && typeof saved === "object" && "n" in saved ? (saved as Len) : null),
    rows: s => ({
      first: {
        kind: "choice", key: "length", label: "Length",
        choices: [10, 11, 12].map(n => ({ key: String(n), label: String(n), sub: "questions" })),
        value: String(s.n), pick: (cur, choice) => ({ ...cur, n: Number(choice) }),
      },
      second: [{ kind: "note", key: "about", label: "About", note: `Note for ${id}` }],
    }),
    summary: (s, ctx) => `${ctx.exam?.title ?? "Whole course"} · ${s.n} questions`,
    startLabel: () => `Start ${id}`,
    useStart: () => ({ start: () => start(id), busy: false, error: null }),
    Dialog: null,
    ...over,
  };
}

const CTX: ToolContext = {
  userId: "u1", courseId: "c1", courseLabel: "CS101", exam: { id: "e2", title: "Exam 2" },
  scopeConceptIds: ["a", "b"], returnTo: "/study?course=c1&exam=e2", onNavigate: navigate,
};
const TOOLS = [
  fake("quiz", { Dialog: FakeDialog }),
  fake("cards"),
  fake("guide", { changeHref: () => "/study/guide?course=c1", changeLabel: () => "New guide", useStart: () => ({ start, busy: false, error: "That guide could not open." }) }),
  fake("clov", { changeHref: (_c, settings) => (settings.n === 0 ? null : "/learn?view=new-plan"), changeLabel: () => "Past chats" }),
];
const STATUS = { quiz: "Last score 50%", cards: "5 to review · 24 cards", guide: "Section 2 of 3", clov: "No chats yet" };
const PAGES = { quiz: { label: "All quizzes", href: "/quiz?course=c1" }, cards: { label: "All sets", href: "/flashcards?course=c1" } };

const renderPicker = (tools = TOOLS) => render(<StudyToolPicker tools={tools} ctx={CTX} status={STATUS} pages={PAGES} />);
const radios = () => within(screen.getByRole("radiogroup", { name: "Or study your own way" })).getAllByRole("radio");
const bar = () => screen.getByTestId("study-tool-bar");

beforeEach(() => { start.mockReset(); navigate.mockReset(); });
afterEach(() => { cleanup(); window.sessionStorage.clear(); window.localStorage.clear(); });

describe("StudyToolPicker", () => {
  it("draws a radio card per tool, with its title, purpose and status, the first picked", () => {
    renderPicker();
    expect(screen.getByTestId("study-tools")).toBe(screen.getByRole("region", { name: "Or study your own way" }));
    expect(radios().map(r => r.dataset.testid)).toEqual(["study-tool-quiz", "study-tool-cards", "study-tool-guide", "study-tool-clov"]);
    expect(radios().map(r => r.getAttribute("aria-checked"))).toEqual(["true", "false", "false", "false"]);
    // Only the picked card is in the tab order.
    expect(radios().map(r => r.tabIndex)).toEqual([0, -1, -1, -1]);
    // The radio is named by its title and purpose and described by its status.
    expect(screen.getByTestId("study-tool-cards").textContent).toBe("CARDSPurpose of cards");
    const cards = screen.getByTestId("study-tool-cards");
    expect(document.getElementById(cards.getAttribute("aria-describedby")!)!.textContent).toBe("5 to review · 24 cards");
  });

  it("puts each tool's own page in its card, beside the radio, never inside it", () => {
    renderPicker();
    expect(screen.queryByRole("navigation")).toBeNull();
    const quizCard = screen.getByTestId("study-tool-quiz").parentElement!;
    const link = within(quizCard).getByRole("link", { name: "All quizzes" });
    expect(link).toBe(screen.getByTestId("study-tool-home-quiz"));
    expect(link.getAttribute("href")).toBe("/quiz?course=c1");
    expect(within(screen.getByTestId("study-tool-cards").parentElement!).getByRole("link", { name: "All sets" })).toBeTruthy();
    // No radio holds a link (axe nested-interactive), and a tool with no page has none.
    for (const radio of radios()) expect(within(radio).queryByRole("link")).toBeNull();
    expect(within(screen.getByTestId("study-tool-clov").parentElement!).queryByRole("link")).toBeNull();
    // Following it goes through the hub's fade and leaves the pick alone.
    fireEvent.click(link);
    expect(navigate).toHaveBeenCalledWith("/quiz?course=c1");
    fireEvent.click(screen.getByTestId("study-tool-cards"));
    fireEvent.click(screen.getByTestId("study-tool-home-quiz"));
    expect(screen.getByTestId("study-tool-cards").getAttribute("aria-checked")).toBe("true");
  });

  it("the bar follows the pick: its title, its line, its rows, Start and More options", () => {
    renderPicker();
    expect(within(bar()).getByText("QUIZ")).toBeTruthy();
    expect(screen.getByTestId("study-tool-summary").textContent).toBe("Exam 2 · 10 questions");
    expect(screen.getByTestId("study-tool-change").textContent).toBe("More options");
    const length = within(bar()).getByRole("radiogroup", { name: "Length" });
    expect(within(length).getAllByRole("radio").map(r => r.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    expect(screen.getByTestId("study-tool-note-about").textContent).toBe("Note for quiz");
    expect(screen.getByTestId("study-tool-start").textContent).toBe("Start quiz");
    fireEvent.click(screen.getByTestId("study-tool-start"));
    expect(start).toHaveBeenCalledWith("quiz");

    fireEvent.click(screen.getByTestId("study-tool-guide"));
    expect(screen.getByTestId("study-tool-guide").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("study-tool-start").textContent).toBe("Start guide");
    expect(screen.getByTestId("study-tool-change").textContent).toBe("New guide");
    // A tool that cannot start yet says why, quietly, and Start waits.
    expect(screen.getByTestId("study-tool-error").textContent).toBe("That guide could not open.");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("study-tool-start")).toHaveProperty("disabled", true);
    // What Start runs and the note are live regions, so a change is announced.
    expect(screen.getByTestId("study-tool-summary").getAttribute("aria-live")).toBe("polite");
    expect(screen.getByTestId("study-tool-error").getAttribute("aria-live")).toBe("polite");
  });

  it("an error a press brings back is a note too, and Start stays pressable", () => {
    function useFoundNothing() {
      const [error, setError] = React.useState<string | null>(null);
      return { start: () => setError("Nothing in this selection is due right now."), busy: false, error };
    }
    renderPicker([fake("cards", { useStart: useFoundNothing })]);
    fireEvent.click(screen.getByTestId("study-tool-start"));
    expect(screen.getByTestId("study-tool-error").textContent).toBe("Nothing in this selection is due right now.");
    expect(screen.getByTestId("study-tool-start")).toHaveProperty("disabled", false);
  });

  it("arrow keys move the pick and the focus, wrapping; Home and End jump", () => {
    renderPicker();
    radios()[0].focus();
    fireEvent.keyDown(radios()[0], { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByTestId("study-tool-cards"));
    expect(screen.getByTestId("study-tool-cards").getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByTestId("study-tool-guide"));
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement).toBe(screen.getByTestId("study-tool-clov"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByTestId("study-tool-quiz"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(screen.getByTestId("study-tool-clov"));
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(screen.getByTestId("study-tool-quiz").getAttribute("aria-checked")).toBe("true");
  });

  it("remembers the pick for the tab, and falls back to the first tool when that one is not on offer", () => {
    renderPicker();
    fireEvent.click(screen.getByTestId("study-tool-cards"));
    cleanup();
    renderPicker();
    expect(screen.getByTestId("study-tool-cards").getAttribute("aria-checked")).toBe("true");
    cleanup();
    renderPicker(TOOLS.filter(t => t.id !== "cards"));
    expect(screen.getByTestId("study-tool-quiz").getAttribute("aria-checked")).toBe("true");
  });

  it("a tile saves the setting at once, for this student, course and tool", () => {
    renderPicker();
    const length = within(bar()).getByRole("radiogroup", { name: "Length" });
    fireEvent.click(within(length).getByRole("radio", { name: "12 questions" }));
    expect(screen.getByTestId("study-tool-summary").textContent).toBe("Exam 2 · 12 questions");
    expect(JSON.parse(window.localStorage.getItem("sapling.study.tool.v1:u1:c1:quiz")!)).toEqual({ n: 12 });
    // Arrow keys move the choice and the focus, wrapping.
    const radiosIn = within(length).getAllByRole("radio");
    radiosIn[2].focus();
    fireEvent.keyDown(radiosIn[2], { key: "ArrowRight" });
    expect(document.activeElement).toBe(within(length).getAllByRole("radio")[0]);
    expect(screen.getByTestId("study-tool-summary").textContent).toBe("Exam 2 · 10 questions");
  });

  it("every tool's bar has the same two rows, so switching never changes its shape", () => {
    renderPicker();
    for (const id of ["quiz", "cards", "guide", "clov"] as const) {
      fireEvent.click(screen.getByTestId(`study-tool-${id}`));
      expect(within(bar()).getAllByRole("radiogroup")).toHaveLength(1);
      expect(screen.getByTestId("study-tool-note-about").textContent).toBe(`Note for ${id}`);
    }
  });

  it("More options opens the tool's dialog (mounted once it is reached), and a save carries into the bar", () => {
    renderPicker();
    const change = screen.getByTestId("study-tool-change");
    expect(screen.queryByTestId("fake-dialog-mounted")).toBeNull();
    fireEvent.pointerEnter(change);
    expect(screen.getByTestId("fake-dialog-mounted")).toBeTruthy();
    fireEvent.click(change);
    fireEvent.click(within(screen.getByTestId("study-setup-quiz")).getByRole("button", { name: "Save for next time" }));
    expect(screen.getByTestId("study-tool-summary").textContent).toBe("Exam 2 · 11 questions");
    // Saved per student, course and tool.
    expect(JSON.parse(window.localStorage.getItem("sapling.study.tool.v1:u1:c1:quiz")!)).toEqual({ n: 11 });
  });

  it("a tool with no dialog opens More options through its link, through the hub's fade", () => {
    renderPicker();
    fireEvent.click(screen.getByTestId("study-tool-clov"));
    const change = screen.getByTestId("study-tool-change");
    expect(change.tagName).toBe("A");
    expect(change.textContent).toBe("Past chats");
    fireEvent.click(change);
    expect(navigate).toHaveBeenCalledWith("/learn?view=new-plan");
  });

  it("a link that has nothing for these settings hides More options", () => {
    window.localStorage.setItem("sapling.study.tool.v1:u1:c1:clov", JSON.stringify({ n: 0 }));
    renderPicker();
    fireEvent.click(screen.getByTestId("study-tool-clov"));
    expect(screen.queryByTestId("study-tool-change")).toBeNull();
  });

  it("with reviews due the Flashcards card says so, and Review now opens the queue without picking the card", () => {
    const open = vi.fn();
    render(<StudyToolPicker tools={TOOLS} ctx={CTX} status={STATUS} pages={PAGES} review={{ due: 3, open }} />);
    expect(screen.getByTestId("study-tool-status-cards")).toHaveTextContent("3 reviews due · ~ 6 min");
    expect(screen.queryByTestId("study-tool-home-cards")).toBeNull();
    const button = screen.getByTestId("study-tool-review");
    expect(button).toHaveTextContent("Review now");
    expect(button).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(button);
    expect(open).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("study-tool-cards")).toHaveAttribute("aria-checked", "false");
    // The other cards keep their own status and page.
    expect(screen.getByTestId("study-tool-status-quiz")).toHaveTextContent("Last score 50%");
    expect(screen.getByTestId("study-tool-home-quiz")).toHaveTextContent("All quizzes");
  });

  it("when the last review is answered, the focus Review now held moves to the card's own page", () => {
    const open = vi.fn();
    const { rerender } = render(<StudyToolPicker tools={TOOLS} ctx={CTX} status={STATUS} pages={PAGES} review={{ due: 1, open }} />);
    screen.getByTestId("study-tool-review").focus(); // the review modal hands it back on close
    rerender(<StudyToolPicker tools={TOOLS} ctx={CTX} status={STATUS} pages={PAGES} review={{ due: 0, open }} />);
    expect(screen.queryByTestId("study-tool-review")).toBeNull();
    expect(screen.getByTestId("study-tool-home-cards")).toHaveFocus();
  });

  it("Review now going while the focus is elsewhere leaves the focus where it is", () => {
    const open = vi.fn();
    const { rerender } = render(<StudyToolPicker tools={TOOLS} ctx={CTX} status={STATUS} pages={PAGES} review={{ due: 1, open }} />);
    const quiz = screen.getByTestId("study-tool-quiz");
    quiz.focus();
    rerender(<StudyToolPicker tools={TOOLS} ctx={CTX} status={STATUS} pages={PAGES} review={{ due: 0, open }} />);
    expect(quiz).toHaveFocus();
  });

  it("with no page to hand it to, the focus goes to the Flashcards card", () => {
    const open = vi.fn();
    const pages = { ...PAGES, cards: undefined };
    const { rerender } = render(<StudyToolPicker tools={TOOLS} ctx={CTX} status={{ ...STATUS, cards: undefined }} pages={pages} review={{ due: 1, open }} />);
    screen.getByTestId("study-tool-review").focus();
    rerender(<StudyToolPicker tools={TOOLS} ctx={CTX} status={{ ...STATUS, cards: undefined }} pages={pages} review={{ due: 0, open }} />);
    expect(screen.getByTestId("study-tool-cards")).toHaveFocus();
  });

  it("with nothing due the Flashcards card is as it was", () => {
    render(<StudyToolPicker tools={TOOLS} ctx={CTX} status={STATUS} pages={PAGES} review={{ due: 0, open: vi.fn() }} />);
    expect(screen.getByTestId("study-tool-status-cards")).toHaveTextContent("5 to review · 24 cards");
    expect(screen.getByTestId("study-tool-home-cards")).toHaveTextContent("All sets");
    expect(screen.queryByTestId("study-tool-review")).toBeNull();
  });
});

describe("cardsWithReviews", () => {
  const page = { label: "All sets", href: "/flashcards" };
  it("one review reads in the singular", () => {
    expect(cardsWithReviews({ due: 1, open: () => {} }, "24 cards", page).status).toBe("1 review due · ~ 2 min");
  });
  it("no queue, or none due, keeps the card's own line and page", () => {
    expect(cardsWithReviews(undefined, "24 cards", page)).toEqual({ status: "24 cards", page });
    expect(cardsWithReviews({ due: 0, open: () => {} }, "24 cards", page)).toEqual({ status: "24 cards", page });
  });
});
