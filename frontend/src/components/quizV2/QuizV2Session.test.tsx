// @vitest-environment jsdom
/**
 * One question, assembled (Phase 3; spec §9.2).
 *
 * The other test files check each piece alone. This one checks that they
 * fit — which is where the bugs actually are, because every one of them is
 * a disagreement between two pieces that each pass their own tests:
 *
 * - the type says "answered" but Check stays dark because the wager is not
 *   in yet;
 * - Enter fires the hint shortcut because the student was typing;
 * - the renderer is handed the key while Try again is still on offer;
 * - focus is lost after Next and a keyboard user is dropped at the top of
 *   the page with no idea what happened.
 */
import { cleanup, fireEvent, render as renderBare, screen, within } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { ToastProvider } from "@/components/ToastProvider";

import type { QuizV2SessionProps } from "./QuizV2Session";
import { QuizV2Session, isTyping } from "./QuizV2Session";
import { initialState } from "@/lib/quizV2/machine";
import type { QuizV2State } from "@/lib/quizV2/machine";
import type { QuizV2AnswerResult, QuizV2Item } from "@/lib/quizV2/types";

afterEach(() => cleanup());

/** In the app's toast provider, as the root layout mounts it: the session
 *  says its one-line explanations through `useToast()`. */
/** The last button in the action row: where the one primary action goes.
 *  (The buttons are a group inside the row, so the row's own last child is
 *  that group.) */
const lastButton = (row: HTMLElement) => [...row.querySelectorAll("button")].at(-1);

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: ToastProvider });

/** The app's toasts on screen, as text. */
const toasts = () =>
  [...document.querySelectorAll("[aria-live=polite][aria-atomic=true] [role=status]")].map(
    (el) => el.firstElementChild?.textContent ?? "",
  );

const ITEM = {
  id: "qi_1",
  session_id: "qs_1",
  position: 0,
  type: "mc",
  difficulty: "medium",
  payload: { prompt: "Which organelle makes ATP?", options: ["Nucleus", "Mitochondrion"] },
  recommended_ms: 45000,
  responses: [],
} as unknown as QuizV2Item;

function state(over: Partial<QuizV2State> = {}): QuizV2State {
  return {
    ...initialState,
    sessionId: "qs_1",
    phase: "answering",
    items: [ITEM],
    index: 0,
    ...over,
  };
}

/** A question with another after it, so there is somewhere to skip to. */
const TWO = [ITEM, { ...ITEM, id: "qi_2", position: 1 }];

function result(over: Partial<QuizV2AnswerResult> = {}): QuizV2AnswerResult {
  return {
    outcome: "wrong",
    credit: 0,
    feedback: { verdict: "wrong", explanation: "It is the mitochondrion.", parts: [] },
    key: { correct: 1 },
    mastery: { moved: true, concepts: [] },
    can_try_again: false,
    ...over,
  } as QuizV2AnswerResult;
}

function props(over: Partial<QuizV2State> = {}): QuizV2SessionProps {
  return {
    state: state(over),
    dispatch: vi.fn(),
    title: "Cell respiration",
    exit: { label: "Quiz", href: "/quiz" },
    onCheck: vi.fn(),
    onHint: vi.fn(),
    onSkip: vi.fn(),
    onTryAgain: vi.fn(),
    onSelfAssess: vi.fn(),
    onReport: vi.fn(),
    onNext: vi.fn(),
  };
}

function renderSession(
  over: Partial<QuizV2State> = {},
  extra: Partial<QuizV2SessionProps> = {},
) {
  const all = { ...props(over), ...extra };
  render(<QuizV2Session {...all} />);
  return all;
}

// ── the pieces fit ──────────────────────────────────────────────────────────

it("renders the question through its own type", () => {
  renderSession();
  expect(screen.getByTestId("quiz-v2-prompt")).toHaveTextContent("ATP");
  expect(screen.getByTestId("quiz-v2-mc")).toBeInTheDocument();
});

it("keeps Check dark until the question is answered, and says so when pressed", () => {
  // `aria-disabled`, not `disabled`: a disabled button swallows the click,
  // and the click is the only moment the student is asking what is wrong.
  renderSession();
  const check = screen.getByTestId("quiz-v2-check");
  expect(check).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(check);
  expect(toasts()).toEqual(["Answer the question first."]);
  // Pressed again, it replaces the line rather than stacking a second.
  fireEvent.click(check);
  expect(toasts()).toEqual(["Answer the question first."]);
});

it("checks an answer with no wager: how sure is optional", () => {
  // Owner decision 2026-12-09: the wager never holds Check back.
  const props = renderSession({ draft: { selected: [1] } });
  expect(screen.getByTestId("quiz-v2-check")).toHaveAttribute("aria-disabled", "false");
  fireEvent.click(screen.getByTestId("quiz-v2-check"));
  expect(props.onCheck).toHaveBeenCalled();
  expect(toasts()).toEqual([]);
});

it("lights Check once the answer and a wager are in", () => {
  renderSession({ draft: { selected: [1] }, wager: "fairly" });
  expect(screen.getByTestId("quiz-v2-check")).toHaveAttribute("aria-disabled", "false");
});

