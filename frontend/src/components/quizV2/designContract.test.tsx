// @vitest-environment jsdom
/**
 * The house contract the quiz's session screens are built to, pinned.
 *
 * The quiz is one part of Sapling, not its own web app (owner decision,
 * 2026-12-09): its screens are drawn with the app's components, at the
 * app's sizes, in the app's shell. The design handoff's pixel sizes are not
 * a requirement, and nothing here measures them.
 *
 * It asserts SHAPE, not behaviour: the behaviour tests live beside each
 * component and this would only duplicate them. What it catches is the
 * change that is invisible in review and obvious on screen: a hand-rolled
 * chip where `ui/Chip` belongs, a second button height in the action row,
 * the primary action drifting out of last place, a hex or a pixel literal.
 */

import fs from "node:fs";
import path from "node:path";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Feedback, FeedbackCta } from "./Feedback";
import { Keycap, Raised } from "./kit";
import { CheckButton, HINTED_NOTE, HintButton, HowSure, SessionFooter, SkipButton } from "./SessionFooter";
import { ConceptChip, QuizProgress, WAGERS } from "./SessionChrome";
import { COLUMN, COLUMN_STACK, QuizFrame } from "./SessionLayout";
import { CARD } from "./sessionPanes";
import { OptionRow } from "./types/OptionRow";
import type { QuizV2AnswerResult } from "@/lib/quizV2/types";

afterEach(cleanup);

/** The session's own files: everything on `/quiz/session/:id` but the type
 *  renderers and the summary body. */
const FILES = [
  "QuizV2Root.tsx",
  "QuizV2Screen.tsx",
  "QuizSessionRoute.tsx",
  "sessionPanes.tsx",
  "finishPanes.tsx",
  "QuizV2Loading.tsx",
  "QuizV2Session.tsx",
  "SessionLayout.tsx",
  "SessionChrome.tsx",
  "SessionFooter.tsx",
  "Feedback.tsx",
  "panels.tsx",
  "QuizV2States.tsx",
  "QuizV2ResumeRail.tsx",
  "kit.tsx",
];
const read = (name: string) => fs.readFileSync(path.resolve(__dirname, name), "utf8");

/** The last button in a row: where the one primary action goes. */
const lastButton = (row: HTMLElement) => [...row.querySelectorAll("button")].at(-1);
/** Source with its comments taken out: prose may name what code may not. */
const code = (name: string) =>
  read(name)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const result = (over: Partial<QuizV2AnswerResult> = {}): QuizV2AnswerResult =>
  ({
    outcome: "correct",
    credit: 1,
    feedback: { verdict: "correct", explanation: "", parts: [] },
    mastery: [],
    can_try_again: false,
    ...over,
  }) as QuizV2AnswerResult;

describe("the frame", () => {
  it("is a page in the shell, with one column for every state", () => {
    render(
      <QuizFrame screen="summary" title="Recursion" exit={{ label: "Quiz", href: "/quiz" }}>
        <p>body</p>
      </QuizFrame>,
    );
    expect(screen.getByTestId("quiz-v2-root")).toHaveClass("flex", "min-h-full", "flex-col", "bg-bg");
    expect(`${COLUMN} ${COLUMN_STACK}`).toBe(
      "mx-auto w-full max-w-200 px-8 max-md:px-5 flex min-w-0 flex-1 flex-col gap-4 pt-6 pb-14",
    );
    expect(screen.getByTestId("quiz-v2-column")).toHaveClass(...COLUMN.split(" "), ...COLUMN_STACK.split(" "));
  });

  it("has no focus mode left in it", () => {
    for (const name of FILES) {
      expect(code(name), name).not.toMatch(/data-quiz-session|h-dvh|absolute inset-0|data-bands/);
    }
    const globals = fs.readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8");
    expect(globals).not.toContain("data-quiz-session");
  });
});

describe("the question card", () => {
  it("is the house card, at the card's inset", () => {
    expect(CARD.split(" ")).toEqual(expect.arrayContaining(["card", "p-6", "max-md:p-4"]));
  });

  it("sets the prompt the way the Tutor sets a question", () => {
    // `learn/question/QuestionCard`: the serif at `text-xl`/600, 1.4.
    const source = code("QuizV2Session.tsx");
    expect(source).toContain("font-serif text-xl leading-[1.4] font-semibold");
  });
});

