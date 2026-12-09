// @vitest-environment jsdom
/**
 * The one frame every session screen is drawn in.
 *
 * What is worth a test here is that the five states really do share it:
 * the same top bar, the same way out in the same place, the same column,
 * and, on the question screen, one action bar stuck to the bottom of the
 * page with the verdict standing directly over its buttons.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { COLUMN, COLUMN_STACK, QuizFrame, SessionLayout, ShortcutsButton } from "./SessionLayout";

afterEach(() => cleanup());

const EXIT = { label: "Quiz", href: "/quiz" };

const frame = (props: Partial<React.ComponentProps<typeof QuizFrame>> = {}) =>
  render(
    <QuizFrame screen="loading" title="Recursion" exit={EXIT} {...props}>
      <p>the screen</p>
    </QuizFrame>,
  );

const layout = (props: Partial<React.ComponentProps<typeof SessionLayout>> = {}) =>
  render(
    <SessionLayout
      title="Recursion"
      exit={EXIT}
      progress={<div data-testid="p" />}
      footer={<button type="button">Check</button>}
      {...props}
    >
      <p>the question</p>
    </SessionLayout>,
  );

it("is a page of the app: in flow, the page's own ground, no takeover", () => {
  frame();
  const root = screen.getByTestId("quiz-v2-root");
  expect(root.className).toContain("min-h-full");
  expect(root.className).toContain("flex-col");
  expect(root.className).toContain("bg-bg");
  expect(root.className).not.toMatch(/\b(fixed|absolute|h-dvh|inset-0)\b/);
  expect(root).not.toHaveAttribute("data-quiz-session");
  expect(root).toHaveAttribute("data-screen", "loading");
});

it("names the quiz in the house top bar, under 'Quiz'", () => {
  frame();
  const bar = screen.getByRole("banner");
  expect(within(bar).getByRole("heading", { level: 1 })).toHaveTextContent("Recursion");
  expect(within(bar).getByText("Quiz", { selector: ".label-micro" })).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-title")).toHaveTextContent("Recursion");
});

it("puts every state in one column", () => {
  frame();
  const column = screen.getByTestId("quiz-v2-column");
  expect(COLUMN).toBe("mx-auto w-full max-w-200 px-8 max-md:px-5");
  for (const cls of [...COLUMN.split(" "), ...COLUMN_STACK.split(" ")]) {
    expect(column.className.split(" ")).toContain(cls);
  }
  expect(column.className).toContain("gap-4");
  expect(column.className).toContain("pt-6");
  expect(column.className).toContain("pb-14");
  expect(column).toHaveTextContent("the screen");
});

it("keeps a focused control clear of the action bar stuck over the page", () => {
  // A browser scrolls a focused control to the edge of the window, and the
  // bar covers that edge: on a phone a tabbed-to control sat under it.
  layout();
  expect(screen.getByTestId("quiz-v2-column").className.split(" ")).toContain("**:scroll-mb-44");
  cleanup();
  // No bar, nothing to keep clear of.
  frame();
  expect(screen.getByTestId("quiz-v2-column").className).not.toContain("scroll-mb");
});

it("has one way out, last in the bar: a plain link once nothing is live", () => {
  frame({ actions: <button type="button">extra</button> });
  const bar = screen.getByRole("banner");
  const exit = screen.getByTestId("quiz-v2-leave");
  expect(exit).toHaveAttribute("data-live", "false");
  const link = within(exit).getByRole("link", { name: "Back to Quiz" });
  expect(link).toHaveAttribute("href", "/quiz");
  // Last: after the extra controls.
  const controls = within(bar).getAllByRole("button").concat(within(bar).getAllByRole("link"));
  expect(controls[controls.length - 1]).toBe(link);
  expect(exit.compareDocumentPosition(screen.getByText("extra")) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
});

it("asks before leaving while a session is live", () => {
  const onLeave = vi.fn();
  frame({ exit: { ...EXIT, onLeave } });
  const exit = screen.getByTestId("quiz-v2-leave");
  expect(exit).toHaveAttribute("data-live", "true");
  expect(within(exit).queryByRole("link")).toBeNull();
  fireEvent.click(within(exit).getByRole("button", { name: "Back to Quiz" }));
  expect(onLeave).toHaveBeenCalledTimes(1);
});

it("has no action bar off the question screen", () => {
  frame();
  expect(screen.queryByTestId("quiz-v2-action-bar")).toBeNull();
});

it("sticks the action bar to the bottom of the page, at the column's width", () => {
  layout();
  const bar = screen.getByTestId("quiz-v2-action-bar");
  for (const cls of ["sticky", "bottom-0", "bg-bg", ...COLUMN.split(" ")]) {
    expect(bar.className.split(" ")).toContain(cls);
  }
  // The hairline over it.
  expect(bar.firstElementChild!.className).toContain("border-t");
  // After the column, not inside it: it sticks to the page, not the card.
  expect(screen.getByTestId("quiz-v2-column").contains(bar)).toBe(false);
  expect(within(bar).getByRole("button", { name: "Check" })).toBeInTheDocument();
});

it("stands the verdict directly over the buttons, inside the same bar", () => {
  layout({ banner: <div data-testid="verdict">Correct</div> });
  const bar = screen.getByTestId("quiz-v2-action-bar");
  const row = screen.getByTestId("quiz-v2-banner-row");
  expect(bar.contains(row)).toBe(true);
  expect(within(row).getByTestId("verdict")).toBeInTheDocument();
  const check = within(bar).getByRole("button", { name: "Check" });
  expect(row.compareDocumentPosition(check) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("caps the verdict lower on a phone, so the question keeps most of the screen", () => {
  layout({ banner: <div data-testid="verdict">Correct</div> });
  const row = screen.getByTestId("quiz-v2-banner-row");
  // It scrolls inside its own slot past the cap: 240px, and 192px on a
  // phone, where the bars above and this one are stuck over a short page.
  for (const cls of ["overflow-y-auto", "max-h-60", "max-md:max-h-48"]) {
    expect(row.className).toContain(cls);
  }
});

it("holds no gap for a verdict that is not there", () => {
  layout();
  const row = screen.getByTestId("quiz-v2-banner-row");
  expect(row).toBeEmptyDOMElement();
  expect(row.className).toContain("empty:hidden");
});

it("keeps the progress line still and slides only the question", () => {
  layout({ slideKey: "q1", leaving: true });
  const session = screen.getByTestId("quiz-v2-session");
  expect(session.contains(screen.getByTestId("p"))).toBe(true);
  const body = screen.getByTestId("quiz-v2-body");
  expect(body).toHaveTextContent("the question");
  expect(body.contains(screen.getByTestId("p"))).toBe(false);
  expect(screen.getByTestId("quiz-v2-root")).toHaveAttribute("data-screen", "session");
});

it("opens and closes the shortcut card from one button", () => {
  const onToggle = vi.fn();
  const { rerender } = render(
    <ShortcutsButton open={false} onToggle={onToggle}>
      <div data-testid="card" />
    </ShortcutsButton>,
  );
  const toggle = screen.getByTestId("quiz-v2-shortcuts-toggle");
  expect(toggle).toHaveAccessibleName("Keyboard shortcuts");
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByTestId("card")).toBeNull();
  fireEvent.click(toggle);
  expect(onToggle).toHaveBeenCalled();
  rerender(
    <ShortcutsButton open onToggle={onToggle}>
      <div data-testid="card" />
    </ShortcutsButton>,
  );
  expect(screen.getByTestId("card")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-shortcuts-toggle")).toHaveAttribute("aria-expanded", "true");
});