it("passes the draft back through the type", () => {
  const props = renderSession({ wager: "fairly" });
  fireEvent.click(screen.getByTestId("quiz-v2-option-1"));
  expect(props.dispatch).toHaveBeenCalledWith({ type: "answer/draft", value: { selected: [1] } });
});

// ── the keyboard ────────────────────────────────────────────────────────────

it("checks on Enter", () => {
  const props = renderSession({ draft: { selected: [1] }, wager: "fairly" });
  fireEvent.keyDown(window, { key: "Enter" });
  expect(props.onCheck).toHaveBeenCalled();
});

it("does not check on Enter when Check is dark", () => {
  // Dark means unanswered: the wager is optional.
  const props = renderSession();
  fireEvent.keyDown(window, { key: "Enter" });
  expect(props.onCheck).not.toHaveBeenCalled();
});

it("leaves Shift+Enter alone", () => {
  // A written answer needs paragraphs.
  const props = renderSession({ draft: { selected: [1] }, wager: "fairly" });
  fireEvent.keyDown(window, { key: "Enter", shiftKey: true });
  expect(props.onCheck).not.toHaveBeenCalled();
});

it("takes a hint on H", () => {
  const props = renderSession({ draft: { selected: [1] }, wager: "fairly" });
  fireEvent.keyDown(window, { key: "h" });
  expect(props.onHint).toHaveBeenCalled();
});

it("does not eat the letter H while the student is typing", () => {
  // The bug that makes a written answer impossible to write.
  expect(isTyping(document.createElement("textarea"))).toBe(true);
  expect(isTyping(document.createElement("input"))).toBe(true);
  expect(isTyping(document.createElement("div"))).toBe(false);

  const props = renderSession({ draft: { selected: [1] }, wager: "fairly" });
  const box = document.createElement("textarea");
  document.body.appendChild(box);
  fireEvent.keyDown(box, { key: "h" });
  expect(props.onHint).not.toHaveBeenCalled();
});

it("sets the wager with 1–3", () => {
  const props = renderSession({ draft: { selected: [1] } });
  fireEvent.keyDown(window, { key: "2" });
  expect(props.dispatch).toHaveBeenCalledWith({ type: "answer/wager", wager: "fairly" });
});

it("ignores shortcuts held with a modifier", () => {
  // Ctrl+H is the browser's.
  const props = renderSession({ draft: { selected: [1] }, wager: "fairly" });
  fireEvent.keyDown(window, { key: "h", ctrlKey: true });
  expect(props.onHint).not.toHaveBeenCalled();
});