describe("the answer row", () => {
  it("is the house answer row, not a quiz-only look-alike", () => {
    render(<OptionRow letter="A" text="Cohesin" state="default" testid="opt" />);
    expect(screen.getByTestId("opt")).toHaveClass("answer-option");
  });
});

describe("the quiz's button", () => {
  it("is the house button at the house sizes, with no height of its own", () => {
    const { rerender } = render(<Raised>Check</Raised>);
    const button = () => screen.getByRole("button");
    expect(button()).toHaveClass("btn");
    expect(button().className).not.toMatch(/\bh-\d|min-h-/);
    rerender(<Raised size="sm">Check</Raised>);
    expect(button()).toHaveClass("btn", "btn--sm");
    rerender(<Raised size="lg">Check</Raised>);
    expect(button()).toHaveClass("btn", "btn--lg");
    rerender(<Raised tone="accent" fill="solid">Check</Raised>);
    expect(button()).toHaveClass("btn", "btn--primary");
  });
});

describe("the action row", () => {
  const row = () =>
    render(
      <SessionFooter leading={<HowSure value={null} onChange={() => undefined} />}>
        <HintButton taken={1} onUse={() => undefined} data-testid="quiz-v2-hint" />
        <SkipButton open={false} onSkip={() => undefined} />
        <CheckButton ready onCheck={() => undefined} />
      </SessionFooter>,
    );

  it("runs: how sure, a spacer, the hint, the ghost opt-out, the primary LAST", () => {
    row();
    const footer = screen.getByTestId("quiz-v2-footer");
    const order = [...footer.querySelectorAll("[data-testid]")]
      .map((el) => el.getAttribute("data-testid"))
      .filter((id) => ["quiz-v2-wager", "quiz-v2-hint", "quiz-v2-skip", "quiz-v2-check"].includes(id!));
    expect(order).toEqual(["quiz-v2-wager", "quiz-v2-hint", "quiz-v2-skip", "quiz-v2-check"]);
    expect(lastButton(footer)).toBe(screen.getByTestId("quiz-v2-check"));
    // The buttons are one group at the row's end, so a narrow row breaks
    // between "How sure?" and the buttons and never between two buttons.
    expect(screen.getByTestId("quiz-v2-check").parentElement).toBe(screen.getByTestId("quiz-v2-hint").parentElement);
    expect(footer.lastElementChild).toHaveClass("ml-auto", "justify-end");
    expect(screen.getByTestId("quiz-v2-check")).toHaveClass("btn--primary");
    expect(screen.getByTestId("quiz-v2-skip")).toHaveClass("btn--ghost");
  });

  it("keeps every button at the one house height", () => {
    row();
    const footer = screen.getByTestId("quiz-v2-footer");
    for (const id of ["quiz-v2-hint", "quiz-v2-skip", "quiz-v2-check"]) {
      const button = within(footer).getByTestId(id);
      expect(button, id).toHaveClass("btn");
      expect(button.className, id).not.toMatch(/btn--(sm|lg|xl)|\bh-\d/);
    }
  });

  it("puts the way forward where Check was, the same button", () => {
    render(
      <SessionFooter>
        <FeedbackCta result={result()} onNext={() => undefined} />
      </SessionFooter>,
    );
    const next = screen.getByTestId("quiz-v2-next");
    expect(lastButton(screen.getByTestId("quiz-v2-footer"))).toBe(next);
    expect(next).toHaveClass("btn", "btn--primary", "min-w-24");
    cleanup();
    render(<CheckButton ready onCheck={() => undefined} />);
    expect(screen.getByTestId("quiz-v2-check")).toHaveClass("btn", "btn--primary", "min-w-24");
  });
});

