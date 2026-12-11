// @vitest-environment jsdom
/**
 * Settings → AI plan: the tier and today's use as a share, never dollars; no
 * meter when no limit applies; the tutor's sentence when today's limit is
 * used; the error and a retry when the read fails.
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const api = vi.hoisted(() => ({ fetchMyAiPlan: vi.fn() }));
vi.mock("@/lib/api", () => api);

import { AiPlanSection } from "./AiPlanSection";
import { tutorPauseMessage } from "@/components/learn/BudgetPausedBanner";

const RESET = "2026-12-08T00:00:00+00:00";
const plan = (over: Record<string, unknown> = {}) => ({
  tier: "plus", tier_name: "Plus", unlimited: false,
  custom_limit: false, used_fraction: 0.4, reset_at: RESET, ...over,
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AiPlanSection", () => {
  it("shows the tier and today's share with a meter", async () => {
    api.fetchMyAiPlan.mockResolvedValue(plan());
    render(<AiPlanSection userId="u1" />);
    expect(await screen.findByTestId("settings-ai-plan-tier")).toHaveTextContent("Plus");
    expect(screen.getByText("40% of today's AI used")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "Today's AI use" })).toHaveAttribute("aria-valuenow", "40");
    expect(screen.getByTestId("settings-ai-plan").textContent).not.toMatch(/\$/);
    expect(api.fetchMyAiPlan).toHaveBeenCalledWith("u1");
  });

  it("says when today's limit is used up, in the tutor's words", async () => {
    api.fetchMyAiPlan.mockResolvedValue(plan({ used_fraction: 1 }));
    render(<AiPlanSection userId="u1" />);
    const usage = await screen.findByTestId("settings-ai-plan-usage");
    expect(usage).toHaveTextContent("You've reached today's limit for AI features. It resets at");
    expect(usage).toHaveTextContent(tutorPauseMessage(RESET, false, false, true));
  });

  it("shows no meter when the plan has no limit", async () => {
    api.fetchMyAiPlan.mockResolvedValue(plan({ unlimited: true, used_fraction: null }));
    render(<AiPlanSection userId="u1" />);
    expect(await screen.findByTestId("settings-ai-plan-no-limit")).toHaveTextContent("Your plan has no daily limit.");
    expect(screen.queryByRole("meter")).toBeNull();
  });

  it("offers a retry when the plan can't be read", async () => {
    api.fetchMyAiPlan.mockRejectedValueOnce(new Error("503")).mockResolvedValueOnce(plan());
    render(<AiPlanSection userId="u1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Your plan couldn't be loaded.");
    fireEvent.click(screen.getByTestId("settings-ai-plan-retry"));
    expect(await screen.findByTestId("settings-ai-plan-tier")).toHaveTextContent("Plus");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