it("opens and shuts the key card with ?", () => {
  // `?` is the key card. The how-to has its own round "?" button beside
  // the prompt and no key.
  renderSession();
  expect(screen.queryByTestId("quiz-v2-shortcuts")).toBeNull();
  fireEvent.keyDown(window, { key: "?" });
  expect(screen.getByTestId("quiz-v2-shortcuts")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-type-preview")).toBeNull();
  fireEvent.keyDown(window, { key: "?" });
  expect(screen.queryByTestId("quiz-v2-shortcuts")).toBeNull();
});

it("closes whatever is open over the question with Escape, from anywhere", () => {
  renderSession();
  fireEvent.click(screen.getByTestId("quiz-v2-how-to"));
  fireEvent.keyDown(window, { key: "?" });
  expect(screen.getByTestId("quiz-v2-type-preview")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-shortcuts")).toBeInTheDocument();
  // Focus is nowhere near either panel.
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByTestId("quiz-v2-type-preview")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-shortcuts")).toBeNull();
});

it("leaves Enter to a key outside the question, even with an answer ready", () => {
  // With a complete answer Enter checks. But Enter pressed ON Hint, Skip
  // or the "?" is that key's press: a keyboard student must be able to
  // use them without the answer being sent instead.
  const props = renderSession({ draft: { selected: [1] }, wager: "fairly" });
  fireEvent.keyDown(screen.getByTestId("quiz-v2-how-to"), { key: "Enter" });
  expect(props.onCheck).not.toHaveBeenCalled();
  // From an option, it is Check.
  fireEvent.keyDown(screen.getByTestId("quiz-v2-option-1"), { key: "Enter" });
  expect(props.onCheck).toHaveBeenCalledTimes(1);
});

it("lets a wager be changed with the number keys until Check", () => {
  const props = renderSession({ draft: { selected: [1] }, wager: "fairly" });
  fireEvent.keyDown(window, { key: "3" });
  expect(props.dispatch).toHaveBeenCalledWith({ type: "answer/wager", wager: "certain" });
});

// ── the how-to ──────────────────────────────────────────────────────────────

it("opens the how-to from the button too", () => {
  renderSession();
  fireEvent.click(screen.getByTestId("quiz-v2-how-to"));
  expect(screen.getByTestId("quiz-v2-type-preview")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-how-to")).toHaveAttribute("aria-expanded", "true");
});

it("hangs the how-to from the prompt's row, so it opens under the prompt and not over it", () => {
  renderSession();
  fireEvent.click(screen.getByTestId("quiz-v2-how-to"));
  const popover = screen.getByTestId("quiz-v2-how-to-popover");
  // On a phone it is as wide as the row it hangs from, which is the card.
  expect(popover.className).toContain("max-md:w-(--radix-popover-trigger-width)");
  // The row is the prompt and the button, and nothing of the popover's.
  const row = screen.getByTestId("quiz-v2-prompt").parentElement!;
  expect(row).toContainElement(screen.getByTestId("quiz-v2-how-to"));
  expect(row).not.toContainElement(popover);
});

it("shuts the how-to from its own close, and from the button that opened it", () => {
  renderSession();
  const button = screen.getByTestId("quiz-v2-how-to");
  fireEvent.click(button);
  expect(screen.getByRole("dialog", { name: "How to answer" })).toBe(
    screen.getByTestId("quiz-v2-how-to-popover"),
  );
  fireEvent.click(screen.getByTestId("quiz-v2-how-to-close"));
  expect(screen.queryByTestId("quiz-v2-how-to-popover")).toBeNull();
  expect(button).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(button);
  fireEvent.click(button);
  expect(screen.queryByTestId("quiz-v2-how-to-popover")).toBeNull();
});

it("keeps the how-to open while the student tries the controls it describes", () => {
  renderSession();
  fireEvent.click(screen.getByTestId("quiz-v2-how-to"));
  fireEvent.pointerDown(screen.getByTestId("quiz-v2-option-0"));
  fireEvent.click(screen.getByTestId("quiz-v2-option-0"));
  expect(screen.getByTestId("quiz-v2-how-to-popover")).toBeInTheDocument();
});

// ── the house button ────────────────────────────────────────────────────────

it("draws an unready Check and a locked Skip as the app's unavailable button, never faded", () => {
  // `.btn[aria-disabled]` is muted ink on the subtle fill. An opacity
  // fade took the label under AA, so no key may carry one.
  renderSession({ items: TWO });
  for (const id of ["quiz-v2-check", "quiz-v2-skip", "quiz-v2-hint", "quiz-v2-shortcuts-toggle"]) {
    const key = screen.getByTestId(id);
    expect(key).toHaveClass("btn");
    expect(key.className).not.toMatch(/opacity/);
  }
  // Check is the primary whether or not it is ready: unready, it is the
  // house's unavailable button (`.btn[aria-disabled]`), in the same place.
  expect(screen.getByTestId("quiz-v2-check")).toHaveClass("btn--primary");
  expect(screen.getByTestId("quiz-v2-skip")).toHaveAttribute("aria-disabled", "true");
});

it("fills Check as the app's primary once it can be pressed", () => {
  renderSession({ draft: { selected: [1] }, wager: "fairly" });
  expect(screen.getByTestId("quiz-v2-check")).toHaveClass("btn", "btn--primary");
});

// ── hints and skip ──────────────────────────────────────────────────────────

it("counts the hints taken", () => {
  renderSession({ hints: [{ rung: 1, text: "Think about respiration." }] as never });
  // The count is dots, not "1/3": three dots say "there are three of
  // these and you have spent one" at a glance from across the bar.
  expect(screen.getByTestId("quiz-v2-hint")).toHaveTextContent("Hint");
  expect(screen.getByLabelText("1 of 3 hints used")).toBeInTheDocument();
  // Taken hints wait in the card under the button; they never push the
  // question down.
  expect(screen.queryByTestId("quiz-v2-hints")).toBeNull();
  fireEvent.click(screen.getByTestId("quiz-v2-hint"));
  expect(screen.getByTestId("quiz-v2-hints")).toHaveTextContent("respiration");
  expect(screen.getByTestId("quiz-v2-hint-next")).toHaveTextContent("Another hint (2 left)");
});

it("lists the hints in a card over the question, and says nothing more when they run out", () => {
  const hints = [
    { rung: 1, text: "Think about respiration." },
    { rung: 2, text: "It has its own DNA." },
    { rung: 3, text: "The powerhouse." },
  ];
  renderSession({ items: TWO, hints: hints as never });
  fireEvent.click(screen.getByTestId("quiz-v2-hint"));
  const list = screen.getByTestId("quiz-v2-hints");
  expect(list.tagName).toBe("OL");
  // Each hint's words, after its number badge.
  expect(within(list).getAllByRole("listitem").map((li) => li.lastElementChild?.textContent)).toEqual([
    "Hint 1: Think about respiration.",
    "Hint 2: It has its own DNA.",
    "Hint 3: The powerhouse.",
  ]);
  // A card that floats over the question, not a block inside it; the Hint
  // button is in the question's corner, not in the bar.
  const card = screen.getByTestId("quiz-v2-question");
  expect(card).not.toContainElement(list);
  expect(screen.getByTestId("quiz-v2-hint-card")).toContainElement(list);
  expect(card).toContainElement(screen.getByTestId("quiz-v2-hint"));
  expect(screen.getByTestId("quiz-v2-action-bar")).not.toContainElement(screen.getByTestId("quiz-v2-hint"));
  // All three used: the card offers no more and nothing is said.
  expect(screen.queryByTestId("quiz-v2-hint-next")).toBeNull();
  expect(toasts()).toEqual([]);
  // A press on the question does not close it; × does.
  fireEvent.pointerDown(card);
  expect(screen.getByTestId("quiz-v2-hint-card")).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("Close hints"));
  expect(screen.queryByTestId("quiz-v2-hint-card")).toBeNull();
});

it("holds Skip until three hints, and says what unlocks it", () => {
  // Skip stays ON SCREEN while locked rather than appearing out of
  // nowhere at the third hint: a control that materialises is one the
  // student never knew they had.
  const { unmount } = render(
    <QuizV2Session {...props({ items: TWO, hints: [{ rung: 1, text: "a" }] as never })} />,
  );
  const skip = screen.getByTestId("quiz-v2-skip");
  expect(skip).toHaveAttribute("aria-disabled", "true");
  expect(skip).toHaveAccessibleName("Skip, locked. Use all 3 hints to unlock Skip.");
  // A press says nothing over the question: the tooltip already did.
  fireEvent.click(skip);
  expect(toasts()).toEqual([]);
  unmount();

  renderSession({ items: TWO, hints: [{ rung: 1 }, { rung: 2 }, { rung: 3 }] as never });
  expect(screen.getByTestId("quiz-v2-skip")).toHaveAttribute("aria-disabled", "false");
});

it("needs no hints when the student chose Skip anytime", () => {
  renderSession({ items: TWO, skipAnytime: true });
  expect(screen.getByTestId("quiz-v2-skip")).toHaveAttribute("aria-disabled", "false");
});

it("has no Skip on the last question", () => {
  // "It comes back at the end" would be this question, now.
  renderSession({ hints: [{ rung: 1 }, { rung: 2 }, { rung: 3 }] as never });
  expect(screen.queryByTestId("quiz-v2-skip")).toBeNull();
});

it("has no Skip in the retry round", () => {
  renderSession({ items: TWO, round: "retry" });
  expect(screen.queryByTestId("quiz-v2-skip")).toBeNull();
});

it("says a skipped question is coming back", () => {
  // §9.2 re-serves it at the end. A student who thinks they threw the
  // question away will not skip the next one they are stuck on.
  renderSession({ items: TWO, hints: [{ rung: 1 }, { rung: 2 }, { rung: 3 }] as never });
  fireEvent.click(screen.getByTestId("quiz-v2-skip"));
  expect(toasts()).toEqual(["Skipped. It comes back at the end."]);
});

// ── feedback ────────────────────────────────────────────────────────────────

it("shows the feedback card once graded", () => {
  renderSession({ phase: "feedback", result: result(), draft: { selected: 0 }, wager: "fairly" });
  expect(screen.getByTestId("quiz-v2-feedback")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-check")).toBeNull();
});

it("hands the key to the renderer once the answer is final", () => {
  renderSession({ phase: "feedback", result: result(), draft: { selected: 0 } });
  expect(screen.getByTestId("quiz-v2-option-1")).toHaveAccessibleName(/correct answer$/);
});

it("withholds the key from the renderer while Try again is on offer", () => {
  // Otherwise the second attempt is a copying exercise.
  renderSession({
    phase: "feedback",
    result: result({ can_try_again: true }),
    draft: { selected: 0 },
  });
  expect(screen.getByTestId("quiz-v2-option-1")).not.toHaveClass("answer-option--correct");
  expect(screen.getByTestId("quiz-v2-try-again")).toBeInTheDocument();
});

it("locks the question while the feedback is up", () => {
  const props = renderSession({ phase: "feedback", result: result(), draft: { selected: 0 } });
  fireEvent.click(screen.getByTestId("quiz-v2-option-0"));
  expect(props.dispatch).not.toHaveBeenCalled();
});

it("offers self-assessment only when we could not check", () => {
  renderSession({
    phase: "feedback",
    result: result({ outcome: "ungraded" }),
    draft: { selected: 0 },
  });
  expect(screen.getByTestId("quiz-v2-self-assess")).toBeInTheDocument();
});

it("says Finish on the last question", () => {
  renderSession({ phase: "feedback", result: result(), draft: { selected: 0 } });
  expect(screen.getByTestId("quiz-v2-next")).toHaveTextContent("Finish");
});

it("says Continue on the last question when the retry questions follow it", () => {
  // §9.3: something in the main round was missed, so this is not the end.
  renderSession({ phase: "feedback", result: result(), draft: { selected: 0 }, missed: true });
  expect(screen.getByTestId("quiz-v2-next")).toHaveTextContent("Continue");
});

it("says the retry round once and offers the way past it, there and nowhere else", () => {
  const onSkipToResults = vi.fn();
  renderSession({ items: TWO, round: "retry" }, { onSkipToResults });
  // Once: the progress line. No "Retry round" chip beside it.
  expect(screen.getByRole("progressbar")).toHaveAccessibleName("Retry 1 of 2");
  expect(screen.getByTestId("quiz-v2-progress-label")).toHaveTextContent("Retry 1/2");
  expect(screen.queryByText("Retry round")).toBeNull();
  // The way past is the row's ghost opt-out, before the primary.
  const skip = screen.getByTestId("quiz-v2-retry-skip");
  expect(skip).toHaveClass("btn--ghost");
  expect(lastButton(screen.getByTestId("quiz-v2-footer"))).toBe(screen.getByTestId("quiz-v2-check"));
  fireEvent.click(skip);
  expect(onSkipToResults).toHaveBeenCalledTimes(1);
  cleanup();
  renderSession({ items: TWO }, { onSkipToResults });
  expect(screen.queryByTestId("quiz-v2-retry-skip")).toBeNull();
});

// ── focus and announcements (A135) ──────────────────────────────────────────

it("puts focus on the question", () => {
  // Without this a keyboard user who presses Next is dropped at the top of
  // the document with no idea what happened.
  renderSession();
  expect(document.activeElement).toBe(screen.getByTestId("quiz-v2-question"));
});

it("names which question the student is on", () => {
  renderSession();
  expect(screen.getByTestId("quiz-v2-question")).toHaveAttribute("aria-label", "Question 1 of 1");
});

it("marks a warm-up as one", () => {
  renderSession({ items: [{ ...ITEM, is_prereq_warmup: true }] });
  expect(screen.getByTestId("quiz-v2-warmup")).toHaveTextContent("builds on something earlier");
});

// ── the chrome ──────────────────────────────────────────────────────────────

it("draws the session frame: the quiz's title, then its controls, then the one way out", () => {
  const onLeave = vi.fn();
  renderSession({}, { exit: { label: "Quiz", href: "/quiz", onLeave } });
  const bar = screen.getByRole("banner");
  expect(within(bar).getByRole("heading", { level: 1 })).toHaveTextContent("Cell respiration");
  const order = [...bar.querySelectorAll("[data-testid]")]
    .map((el) => el.getAttribute("data-testid"))
    .filter((id) => id !== "quiz-v2-title" && id !== "back-link");
  // The top bar holds only the way out: no study guide button, and the
  // keyboard's card is opened from the bottom bar.
  expect(order).toEqual(["quiz-v2-leave"]);
  expect(screen.queryByRole("button", { name: "Study guide" })).toBeNull();
  const keys = screen.getByTestId("quiz-v2-shortcuts-toggle");
  expect(screen.getByTestId("quiz-v2-action-bar")).toContainElement(keys);
  // No keyboard on a phone: the button is gone there.
  expect(keys.className).toContain("max-md:hidden");
  expect(screen.getByTestId("quiz-v2-title").className).toContain("max-sm:truncate");
  expect(screen.getByTestId("quiz-v2-title")).toHaveAttribute("title", "Cell respiration");
  fireEvent.click(within(screen.getByTestId("quiz-v2-leave")).getByRole("button"));
  expect(onLeave).toHaveBeenCalled();
  // One way out: no second close on the screen.
  expect(screen.queryByRole("button", { name: /close|leave/i })).toBeNull();
});

it("says a question came back from a skip, on the question itself", () => {
  // §9.2 re-serves it at the end. Without the chip the student meets a
  // question they already chose to put off, with no explanation.
  renderSession({ items: [{ ...ITEM, is_returning: true }] });
  const chip = screen.getByTestId("quiz-v2-returning");
  expect(chip).toHaveTextContent("Skipped earlier");
  expect(chip).toHaveClass("chip");
  expect(screen.getByTestId("quiz-v2-question")).toContainElement(chip);
  cleanup();
  renderSession();
  expect(screen.queryByTestId("quiz-v2-returning")).toBeNull();
});

it("keeps the progress line to the question's kind and the steps, with no concept chip", () => {
  renderSession({
    items: [{ ...ITEM, concept_node_id: "n1" }],
    concepts: [{ concept_id: "n1", name: "Respiration", mastery: 0.4 }],
    wager: "fairly",
    draft: { selected: [1] },
  });
  const meta = screen.getByTestId("quiz-v2-meta");
  // No kind without a config to name it, and no concept chip anywhere.
  expect(meta.children).toHaveLength(0);
  expect(screen.queryByTestId("quiz-v2-concept")).toBeNull();
  // The wager is said once: by the control in the bar, not a chip up here.
  expect(meta).not.toHaveTextContent("Fairly sure");
  expect(screen.getByTestId("quiz-v2-wager-fairly")).toBeChecked();
});

it("puts the question in the house card, with the prompt as its heading", () => {
  renderSession();
  const card = screen.getByTestId("quiz-v2-question");
  expect(card).toHaveClass("card", "p-6", "max-md:p-4", "gap-5");
  const prompt = screen.getByTestId("quiz-v2-prompt");
  expect(prompt.tagName).toBe("H2");
  expect(prompt).toHaveClass("font-serif", "text-xl", "font-semibold");
  // Beside the prompt, on its first line: Hint, then the help.
  expect(prompt.parentElement).toContainElement(screen.getByTestId("quiz-v2-how-to"));
  expect(prompt.parentElement).toContainElement(screen.getByTestId("quiz-v2-hint"));
  expect(prompt.parentElement).toHaveClass("items-start");
});

it("draws a stem once, between the prompt and the answer, for a type that has no place for it", () => {
  // Any type's writer shape may carry a stem (an over-long prompt's
  // overflow lands there), and most renderers never look at it.
  const item = {
    ...ITEM,
    payload: { ...ITEM.payload, stem: "A cell is starved of oxygen for an hour." },
  } as unknown as QuizV2Item;
  renderSession({ items: [item] });
  const stems = screen.getAllByTestId("quiz-v2-stem");
  expect(stems).toHaveLength(1);
  expect(stems[0]).toHaveTextContent("starved of oxygen");
  expect(stems[0]).toHaveClass("rounded-md", "bg-bg-subtle");
  // Inside the card, after the prompt and before the renderer.
  const card = screen.getByTestId("quiz-v2-question");
  expect(card).toContainElement(stems[0]);
  const after = (a: Element, b: Element) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  expect(after(screen.getByTestId("quiz-v2-prompt"), stems[0])).toBe(true);
  expect(after(stems[0], screen.getByTestId("quiz-v2-mc"))).toBe(true);
});

it("leaves the stem to a renderer that draws its own, and draws no box without one", () => {
  const scenario = {
    ...ITEM,
    type: "scenario",
    payload: { prompt: "What happens next?", stem: "A patient stops taking the drug." },
  } as unknown as QuizV2Item;
  renderSession({ items: [scenario] });
  const stems = screen.getAllByTestId("quiz-v2-stem");
  expect(stems).toHaveLength(1);
  expect(screen.getByTestId("quiz-v2-scenario")).toContainElement(stems[0]);
  cleanup();

  // No stem, or only blank space: no empty box.
  renderSession();
  expect(screen.queryByTestId("quiz-v2-stem")).toBeNull();
  cleanup();
  const blank = { ...ITEM, payload: { ...ITEM.payload, stem: "   " } } as unknown as QuizV2Item;
  renderSession({ items: [blank] });
  expect(screen.queryByTestId("quiz-v2-stem")).toBeNull();
});

it("renders nothing when there is no item", () => {
  // A session mid-load must not throw on the way to its first question.
  const { container } = render(<QuizV2Session {...props({ items: [] })} />);
  expect(container.firstChild).toBeNull();
});

// ── the wager and the hints ─────────────────────────────────────────────────

it("adds no line above the bar when a hint is taken, so the bar stays put", () => {
  renderSession({
    draft: { selected: [1] },
    wager: "unsure",
    hints: [{ rung: 1, text: "a" }] as never,
  });
  // The banner row is empty while answering; the wager control says it.
  expect(screen.getByTestId("quiz-v2-banner-row")).toBeEmptyDOMElement();
  expect(screen.getByTestId("quiz-v2-wager-certain")).toHaveAttribute("aria-disabled", "true");
});

it("sets the wager to Unsure when a hint is taken", () => {
  // "Hints used: wager set to Unsure." A student who needed a hint
  // cannot still claim Certain, and letting them would poison the
  // calibration signal A127 is built on.
  const props = renderSession({ draft: { selected: [1] }, wager: "certain" });
  fireEvent.click(screen.getByTestId("quiz-v2-hint"));
  expect(props.dispatch).toHaveBeenCalledWith({ type: "answer/wager", wager: "unsure" });
  expect(props.onHint).toHaveBeenCalled();
});

it("calls the feedback button Continue mid-quiz", () => {
  renderSession({
    phase: "feedback",
    result: result(),
    draft: { selected: 0 },
    items: [ITEM, { ...ITEM, id: "qi_2" }],
  });
  expect(screen.getByTestId("quiz-v2-next")).toHaveTextContent("Continue");
});

it("passes the attempt counter through on a retry", () => {
  renderSession({
    phase: "feedback",
    result: result({ can_try_again: true }),
    draft: { selected: 0 },
    attempt: 1,
  });
  expect(screen.getByTestId("quiz-v2-attempt")).toHaveTextContent("Attempt 1 of 2");
});

// ── the study guide (§9.2) ──────────────────────────────────────────────────

it("opens the material on G, and asks for it once", () => {
  // Most students never press G, and the passages are several paragraphs
  // each — so the fetch is on the press, not on the question.
  const onOpenSource = vi.fn();
  const { rerender } = render(<QuizV2Session {...props()} onOpenSource={onOpenSource} />);
  expect(onOpenSource).not.toHaveBeenCalled();
  fireEvent.keyDown(window, { key: "g" });
  expect(screen.getByTestId("quiz-v2-guide")).toBeInTheDocument();
  expect(onOpenSource).toHaveBeenCalledTimes(1);
  // Still once, with the passage now in hand.
  rerender(
    <QuizV2Session
      {...props()}
      onOpenSource={onOpenSource}
      source={{
        concept: "Mitosis",
        kind: "material",
        title: "Lecture 7",
        source: "Lecture 7, slide 14",
        paragraphs: ["The stages run in a fixed order."],
      }}
    />,
  );
  expect(onOpenSource).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId("quiz-v2-guide")).toHaveTextContent("fixed order");
});

it("does not open the guide while the student is typing", () => {
  // `G` is a letter. In a written answer it has to stay a letter.
  render(<QuizV2Session {...props()} />);
  const box = document.createElement("textarea");
  document.body.appendChild(box);
  fireEvent.keyDown(box, { key: "g" });
  expect(screen.queryByTestId("quiz-v2-guide")).toBeNull();
  box.remove();
});

it("says there is nothing behind a question with no material", () => {
  // A `general` question was not written from a passage. An empty drawer
  // would read as one that failed to load.
  render(
    <QuizV2Session
      {...props()}
      source={{
        concept: "Mitosis",
        kind: "general",
        title: "Mitosis",
        source: "",
        paragraphs: [],
      }}
    />,
  );
  fireEvent.keyDown(window, { key: "g" });
  expect(screen.getByTestId("quiz-v2-guide-empty")).toBeInTheDocument();
});

// ── why this question (§16.5) ───────────────────────────────────────────────

it("answers 'why this one?' from the reasons the server stored", () => {
  // A student who has just been marked wrong is entitled to ask why the
  // quiz asked THIS. Without an answer, a question about last month's
  // material reads as arbitrary — and arbitrary results stop being
  // information about the student.
  renderSession({
    phase: "feedback",
    result: result(),
    draft: { selected: 0 },
    items: [
      {
        ...ITEM,
        generation_meta: { why: ["You've missed this before", "It's on your next exam"] },
      },
    ],
  });
  fireEvent.click(screen.getByTestId("quiz-v2-why-open"));
  const why = screen.getByTestId("quiz-v2-why-this-reasons");
  expect(why).toHaveTextContent("You've missed this before");
  expect(why).toHaveTextContent("It's on your next exam");
});

it("says plainly when there is no stored reason", () => {
  // An invented reason is worse than none: it is a claim about the
  // student's own learner model that nobody made.
  renderSession({ phase: "feedback", result: result(), draft: { selected: 0 } });
  fireEvent.click(screen.getByTestId("quiz-v2-why-open"));
  expect(screen.getByTestId("quiz-v2-why-this-plain")).toHaveTextContent("next in this session");
});

it("keeps the reasons off the screen until the answer is marked", () => {
  // Beside an unanswered question, "it's on your next exam" is a hint
  // about what matters and "you've missed this before" is a hint about
  // the answer.
  renderSession();
  expect(screen.queryByTestId("quiz-v2-why-open")).toBeNull();
});

// ── the marked answer's bar ─────────────────────────────────────────────────

const SOURCED = {
  ...ITEM,
  source_json: { kind: "material", doc_title: "Lecture 4", locator: "p. 12" },
} as unknown as QuizV2Item;

it("turns help into review once the verdict is final", () => {
  renderSession({ phase: "feedback", result: result(), draft: { selected: 0 }, items: [SOURCED] });
  // No more hints to take, and nothing left to check.
  expect(screen.queryByTestId("quiz-v2-hint")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-check")).toBeNull();
  // "Why?", then the way forward, which is last.
  const footer = screen.getByTestId("quiz-v2-footer");
  expect(footer).toContainElement(screen.getByTestId("quiz-v2-why-open"));
  expect(lastButton(footer)).toBe(screen.getByTestId("quiz-v2-next"));
  // The verdict stands over the buttons inside the sticky bar, not in the
  // column, so it is next to Continue however long the question is.
  const bar = screen.getByTestId("quiz-v2-action-bar");
  expect(bar).toContainElement(screen.getByTestId("quiz-v2-feedback"));
  expect(screen.getByTestId("quiz-v2-banner-row")).toContainElement(screen.getByTestId("quiz-v2-feedback"));
  expect(screen.getByTestId("quiz-v2-column")).not.toContainElement(screen.getByTestId("quiz-v2-feedback"));
});

it("has no study guide button, and names the source once", () => {
  renderSession({ phase: "feedback", result: result(), draft: { selected: 0 }, items: [SOURCED] });
  // The drawer is a key away (G), with no button for it on the screen.
  expect(screen.queryAllByRole("button", { name: /study guide/i })).toHaveLength(0);
  // The citation is not on the screen until "Why?" is asked, and then once.
  expect(screen.queryByText("Lecture 4, p. 12")).toBeNull();
  fireEvent.click(screen.getByTestId("quiz-v2-why-open"));
  expect(screen.getAllByText("Lecture 4, p. 12")).toHaveLength(1);
  expect(screen.getByTestId("quiz-v2-why-panel")).toContainElement(screen.getByTestId("quiz-v2-source"));
});

it("does not print the right answer again in what Why? opens", () => {
  // The renderer shows it in place.
  renderSession({
    phase: "feedback",
    result: result({
      feedback: {
        verdict: "wrong",
        explanation: "It is the mitochondrion.",
        parts: [{ label: "Step 1", correct: false, credit: 0, expected: "Mitochondrion" }],
      },
    } as never),
    draft: { selected: 0 },
  });
  fireEvent.click(screen.getByTestId("quiz-v2-why-open"));
  expect(screen.getByTestId("quiz-v2-why-panel")).not.toHaveTextContent("Answer:");
});

it("toggles Why? and Hide why", () => {
  renderSession({ phase: "feedback", result: result(), draft: { selected: 0 } });
  const why = screen.getByTestId("quiz-v2-why-open");
  expect(why).toHaveTextContent("Why?");
  expect(why).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(why);
  expect(why).toHaveTextContent("Hide why");
  expect(why).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByTestId("quiz-v2-column")).toContainElement(screen.getByTestId("quiz-v2-why-panel"));
  fireEvent.click(why);
  expect(screen.queryByTestId("quiz-v2-why-panel")).toBeNull();
});

it("keeps the first miss's footer to a hint and one more try", () => {
  renderSession({
    phase: "feedback",
    result: result({ can_try_again: true }),
    draft: { selected: 0 },
    items: [SOURCED],
  });
  // Still a question to answer: Hint stays, and neither the citation nor
  // "Why?" (whose marks are the key) is offered.
  expect(screen.getByTestId("quiz-v2-hint")).toBeInTheDocument();
  expect(screen.queryByText("Lecture 4, p. 12")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-why-open")).toBeNull();
  expect(lastButton(screen.getByTestId("quiz-v2-footer"))).toBe(screen.getByTestId("quiz-v2-try-again"));
  expect(screen.queryByTestId("quiz-v2-next")).toBeNull();
});

it("starts the second attempt when a hint is taken on the first miss", () => {
  // Handoff §6.2: "Using a hint while the Try-again banner is showing
  // starts attempt 2 immediately."
  const props = renderSession({
    phase: "feedback",
    result: result({ can_try_again: true }),
    draft: { selected: 0 },
  });
  fireEvent.click(screen.getByTestId("quiz-v2-hint"));
  expect(props.onTryAgain).toHaveBeenCalled();
  expect(props.onHint).toHaveBeenCalled();
});

it("takes the wager away once the answer is marked", () => {
  // It was a judgement to make before the verdict.
  renderSession({ phase: "feedback", result: result(), draft: { selected: 0 }, wager: "certain" });
  expect(screen.queryByTestId("quiz-v2-wager")).toBeNull();
});

it("continues on Enter once the answer is marked", () => {
  // Handoff §6.1: "in feedback, Enter = Continue / Try again". Under
  // reduced motion (this lane) Continue advances at once.
  const props = renderSession({ phase: "feedback", result: result(), draft: { selected: 0 } });
  fireEvent.keyDown(window, { key: "Enter" });
  expect(props.onNext).toHaveBeenCalledTimes(1);
  expect(props.onCheck).not.toHaveBeenCalled();
});

it("tries again on Enter while a second attempt is on offer", () => {
  const props = renderSession({
    phase: "feedback",
    result: result({ can_try_again: true }),
    draft: { selected: 0 },
  });
  fireEvent.keyDown(window, { key: "Enter" });
  expect(props.onTryAgain).toHaveBeenCalledTimes(1);
  expect(props.onNext).not.toHaveBeenCalled();
});

it("leaves Enter to the key it is pressed on", () => {
  // Enter on "Why?" opens why. It must not also move the student on from
  // the answer they were about to read about.
  const props = renderSession({ phase: "feedback", result: result(), draft: { selected: 0 } });
  fireEvent.keyDown(screen.getByTestId("quiz-v2-why-open"), { key: "Enter" });
  expect(props.onNext).not.toHaveBeenCalled();
});

it("holds Check's width while the answer is in flight", () => {
  // The footer must not reflow at the exact moment the student is waiting
  // to find out whether they were right.
  renderSession({ draft: { selected: [1] }, wager: "fairly" }, { checking: true });
  const check = screen.getByTestId("quiz-v2-check");
  expect(check).toHaveTextContent("Checking…");
  expect(check).toHaveAttribute("aria-busy", "true");
});

it("says an answer did not send, and leaves Check pressable", () => {
  // An answer a student typed and watched vanish is the one failure that
  // makes a quiz untrustworthy. The answer is still in the box; pressing
  // Check again is the whole remedy, and the request's own
  // client_request_id means a second attempt cannot double-count.
  const sent = renderSession(
    { draft: { selected: [1] }, wager: "fairly" },
    {
      refusal: {
        tone: "warn",
        text: "That didn't send. Try Check again.",
        fatal: false,
        network: true,
      },
    },
  );
  // Said once, directly over Check, and not in a toast as well.
  expect(screen.getByTestId("quiz-v2-check-failed")).toHaveTextContent(
    "Couldn't check this answer. Your answer is saved.",
  );
  expect(screen.getByTestId("quiz-v2-banner-row")).toContainElement(screen.getByTestId("quiz-v2-check-failed"));
  expect(toasts()).toEqual([]);
  // Check is the retry: there is no second button for it.
  expect(screen.getByTestId("quiz-v2-check-failed").querySelector("button")).toBeNull();
  expect(screen.getByTestId("quiz-v2-check")).toHaveAttribute("aria-disabled", "false");
  fireEvent.click(screen.getByTestId("quiz-v2-check"));
  expect(sent.onCheck).toHaveBeenCalledTimes(1);
});

it("says what the server refused in the app's toast", () => {
  renderSession(
    { items: TWO, draft: { selected: [1] }, wager: "fairly" },
    { refusal: { tone: "warn", text: "Try the hints first.", fatal: false, network: false } },
  );
  expect(toasts()).toEqual(["Try the hints first."]);
  expect(screen.queryByTestId("quiz-v2-check-failed")).toBeNull();
});

