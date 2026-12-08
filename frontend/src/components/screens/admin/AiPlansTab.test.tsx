// @vitest-environment jsdom
/**
 * Admin → Plans: the tier cards (read, edit, save), the "loop only" banner,
 * the top spenders by window, and a student's AI usage dialog: today against
 * the limit, the plan editor (custom amount validation, save payload) and the
 * spend breakdown.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ToastProvider", () => ({ useToast: () => toast }));

const api = vi.hoisted(() => ({
  adminAiTiers: vi.fn(),
  adminSetAiTier: vi.fn(),
  adminAiTopSpenders: vi.fn(),
  adminAiUser: vi.fn(),
  adminSetAiPlan: vi.fn(),
}));
vi.mock("@/lib/api", () => api);

// The usage dialog's chart loads through next/dynamic; render it in place.
vi.mock("next/dynamic", async () =>
  (await import("@/test-utils/mockNextDynamic")).mockNextDynamicModule(),
);

import { AiPlansTab } from "./AiPlansTab";
import { AiUsageDialog } from "./AiUsageDialog";

/** A promise the test settles by hand, to land replies out of order. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const TIERS = [
  { slug: "free", name: "Free", daily_usd_limit: 2, position: 1, updated_by: null, updated_at: null, stored: true, students: 0 },
  { slug: "plus", name: "Plus", daily_usd_limit: 5, position: 2, updated_by: null, updated_at: null, stored: true, students: 3 },
  { slug: "pro", name: "Pro", daily_usd_limit: null, position: 3, updated_by: null, updated_at: null, stored: true, students: 1 },
];

const ADA = {
  user_id: "u-ada", name: "Ada Lovelace", email: "ada@bu.edu", tier: "free", tier_name: "Free",
  limit_mode: "tier", limit_usd: 2, source: "tier:free", usd: 1.5, tokens: 40000, calls: 9,
};

const DETAIL = {
  user: { id: "u-ada", name: "Ada Lovelace", email: "ada@bu.edu" },
  plan: { user_id: "u-ada", tier: "free", limit_mode: "tier", daily_usd_limit: null, note: null,
          updated_by: null, updated_at: null, stored: false },
  status: { tier: "free", tier_name: "Free", limit_mode: "tier", limit_usd: 2, used_usd: 1.5,
            source: "tier:free", exceeded: false, reset_at: "2026-12-08T00:00:00+00:00" },
  all_features: true,
  spend: {
    user_id: "u-ada", days: 30, from: "2026-11-08T00:00:00+00:00", to: "2026-12-08T00:00:00+00:00",
    series: [{ date: "2026-12-06", usd: 0.5, tokens: 100, calls: 1 }, { date: "2026-12-07", usd: 1.5, tokens: 900, calls: 9 }],
    by_feature: [{ key: "chat_tutor", usd: 1.8, tokens: 900, calls: 8 }],
    by_model: [{ key: "claude-sonnet-5-5", usd: 2, tokens: 1000, calls: 10 }],
    totals: { usd: 2, tokens: 1000, calls: 10 }, month_usd: 2, all_time_usd: 12.25,
    all_time_calls: 80, first_call_at: "2026-10-01T00:00:00+00:00",
  },
};

const GRACE = {
  ...ADA, user_id: "u-grace", name: "Grace Hopper", email: "grace@bu.edu", tier: "pro", tier_name: "Pro Max", usd: 4.2,
};

const GRACE_DETAIL = {
  ...DETAIL,
  user: { id: "u-grace", name: "Grace Hopper", email: "grace@bu.edu" },
  status: { ...DETAIL.status, used_usd: 0.25 },
  spend: { ...DETAIL.spend, user_id: "u-grace", all_time_usd: 99 },
};

beforeEach(() => {
  api.adminAiTiers.mockResolvedValue({ flag: "on", tiers: TIERS });
  api.adminAiTopSpenders.mockResolvedValue({ days: 1, from: null, all_features: true, users: [ADA] });
  api.adminAiUser.mockResolvedValue(DETAIL);
  api.adminSetAiPlan.mockResolvedValue({ plan: DETAIL.plan });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AiPlansTab", () => {
  it("shows each tier's limit and who is on it", async () => {
    render(<AiPlansTab />);
    expect(await screen.findByTestId("admin-ai-tier-free-limit")).toHaveTextContent("$2.00 a day");
    expect(screen.getByTestId("admin-ai-tier-pro-limit")).toHaveTextContent("No limit");
    expect(screen.getByTestId("admin-ai-tier-plus")).toHaveTextContent("3 students");
    expect(screen.queryByTestId("admin-ai-plans-loop-only")).toBeNull();
  });

  it("warns when the llm_budget flag is off", async () => {
    api.adminAiTiers.mockResolvedValue({ flag: "off", tiers: TIERS });
    render(<AiPlansTab />);
    expect(await screen.findByTestId("admin-ai-plans-loop-only")).toHaveTextContent("every AI feature");
  });

  it("edits a tier's name and limit", async () => {
    api.adminSetAiTier.mockResolvedValue({ flag: "on", tiers: TIERS });
    render(<AiPlansTab />);
    fireEvent.click(await screen.findByTestId("admin-ai-tier-plus-edit"));
    const amount = screen.getByTestId("admin-ai-tier-plus-amount");
    fireEvent.change(amount, { target: { value: "abc" } });
    expect(screen.getByTestId("admin-ai-tier-plus-save")).toBeDisabled();
    fireEvent.change(amount, { target: { value: "7.5" } });
    fireEvent.change(screen.getByTestId("admin-ai-tier-plus-name"), { target: { value: " Plus+ " } });
    fireEvent.click(screen.getByTestId("admin-ai-tier-plus-save"));
    await waitFor(() => expect(api.adminSetAiTier).toHaveBeenCalledWith("plus", { name: "Plus+", daily_usd_limit: 7.5 }));
    expect(toast.success).toHaveBeenCalledWith("Plus+ saved");
  });

  it("saves a tier as unlimited", async () => {
    api.adminSetAiTier.mockResolvedValue({ flag: "on", tiers: TIERS });
    render(<AiPlansTab />);
    fireEvent.click(await screen.findByTestId("admin-ai-tier-free-edit"));
    fireEvent.click(screen.getByTestId("admin-ai-tier-free-unlimited"));
    fireEvent.click(screen.getByTestId("admin-ai-tier-free-save"));
    await waitFor(() => expect(api.adminSetAiTier).toHaveBeenCalledWith("free", { name: "Free", daily_usd_limit: null }));
  });

  it("lists today's top spenders with their share of the limit, and other windows", async () => {
    render(<AiPlansTab />);
    const row = await screen.findByTestId("admin-ai-spend-row-u-ada");
    expect(row).toHaveTextContent("Ada Lovelace");
    expect(row).toHaveTextContent("$1.50");
    expect(row).toHaveTextContent("75%");
    expect(api.adminAiTopSpenders).toHaveBeenCalledWith({ days: 1, limit: 50 });
    api.adminAiTopSpenders.mockResolvedValue({ days: 7, from: null, all_features: true, users: [] });
    fireEvent.click(within(screen.getByTestId("admin-ai-spend-window")).getByRole("radio", { name: "7 days" }));
    expect(await screen.findByTestId("admin-ai-spend-empty")).toHaveTextContent("No AI use in the last 7 days.");
    expect(api.adminAiTopSpenders).toHaveBeenLastCalledWith({ days: 7, limit: 50 });
  });

  it("opens a student's usage and saves a custom limit", async () => {
    render(<AiPlansTab />);
    fireEvent.click(await screen.findByTestId("admin-ai-spend-open-u-ada"));
    const dialog = await screen.findByTestId("admin-ai-usage");
    expect(await within(dialog).findByTestId("admin-ai-usage-today")).toHaveTextContent("$1.50");
    expect(within(dialog).getByTestId("admin-ai-usage-totals")).toHaveTextContent("$12.25");
    expect(within(dialog).getByTestId("admin-ai-usage-features")).toHaveTextContent("Chat tutor");
    expect(api.adminAiUser).toHaveBeenCalledWith("u-ada", 30);

    const save = within(dialog).getByTestId("admin-ai-usage-save");
    expect(save).toBeDisabled(); // nothing changed yet
    fireEvent.click(within(within(dialog).getByTestId("admin-ai-usage-tier")).getByRole("radio", { name: "Plus" }));
    fireEvent.click(within(within(dialog).getByTestId("admin-ai-usage-mode")).getByRole("radio", { name: "Custom" }));
    expect(save).toBeDisabled(); // a custom limit needs an amount
    fireEvent.change(within(dialog).getByTestId("admin-ai-usage-amount"), { target: { value: "3" } });
    fireEvent.change(within(dialog).getByTestId("admin-ai-usage-note"), { target: { value: " exam week " } });
    fireEvent.click(save);
    await waitFor(() => expect(api.adminSetAiPlan).toHaveBeenCalledWith("u-ada", {
      tier: "plus", limit_mode: "custom", daily_usd_limit: 3, note: "exam week",
    }));
    expect(toast.success).toHaveBeenCalledWith("Plan saved");
  });

  it("says when a student's limit covers the learning loop only", async () => {
    api.adminAiUser.mockResolvedValue({ ...DETAIL, all_features: false });
    render(<AiPlansTab />);
    fireEvent.click(await screen.findByTestId("admin-ai-spend-open-u-ada"));
    expect(await screen.findByTestId("admin-ai-usage-loop-only")).toBeInTheDocument();
  });

  it("draws its skeleton until the tiers arrive", async () => {
    const tiers = deferred<unknown>();
    api.adminAiTiers.mockReturnValue(tiers.promise);
    render(<AiPlansTab />);
    expect(screen.getByTestId("admin-ai-plans-skeleton")).toHaveAttribute("aria-busy", "true");
    tiers.resolve({ flag: "on", tiers: TIERS });
    expect(await screen.findByTestId("admin-ai-tier-free")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-ai-plans-skeleton")).toBeNull();
  });

  it("names a renamed tier in the spenders table", async () => {
    api.adminAiTopSpenders.mockResolvedValue({ days: 1, from: null, all_features: true, users: [GRACE] });
    render(<AiPlansTab />);
    expect(await screen.findByTestId("admin-ai-spend-row-u-grace")).toHaveTextContent("Pro Max");
  });

  it("says why the tiers didn't load, and tries again", async () => {
    api.adminAiTiers
      .mockRejectedValueOnce(Object.assign(new Error("boom"), { status: 503 }))
      .mockResolvedValueOnce({ flag: "on", tiers: TIERS });
    render(<AiPlansTab />);
    const retry = await screen.findByTestId("admin-ai-tiers-retry");
    expect(retry.closest("[role='alert']")).not.toBeNull();
    fireEvent.click(retry);
    expect(await screen.findByTestId("admin-ai-tier-free-limit")).toHaveTextContent("$2.00 a day");
    expect(screen.queryByTestId("admin-ai-tiers-retry")).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says why the spend didn't load, and tries again", async () => {
    api.adminAiTopSpenders
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce({ days: 1, from: null, all_features: true, users: [ADA] });
    render(<AiPlansTab />);
    const retry = await screen.findByTestId("admin-ai-spend-retry");
    expect(retry.closest("[role='alert']")).toHaveTextContent("Couldn't load AI spend.");
    fireEvent.click(retry);
    expect(await screen.findByTestId("admin-ai-spend-row-u-ada")).toBeInTheDocument();
  });

  it("a slow reply for an earlier window never lands over the window picked after it", async () => {
    const today = deferred<unknown>();
    api.adminAiTopSpenders.mockImplementation(({ days }: { days: number }) =>
      days === 1 ? today.promise : Promise.resolve({ days, from: null, all_features: true, users: [GRACE] }));
    render(<AiPlansTab />);
    expect(await screen.findByTestId("admin-ai-spend-skeleton")).toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId("admin-ai-spend-window")).getByRole("radio", { name: "30 days" }));
    expect(await screen.findByTestId("admin-ai-spend-row-u-grace")).toBeInTheDocument();
    await act(async () => { today.resolve({ days: 1, from: null, all_features: true, users: [ADA] }); });
    expect(screen.getByTestId("admin-ai-spend-row-u-grace")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-ai-spend-row-u-ada")).toBeNull();
    expect(screen.getByTestId("admin-ai-spend-table")).toHaveTextContent("Spent");
    expect(screen.getByTestId("admin-ai-spend-table")).not.toHaveTextContent("Spent today");
  });

  it("charts a student's daily spend with a View data table", async () => {
    render(<AiPlansTab />);
    fireEvent.click(await screen.findByTestId("admin-ai-spend-open-u-ada"));
    const chart = await screen.findByTestId("admin-ai-usage-bars");
    expect(within(chart).getByRole("img", { name: "AI cost per day" })).toBeInTheDocument();
    expect(within(chart).getByText("View data: AI cost per day")).toBeInTheDocument();
    expect(within(chart).getByRole("cell", { name: "2026-12-07" })).toBeInTheDocument();
  });
});

describe("AiUsageDialog", () => {
  it("a reply for the previous student never shows in the dialog opened after it", async () => {
    const ada = deferred<unknown>();
    api.adminAiUser.mockImplementation((id: string) => (id === "u-ada" ? ada.promise : Promise.resolve(GRACE_DETAIL)));
    const { rerender } = render(<AiUsageDialog target={{ id: "u-ada", name: "Ada Lovelace" }} onClose={() => {}} />);
    rerender(<AiUsageDialog target={{ id: "u-grace", name: "Grace Hopper" }} onClose={() => {}} />);
    const today = await screen.findByTestId("admin-ai-usage-today");
    expect(today).toHaveTextContent("$0.25");
    await act(async () => { ada.resolve(DETAIL); });
    expect(screen.getByTestId("admin-ai-usage-today")).toHaveTextContent("$0.25");
    expect(screen.getByTestId("admin-ai-usage-totals")).toHaveTextContent("$99.00");
    expect(screen.getByRole("dialog")).toHaveAccessibleName("AI usage: Grace Hopper");
  });

  it("says why the usage didn't load, and tries again", async () => {
    api.adminAiUser.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(DETAIL);
    render(<AiUsageDialog target={{ id: "u-ada" }} onClose={() => {}} />);
    const retry = await screen.findByTestId("admin-ai-usage-retry");
    expect(retry.closest("[role='alert']")).toHaveTextContent("Couldn't load this student's AI usage.");
    fireEvent.click(retry);
    expect(await screen.findByTestId("admin-ai-usage-today")).toHaveTextContent("$1.50");
  });
});
