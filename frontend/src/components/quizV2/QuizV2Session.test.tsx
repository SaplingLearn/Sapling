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
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import type { QuizV2SessionProps } from "./QuizV2Session";
import { QuizV2Session, isTyping } from "./QuizV2Session";
import { initialState } from "@/lib/quizV2/machine";
import type { QuizV2State } from "@/lib/quizV2/machine";
import type { QuizV2AnswerResult, QuizV2Item } from "@/lib/quizV2/types";

afterEach(() => cleanup());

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
    xp: { delta: 0, total: 0, enabled: false },
    can_try_again: false,
    ...over,
  } as QuizV2AnswerResult;
}

function props(over: Partial<QuizV2State> = {}): QuizV2SessionProps {
  return {
    state: state(over),
    dispatch: vi.fn(),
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
  expect(screen.getByTestId("quiz-v2-toast")).toHaveTextContent("Answer the question first");
});

it("names the wager only once the question is answered", () => {
  // The commonest confusion: the student HAS answered, and Check is still
  // dark. Some decide the quiz is broken. Naming the wager while the
  // question is still blank would send them to the wrong control.
  renderSession({ draft: { selected: [1] } });
  fireEvent.click(screen.getByTestId("quiz-v2-check"));
  expect(screen.getByTestId("quiz-v2-toast")).toHaveTextContent("how sure");
});

it("lights Check once both are in", () => {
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
  const props = renderSession({ draft: { selected: [1] } });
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
  // The simulation's `?` is the key card (:1000). The how-to has its own
  // round "?" button beside the prompt and no key.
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
  for (const id of ["quiz-v2-check", "quiz-v2-skip", "quiz-v2-hint", "quiz-v2-guide-open"]) {
    const key = screen.getByTestId(id);
    expect(key).toHaveClass("btn");
    expect(key.className).not.toMatch(/opacity/);
  }
  expect(screen.getByTestId("quiz-v2-check")).not.toHaveClass("btn--primary");
  expect(screen.getByTestId("quiz-v2-skip")).toHaveAttribute("aria-disabled", "true");
});

it("fills Check as the app's primary once it can be pressed", () => {
  renderSession({ draft: { selected: [1] }, wager: "fairly" });
  expect(screen.getByTestId("quiz-v2-check")).toHaveClass("btn", "btn--primary");
});

// ── hints and skip ──────────────────────────────────────────────────────────

it("counts the hints taken", () => {
  renderSession({ hints: [{ rung: 1, text: "Think about respiration." }] as never });
  // The count is pips, not "1/3": three dots say "there are three of
  // these and you have spent one" at a glance from across the footer.
  expect(screen.getByTestId("quiz-v2-hint")).toHaveTextContent("Hint");
  expect(screen.getByLabelText("1 of 3 hints used")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-hints")).toHaveTextContent("respiration");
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
  fireEvent.click(skip);
  expect(screen.getByTestId("quiz-v2-toast")).toHaveTextContent("Use all 3 hints to unlock Skip.");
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
  expect(screen.getByTestId("quiz-v2-toast")).toHaveTextContent("It comes back at the end.");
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

it("marks the retry round and offers the way past it, there and nowhere else", () => {
  const onSkipToResults = vi.fn();
  renderSession({ items: TWO, round: "retry" }, { onSkipToResults });
  expect(screen.getByTestId("quiz-v2-retry-chip")).toHaveTextContent("Retry round");
  expect(screen.getByRole("progressbar")).toHaveAccessibleName("Retry 1 of 2");
  fireEvent.click(screen.getByTestId("quiz-v2-retry-skip"));
  expect(onSkipToResults).toHaveBeenCalledTimes(1);
  cleanup();
  renderSession({ items: TWO }, { onSkipToResults });
  expect(screen.queryByTestId("quiz-v2-retry-skip")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-retry-chip")).toBeNull();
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

it("hides the XP chip when the flag is off", () => {
  renderSession({ phase: "feedback", result: result(), draft: { selected: 0 } });
  expect(screen.queryByTestId("quiz-v2-xp-chip")).toBeNull();
});

it("offers a way out", () => {
  const onLeave = vi.fn();
  renderSession({}, { onLeave });
  fireEvent.click(screen.getByTestId("quiz-v2-leave"));
  expect(onLeave).toHaveBeenCalled();
});

it("renders nothing when there is no item", () => {
  // A session mid-load must not throw on the way to its first question.
  const { container } = render(<QuizV2Session {...props({ items: [] })} />);
  expect(container.firstChild).toBeNull();
});

// ── the design handoff's rules ──────────────────────────────────────────────

it("sets the wager to Unsure when a hint is taken", () => {
  // Handoff: "Hints used: wager set to Unsure." A student who needed a hint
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
  fireEvent.click(screen.getByTestId("quiz-v2-guide-open"));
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

// ── the marked answer's footer (Quiz Simulation.dc.html:630-666) ────────────

const SOURCED = {
  ...ITEM,
  source_json: { kind: "material", doc_title: "Lecture 4", locator: "p. 12" },
} as unknown as QuizV2Item;

it("turns help into review once the verdict is final", () => {
  renderSession({ phase: "feedback", result: result(), draft: { selected: 0 }, items: [SOURCED] });
  // The citation as a key, and the guide key renamed for what it now does.
  expect(screen.getByTestId("quiz-v2-source-key")).toHaveTextContent("Lecture 4, p. 12");
  expect(screen.getByTestId("quiz-v2-guide-open")).toHaveTextContent("Review in study guide");
  // No more hints to take, and nothing left to check.
  expect(screen.queryByTestId("quiz-v2-hint")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-check")).toBeNull();
  // The verdict is a row of its own, not a card inside the question.
  expect(screen.getByTestId("quiz-v2-banner-row")).toContainElement(screen.getByTestId("quiz-v2-feedback"));
  expect(screen.getByTestId("quiz-v2-column")).not.toContainElement(screen.getByTestId("quiz-v2-feedback"));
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
  // Still a question to answer: Hint stays, the guide keeps its name, and
  // neither the citation nor "Why?" (whose marks are the key) is offered.
  expect(screen.getByTestId("quiz-v2-hint")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-guide-open")).toHaveTextContent("Study guide");
  expect(screen.queryByTestId("quiz-v2-source-key")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-why-open")).toBeNull();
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

it("takes the wager out of reach once the answer is marked", () => {
  // It was a judgement to make before the verdict. It keeps its place, so
  // the footer's two groups do not move, but it cannot be seen or reached.
  renderSession({ phase: "feedback", result: result(), draft: { selected: 0 }, wager: "certain" });
  const track = screen.getByTestId("quiz-v2-wager").parentElement!;
  expect(track).toHaveAttribute("aria-hidden", "true");
  expect(track).toHaveClass("opacity-0");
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
  // The simulation's sentence, in the verdict's row (:603-609).
  expect(screen.getByTestId("quiz-v2-check-failed")).toHaveTextContent(
    "Couldn't check this answer. Your answer is saved.",
  );
  expect(screen.getByTestId("quiz-v2-banner-row")).toContainElement(screen.getByTestId("quiz-v2-check-failed"));
  expect(screen.getByTestId("quiz-v2-check")).toHaveAttribute("aria-disabled", "false");
  fireEvent.click(screen.getByTestId("quiz-v2-check-retry"));
  expect(sent.onCheck).toHaveBeenCalledTimes(1);
});

