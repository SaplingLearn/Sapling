// @vitest-environment jsdom
// A session's slim bar (boards 3, 11).
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionTopBar } from "./SessionTopBar";

afterEach(cleanup);

describe("SessionTopBar", () => {
  it("a plan session on a phone: CS 112 ›, the Plan pill, the title, Artifacts n and Wrap up", () => {
    const back = vi.fn();
    const toggle = vi.fn();
    const wrap = vi.fn();
    render(<SessionTopBar kind="plan" back={{ label: "CS 112", onClick: back }} title="Midterm 1 · session 3 of 4"
      artifacts={{ count: 1, open: false, onToggle: toggle }} wrapUp={{ label: "Wrap up", disabled: false, onClick: wrap }} />);
    fireEvent.click(screen.getByTestId("tutor-crumb-course"));
    expect(back).toHaveBeenCalledOnce();
    expect(screen.getByTestId("tutor-crumb-course").textContent?.trim()).toBe("CS 112");
    const kind = screen.getByTestId("tutor-session-kind");
    expect(kind.getAttribute("data-kind")).toBe("plan");
    expect(kind.textContent).toBe("Plan");
    expect(screen.getByTestId("tutor-session-title").textContent).toBe("Midterm 1 · session 3 of 4");
    expect(screen.getByTestId("tutor-session-title").getAttribute("aria-current")).toBe("page");
    const arts = screen.getByTestId("tutor-panel-toggle");
    expect(arts.getAttribute("aria-pressed")).toBe("false");
    expect(arts.textContent).toBe(" Artifacts1");
    fireEvent.click(arts);
    expect(toggle).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId("loop-close-button"));
    expect(wrap).toHaveBeenCalledOnce();
  });

  it("a plan session beside its sidebar: a breadcrumb, CS 112 › Midterm 1 (the current one); the session's h1 for screen readers only; no pill", () => {
    const back = vi.fn();
    render(<SessionTopBar kind="plan" back={{ label: "CS 112", onClick: back }} trail={["Midterm 1"]} title="Session 3 of 4" titleHidden pill={false}
      artifacts={{ count: 0, open: false, onToggle: () => {} }} wrapUp={{ label: "Wrap up", disabled: false, onClick: () => {} }} />);
    const nav = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(nav.textContent).toBe("CS 112›Midterm 1Session 3 of 4");
    expect(nav.querySelectorAll("[aria-hidden=true]")).toHaveLength(1); // the separator is not read
    const title = screen.getByRole("heading", { level: 1 });
    expect(title).toBe(screen.getByTestId("tutor-session-title"));
    expect(title.className).toContain("sr-only");
    expect(title.getAttribute("aria-current")).toBeNull();
    const plan = screen.getByText("Midterm 1");
    expect(plan.closest("button")).toBeNull(); // the plan is plain text, the current segment
    expect(plan.getAttribute("aria-current")).toBe("page");
    fireEvent.click(screen.getByTestId("tutor-crumb-course"));
    expect(back).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("tutor-session-kind")).toBeNull();
    expect(screen.getByTestId("tutor-panel-toggle")).toBeTruthy();
    expect(screen.getByTestId("loop-close-button")).toBeTruthy();
  });

  it("the crumbs truncate: the plan's title shrinks first, the course never does", () => {
    render(<SessionTopBar kind="plan" back={{ label: "CS 112", onClick: () => {} }} trail={["A very long plan title"]} title="Session 3 of 4" />);
    const plan = screen.getByText("A very long plan title");
    expect(plan.className).toContain("truncate");
    expect((plan.parentElement as HTMLElement).className).toContain("shrink-9");
    expect((screen.getByTestId("tutor-crumb-course").parentElement as HTMLElement).className).toContain("shrink-0");
    expect(screen.getByTestId("tutor-session-title").className).toContain("truncate");
  });

  it("a chat: CS 112 › the Chat pill and its title, the menu, no Artifacts or Wrap up", () => {
    render(<SessionTopBar kind="chat" back={{ label: "CS 112", onClick: () => {} }} title="Why is my reversal off by one?"
      menu={<button type="button" data-testid="chat-menu">More</button>} />);
    expect(screen.getByRole("navigation", { name: "Breadcrumb" }).textContent).toBe("CS 112›ChatWhy is my reversal off by one?");
    expect(screen.getByTestId("tutor-session-kind").getAttribute("data-kind")).toBe("chat");
    expect(screen.getByTestId("chat-menu")).toBeTruthy();
    expect(screen.queryByTestId("tutor-panel-toggle")).toBeNull();
    expect(screen.queryByTestId("loop-close-button")).toBeNull();
  });

  it("on a phone the bar wraps onto a second row instead of pushing its actions off screen", () => {
    // jsdom has no layout: the bar's narrow-screen rule is its classes (below md
    // it grows past 52px and wraps); learn-loop.spec.ts' 320px journey measures it.
    render(<SessionTopBar kind="session" back={{ label: "CS101", onClick: () => {} }} title="The whole course"
      wrapUp={{ label: "Wrap up", disabled: false, onClick: () => {} }} menu={<button type="button">+ New</button>} />);
    const bar = screen.getByTestId("tutor-topbar");
    expect(bar.className).toContain("h-13");
    for (const rule of ["max-md:flex-wrap", "max-md:h-auto", "max-md:min-h-13"]) expect(bar.className).toContain(rule);
  });

  it("an older plan-less session has no pill; no back without a course; Wrap up can wait", () => {
    render(<SessionTopBar kind="session" back={null} title="Recursion" wrapUp={{ label: "Wrapping up…", disabled: true, onClick: () => {} }} />);
    expect(screen.queryByTestId("tutor-session-kind")).toBeNull();
    expect(screen.queryByTestId("tutor-crumb-course")).toBeNull();
    expect(screen.getByTestId("loop-close-button")).toBeDisabled();
    expect(screen.getByTestId("loop-close-button").textContent).toBe("Wrapping up…");
  });
});
