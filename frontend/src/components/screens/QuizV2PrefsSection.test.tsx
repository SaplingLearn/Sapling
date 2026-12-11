// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { twStyle } from "@/test-utils/twStyle";

vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1" }) }));
const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("@/components/ToastProvider", () => ({ useToast: () => toast }));
const api = vi.hoisted(() => ({ fetchQuizV2Prefs: vi.fn(), saveQuizV2Prefs: vi.fn() }));
vi.mock("@/lib/quizV2/prefs", () => api);

import { QuizV2PrefsSection } from "./QuizV2PrefsSection";

const hints = () => screen.getByTestId("quiz-v2-prefs-hints-first");
const skip = () => screen.getByTestId("quiz-v2-prefs-skip-anytime");

beforeEach(() => {
  api.fetchQuizV2Prefs.mockResolvedValue({ skip_anytime: false });
  api.saveQuizV2Prefs.mockImplementation((_u: string, p: { skip_anytime: boolean }) => Promise.resolve(p));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("QuizV2PrefsSection", () => {
  it("is disabled on Hints before skip until the first load lands", async () => {
    render(<QuizV2PrefsSection />);
    expect(hints()).toBeDisabled();
    expect(skip()).toBeDisabled();
    expect(hints()).toHaveAttribute("aria-checked", "true");
    await waitFor(() => expect(skip()).toBeEnabled());
  });

  it("shows the saved choice, the copy, and the pill styling", async () => {
    api.fetchQuizV2Prefs.mockResolvedValue({ skip_anytime: true });
    render(<QuizV2PrefsSection />);
    await waitFor(() => expect(skip()).toHaveAttribute("aria-checked", "true"));
    expect(api.fetchQuizV2Prefs).toHaveBeenCalledWith("u1");
    expect(screen.getByRole("radiogroup", { name: "Hints and skip" })).toBeInTheDocument();
    expect(screen.getByText("Skip unlocks after you use all 3 hints on a question.")).toBeInTheDocument();
    expect(screen.getByText("Skip is always available, with no hints needed first.")).toBeInTheDocument();
    // The pill is the app's Toggle (small): a panel-coloured pill on the soft
    // track for the chosen option, plain muted text for the other.
    expect(twStyle(skip().parentElement!).backgroundColor).toBe("var(--bg-soft)");
    expect(skip()).toHaveClass("rounded-full", "bg-bg-panel", "shadow-sm", "text-sm");
    expect(hints()).toHaveClass("bg-transparent", "text-text-dim");
    expect(hints()).not.toHaveClass("bg-bg-panel");
  });

  it("selecting updates at once and saves", async () => {
    render(<QuizV2PrefsSection />);
    await waitFor(() => expect(skip()).toBeEnabled());
    fireEvent.click(skip());
    expect(skip()).toHaveAttribute("aria-checked", "true");
    expect(api.saveQuizV2Prefs).toHaveBeenCalledWith("u1", { skip_anytime: true });
  });

  it("puts the control back and toasts when the save fails", async () => {
    api.saveQuizV2Prefs.mockRejectedValue(new Error("no"));
    render(<QuizV2PrefsSection />);
    await waitFor(() => expect(skip()).toBeEnabled());
    fireEvent.click(skip());
    await waitFor(() => expect(hints()).toHaveAttribute("aria-checked", "true"));
    expect(skip()).toHaveAttribute("aria-checked", "false");
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("changed back"));
  });

  it("has one tab stop and arrow keys move between the radios", async () => {
    render(<QuizV2PrefsSection />);
    await waitFor(() => expect(skip()).toBeEnabled());
    expect(hints()).toHaveAttribute("tabindex", "0");
    expect(skip()).toHaveAttribute("tabindex", "-1");
    hints().focus();
    fireEvent.keyDown(hints(), { key: "ArrowRight" });
    expect(skip()).toHaveFocus();
    expect(skip()).toHaveAttribute("aria-checked", "true");
    expect(skip()).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(skip(), { key: "ArrowLeft" });
    expect(hints()).toHaveFocus();
    expect(hints()).toHaveAttribute("aria-checked", "true");
  });
});