describe("how sure (§6.4)", () => {
  it("is the house segmented control, under a label a student can see", () => {
    render(<HowSure value="fairly" onChange={() => undefined} />);
    const group = screen.getByRole("radiogroup", { name: "How sure?" });
    expect(group).toHaveClass("seg");
    expect(screen.getByText("How sure?")).toBeVisible();
    expect(within(group).getAllByRole("radio")).toHaveLength(WAGERS.length);
    expect(screen.getByTestId("quiz-v2-wager-fairly")).toBeChecked();
  });

  it("keeps only Unsure once a hint has been taken, and has the words for why", () => {
    render(<HowSure value="unsure" onChange={() => undefined} hinted />);
    expect(screen.getByTestId("quiz-v2-wager-unsure")).not.toHaveAttribute("aria-disabled");
    expect(screen.getByTestId("quiz-v2-wager-fairly")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("quiz-v2-wager-certain")).toHaveAttribute("aria-disabled", "true");
    expect(HINTED_NOTE).toBe("Hints used: wager set to Unsure.");
  });

  it("carries no stake text at all, on any option", () => {
    // A wager stakes nothing here. A field that does not exist cannot be
    // rendered by accident.
    for (const wager of WAGERS) {
      expect(wager).not.toHaveProperty("stake");
    }
  });
});

describe("hints", () => {
  it("counts them once on the button, as the house dots", () => {
    render(<HintButton taken={2} onUse={() => undefined} data-testid="quiz-v2-hint" />);
    const dots = within(screen.getByTestId("quiz-v2-hint")).getByRole("img", {
      name: "2 of 3 hints used",
    });
    expect(dots).toBeInTheDocument();
  });
});

describe("chips and key caps", () => {
  it("draws the concept as the house chip", () => {
    render(<ConceptChip name="Mitosis" />);
    expect(screen.getByTestId("quiz-v2-concept")).toHaveClass("chip");
  });

  it("has one key cap", () => {
    render(<Keycap>Enter</Keycap>);
    expect(screen.getByText("Enter").tagName).toBe("KBD");
    const kbds = FILES.filter((name) => /<kbd\b/.test(code(name)));
    expect(kbds).toEqual(["kit.tsx"]);
  });
});

describe("the progress line (the Flashcards review's)", () => {
  it("says which question you are ON, one-indexed, not a score", () => {
    render(<QuizProgress done={0} total={28} />);
    expect(screen.getByText("Question 1 of 28")).toHaveClass("tabular-nums");
    expect(screen.getByTestId("quiz-v2-meta")).toHaveClass("text-sm", "text-text-muted");
  });

  it("is one 6px rounded bar on the soft ground, filled in the brand green", () => {
    render(<QuizProgress done={7} total={28} />);
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveClass("h-1.5", "rounded-full", "bg-bg-soft");
    expect(screen.getByTestId("quiz-v2-progress-fill")).toHaveClass("bg-brand-forest");
  });

  it("never runs past the total on the last question", () => {
    render(<QuizProgress done={28} total={28} />);
    expect(screen.getByText("Question 28 of 28")).toBeInTheDocument();
  });
});

describe("the verdict", () => {
  it.each([
    ["correct", "border-positive/40", "bg-positive/10"],
    ["wrong", "border-state-struggle/40", "bg-state-struggle/10"],
    ["partial", "border-warn/40", "bg-warn-soft"],
  ] as const)("%s is a soft tint with a border, an icon and words", (outcome, border, tint) => {
    render(<Feedback result={result({ outcome })} />);
    const banner = screen.getByTestId("quiz-v2-feedback");
    expect(banner).toHaveClass("border", border, tint);
    expect(banner.querySelector("[role=img]")).not.toBeNull();
    expect(screen.getByTestId("quiz-v2-verdict").textContent).not.toBe("");
  });
});

describe("the house's tokens, and nothing else", () => {
  it.each(FILES)("%s has no hex, no pixel literal and no quiz-only colour", (name) => {
    const source = code(name);
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(source).not.toMatch(/\[[^\]]*\d+px[^\]]*\]/);
    expect(source).not.toMatch(/--quiz-(right|wrong|part|wait|progress)|--surface-/);
    expect(source).not.toMatch(/\b(px-page-x|py-page-y|gap-y-section|gap-stack)\b/);
  });
});
