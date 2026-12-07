// @vitest-environment jsdom
/**
 * Component tests for the admin analytics screen (#121 — data layer + raw
 * tables; charts come with #122).
 *
 * What these pin:
 *   - the admin gate (non-admins get the Admin-screen refusal, zero fetches);
 *   - all four panels render live data from the /api/admin/analytics wrappers;
 *   - a failed panel load shows a banner + retry that refetches (the house
 *     "error && !data" pattern), without blanking the other panels;
 *   - the range presets drive every query (new `from` on refetch);
 *   - a truncated aggregation surfaces its badge (never silent partial data).
 */

import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const userState = vi.hoisted(() => ({ isAdmin: true, userReady: true, userId: "admin-1", profileReady: true }));
vi.mock("@/context/UserContext", () => ({
  useUser: () => userState,
}));

vi.mock("../TopBar", () => ({
  TopBar: ({ title }: { title: string }) => <div>{title}</div>,
}));

// Hoisted toast spies — background-reload failures surface via toast.error
// (the #463 Calendar convention), never via the banner once data exists.
const toastSpies = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
}));
vi.mock("../ToastProvider", () => ({
  useToast: () => toastSpies,
}));

vi.mock("../Icon", () => ({
  Icon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`} />,
}));

const api = vi.hoisted(() => ({
  adminUsageSummary: vi.fn(),
  adminUsageByUser: vi.fn(),
  adminLlmCost: vi.fn(),
  adminErrors: vi.fn(),
  adminLearningLoopKpis: vi.fn(),
}));
vi.mock("@/lib/api", () => api);

// Charts are lazy-loaded via next/dynamic in the screen; the shared
// passthrough renders them synchronously (re-rendering once late
// resolutions land).
vi.mock("next/dynamic", async () =>
  (await import("@/test-utils/mockNextDynamic")).mockNextDynamicModule(),
);

import { AdminAnalytics, LearningLoopPanelBody } from "./AdminAnalytics";
import type { LoopFunnelWindow, LoopGainWindow, LoopLearningGain } from "@/lib/types";

const RANGE = { from: "2026-06-30T12:00:00.000Z", to: "2026-07-30T12:00:00.000Z" };

const summaryFixture = {
  range: RANGE,
  total_events: 42,
  distinct_active_users: 7,
  by_event_type: [{ event_type: "note.created", count: 20 }],
  truncated: false,
  series: [
    { date: "2026-07-10", count: 12 },
    { date: "2026-07-12", count: 30 },
    { date: "2026-07-15", count: 4 }, // rate denominator for the errors-panel day
  ],
};
const byUserFixture = {
  range: RANGE,
  total_users: 2,
  limit: 50,
  offset: 0,
  users: [
    { user_id: "u-alpha", event_count: 5, by_category: { usage: 5 }, llm_cost_usd: 1.23, total_tokens: 456 },
    { user_id: "u-beta", event_count: 9, by_category: { usage: 9 }, llm_cost_usd: 0.5, total_tokens: 100 },
  ],
  truncated: false,
};
const costFixture = {
  range: RANGE,
  group_by: "feature",
  rows: [{ key: "quiz", calls: 3, prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost_usd: 0.5 }],
  totals: { calls: 3, prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost_usd: 0.5 },
  truncated: true,
  series: [{ date: "2026-07-10", calls: 3, total_tokens: 15, cost_usd: 0.5 }],
};
const errorsFixture = {
  range: RANGE,
  total: 1,
  limit: 50,
  offset: 0,
  errors: [{
    created_at: "2026-07-15T09:00:00+00:00", event_type: "error.5xx", request_id: "r1",
    user_id: "u-alpha", path: "/api/quiz", method: "POST", status_code: 500, duration_ms: 12.3,
  }],
  truncated: false,
  series: [{ date: "2026-07-15", count: 1 }],
};

const emptyCalibration = {
  n: 0, brier: null, mean_predicted: null, observed_rate: null, ece: null,
  bins: [0, 1, 2, 3, 4].map(i => ({ lo: i / 5, hi: (i + 1) / 5, n: 0, mean_predicted: null, observed: null })),
};
const emptyGain = {
  n: 0, pre_correct_rate: null, post_correct_rate: null, paired_difference: null,
  improved: 0, same: 0, worse: 0,
};
/** spec §13 A126: a window's intervals and visibility stratum — none by default. */
const noExtras = {
  students: 0, post_correct_ci: null, paired_difference_ci: null,
  visibility_loss: emptyGain, visibility_unreported: 0,
};
const emptyWindow = (window_days: number, excluded_retired = 0) => ({
  window_days, posttests: 0, excluded_retired, ...emptyGain, ...noExtras, delayed: emptyGain,
});
const funnelRow = (window_days: number, counts: Partial<LoopFunnelWindow> = {}): LoopFunnelWindow => ({
  window_days, due: 0, opened: 0, answered: 0, unassisted: 0, expired: 0, open: 0, skipped: 0,
  skip_reasons: { no_items: 0, exhausted: 0, reported: 0 }, not_opened: 0, still_open: 0, ...counts,
});
const gainOf = (windows: LoopGainWindow[], extra: Partial<LoopLearningGain> = {}): LoopLearningGain => ({
  delayed_min_days: 7,
  ci: { method: "student_cluster_bootstrap_percentile", level: 0.95, resamples: 2000, seed: "s" },
  windows,
  delay_bins: [7, 14, 28, 42].map((lo, i, all) => ({ lo_days: lo, hi_days: all[i + 1] ?? null, posttests: 0, ...emptyGain })),
  delay_unknown: 0,
  delay_out_of_range: 0,
  funnel: [funnelRow(7), funnelRow(28)],
  ...extra,
});
const learningGain = gainOf([
  {
    window_days: 7, posttests: 6, excluded_retired: 0,
    n: 5, pre_correct_rate: 0.4, post_correct_rate: 0.8, paired_difference: 0.4,
    improved: 2, same: 3, worse: 0,
    ...noExtras,
    delayed: { n: 2, pre_correct_rate: 0.5, post_correct_rate: 1, paired_difference: 0.5, improved: 1, same: 1, worse: 0 },
  },
  emptyWindow(28),
]);
const week = (week_start: string, mean_rung: number, steps: number) => ({ week_start, mean_rung, steps });
const loopFixture = {
  range: RANGE,
  steps_total: 40, banded_steps: 20, in_band: 15, in_band_share: 0.75,
  // spec §10 htc_k: per concept, the mean hint rung of its correct steps per week
  htc_k_trend: [
    { concept_id: "node-falling", weeks: [week("2026-10-12", 2.5, 4), week("2026-10-19", 1, 6)], direction: "falling" as const },
    { concept_id: "node-new", weeks: [week("2026-10-19", 3, 2)], direction: "insufficient" as const },
    { concept_id: "node-rising", weeks: [week("2026-10-05", 0.5, 2), week("2026-10-12", 1, 3), week("2026-10-19", 2.25, 4)], direction: "rising" as const },
  ],
  unassisted_next_session: { sessions: 10, successes: 6, rate: 0.6, quiz_ask_excluded: 1 },
  caught_leaks: 1, served_reveals: 0, unscanned_turns: 0,
  ceiling_compliance: { steps: 40, compliant: 39, rate: 0.975 },
  earnest_revise: { graded_steps: 0, earnest_blocked: 0, unmeasured_steps: 0, rate: null, gate: "inconclusive" as const },
  gates: { zero_leaks: true, ceiling_compliance_ok: true, earnest_revise_ok: null },
  calibration: {
    all: {
      n: 4, brier: 0.21, mean_predicted: 0.82, observed_rate: 0.5, ece: 0.32,
      bins: [
        ...emptyCalibration.bins.slice(0, 4),
        { lo: 0.8, hi: 1, n: 4, mean_predicted: 0.82, observed: 0.5 },
      ],
    },
    posttest: emptyCalibration,
    excluded_void: 0,
  },
  // spec §13 A127: one channel; "sure" right 2 of 4 (overconfident), no "fairly_sure" answers
  confidence_calibration: {
    all: {
      n: 5, mean_stated: 0.72, observed_rate: 0.4, overconfidence: 0.32, brier: 0.31,
      levels: [
        { level: "guessing", stated: 0.2, n: 1, correct: 0, observed: 0 },
        { level: "fairly_sure", stated: 0.55, n: 0, correct: 0, observed: null },
        { level: "sure", stated: 0.85, n: 4, correct: 2, observed: 0.5 },
      ],
    },
    channels: [{
      channel: "free_response",
      n: 5, mean_stated: 0.72, observed_rate: 0.4, overconfidence: 0.32, brier: 0.31,
      levels: [
        { level: "guessing", stated: 0.2, n: 1, correct: 0, observed: 0 },
        { level: "fairly_sure", stated: 0.55, n: 0, correct: 0, observed: null },
        { level: "sure", stated: 0.85, n: 4, correct: 2, observed: 0.5 },
      ],
    }],
  },
  learning_gain: learningGain,
  truncated: false,
};

function primeHappyPath() {
  api.adminUsageSummary.mockResolvedValue(summaryFixture);
  api.adminUsageByUser.mockResolvedValue(byUserFixture);
  api.adminLlmCost.mockResolvedValue(costFixture);
  api.adminErrors.mockResolvedValue(errorsFixture);
  api.adminLearningLoopKpis.mockResolvedValue(loopFixture);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  userState.isAdmin = true;
  userState.profileReady = true;
});

describe("AdminAnalytics", () => {
  it("refuses non-admins without fetching anything", () => {
    userState.isAdmin = false;
    render(<AdminAnalytics />);
    expect(screen.getByText(/don't have admin access/i)).toBeTruthy();
    expect(api.adminUsageSummary).not.toHaveBeenCalled();
    expect(api.adminErrors).not.toHaveBeenCalled();
  });

  it("shows the page's skeleton, not a refusal, until the profile says who is asking", () => {
    userState.isAdmin = false;
    userState.profileReady = false;
    render(<AdminAnalytics />);
    expect(screen.getByTestId("admin-analytics-skeleton")).toBeTruthy();
    expect(screen.queryByText(/don't have admin access/i)).toBeNull();
    expect(api.adminUsageSummary).not.toHaveBeenCalled();
  });

  it("renders all four panels from the live wrappers", async () => {
    primeHappyPath();
    render(<AdminAnalytics />);
    await waitFor(() => {
      expect(screen.getByText("42")).toBeTruthy(); // total events stat
      // Chart labels + table fallbacks both carry these — multiple matches are expected.
      expect(screen.getAllByText("note.created").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("u-alpha")).toBeTruthy();
      expect(screen.getAllByText("quiz").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("error.5xx")).toBeTruthy();
    });
  });

  it("shows a banner + retry for a failed panel and refetches on retry", async () => {
    primeHappyPath();
    api.adminUsageSummary.mockRejectedValueOnce(new Error("boom"));
    render(<AdminAnalytics />);
    const retry = await screen.findByTestId("admin-analytics-usage-retry");
    // The other panels keep their data — a single failed panel never blanks the page.
    expect(screen.getByText("u-alpha")).toBeTruthy();
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByText("42")).toBeTruthy());
    expect(api.adminUsageSummary).toHaveBeenCalledTimes(2);
  });

  it("range presets drive every query", async () => {
    primeHappyPath();
    render(<AdminAnalytics />);
    await screen.findByText("42");
    const before = api.adminUsageSummary.mock.calls.length;
    fireEvent.click(screen.getByTestId("admin-analytics-range-7d"));
    await waitFor(() => expect(api.adminUsageSummary.mock.calls.length).toBeGreaterThan(before));
    const lastSummary = api.adminUsageSummary.mock.calls.at(-1)![0];
    const lastErrors = api.adminErrors.mock.calls.at(-1)![0];
    expect(lastSummary.from).toBe(lastErrors.from); // one range drives all panels
    const spanMs = new Date(lastSummary.to).getTime() - new Date(lastSummary.from).getTime();
    expect(spanMs).toBe(7 * 86_400_000);
  });

  it("surfaces the truncation badge when an aggregation was capped", async () => {
    primeHappyPath();
    render(<AdminAnalytics />);
    await screen.findAllByText("quiz");
    expect(screen.getByText(/truncated/i)).toBeTruthy();
  });

  it("toasts a failed background reload and keeps the loaded view (no banner)", async () => {
    primeHappyPath();
    render(<AdminAnalytics />);
    await screen.findByText("42");
    api.adminUsageSummary.mockRejectedValueOnce(new Error("reload boom"));
    fireEvent.click(screen.getByTestId("admin-analytics-range-7d"));
    await waitFor(() => expect(toastSpies.error).toHaveBeenCalled());
    // Stale-but-loaded data stays visible; the initial-load banner never appears.
    expect(screen.getByText("42")).toBeTruthy();
    expect(screen.queryByTestId("admin-analytics-usage-retry")).toBeNull();
  });

  it("ignores a stale response that resolves after a newer request", async () => {
    primeHappyPath();
    let resolveStale!: (v: typeof summaryFixture) => void;
    // First (30d) summary request hangs; the later (7d) one resolves first.
    api.adminUsageSummary
      .mockReturnValueOnce(new Promise((r) => { resolveStale = r; }))
      .mockResolvedValueOnce({ ...summaryFixture, total_events: 99 });
    render(<AdminAnalytics />);
    await screen.findByText("u-alpha"); // other panels loaded
    fireEvent.click(screen.getByTestId("admin-analytics-range-7d"));
    await screen.findByText("99");
    resolveStale(summaryFixture); // the out-of-order 30d response lands late
    await waitFor(() => expect(screen.queryByText("42")).toBeNull());
    expect(screen.getByText("99")).toBeTruthy();
  });

  it("clamps an inverted custom range instead of sending from > to", async () => {
    primeHappyPath();
    render(<AdminAnalytics />);
    await screen.findByText("42");
    // Move `from` past the current `to` — the `to` edge must be dragged along.
    fireEvent.change(screen.getByTestId("admin-analytics-range-from"), {
      target: { value: "2099-09-01" },
    });
    await waitFor(() => {
      const last = api.adminUsageSummary.mock.calls.at(-1)![0];
      expect(last.from).toBe("2099-09-01T00:00:00.000Z");
      expect(last.to >= last.from).toBe(true);
    });
  });

  it("requests day bucketing for the trend panels (#122)", async () => {
    primeHappyPath();
    render(<AdminAnalytics />);
    await screen.findByText("42");
    expect(api.adminUsageSummary.mock.calls.at(-1)![0].bucket).toBe("day");
    expect(api.adminLlmCost.mock.calls.at(-1)![0].bucket).toBe("day");
    expect(api.adminErrors.mock.calls.at(-1)![0].bucket).toBe("day");
    expect(api.adminUsageByUser.mock.calls.at(-1)![0].bucket).toBeUndefined();
  });

  it("renders the trend charts and the event-type bars from the series (#122)", async () => {
    primeHappyPath();
    render(<AdminAnalytics />);
    await screen.findByText("42");
    expect(await screen.findByRole("img", { name: "Events per day" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Cost per day" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Tokens per day" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Errors per day" })).toBeTruthy();
    // Labeled as a RATE — errors ÷ events joined across panels.
    expect(screen.getByRole("img", { name: "Error rate per day" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Top event types" })).toBeTruthy();
  });

  it("keeps table fallbacks behind every chart, day series included (#122 a11y)", async () => {
    primeHappyPath();
    render(<AdminAnalytics />);
    await screen.findByText("42");
    // The #121 category tables survive, and each day-series chart cluster now
    // has a "View data" table twin (the hover tooltip has no keyboard path).
    // Summaries carry per-chart labels so screen-reader users can tell the
    // five disclosures apart.
    expect(screen.getAllByText(/^View data: /).length).toBeGreaterThanOrEqual(5);
    for (const label of [
      "View data: events per day",
      "View data: event types",
      "View data: cost per day",
      "View data: cost breakdown",
      "View data: errors per day",
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    const panel = (name: string) =>
      within(screen.getByRole("heading", { name }).closest("section") as HTMLElement);
    // Usage day table: the plotted 2026-07-10 value plus an explicit
    // zero-filled gap day (2026-07-11 is absent from the sparse series).
    const usageRow = panel("Usage").getByText("2026-07-10").closest("tr")!;
    expect(within(usageRow).getByText("12")).toBeTruthy();
    const gapRow = panel("Usage").getByText("2026-07-11").closest("tr")!;
    expect(within(gapRow).getByText("0")).toBeTruthy();
    // Cost day table mirrors CostDayPoint: calls, tokens, and formatted cost.
    const costRow = panel("LLM cost").getByText("2026-07-10").closest("tr")!;
    expect(within(costRow).getByText("3")).toBeTruthy();
    expect(within(costRow).getByText("15")).toBeTruthy();
    expect(within(costRow).getByText("$0.50")).toBeTruthy();
    // Errors day table: the absolute count and the cross-panel rate
    // (1 error ÷ 4 events on 2026-07-15).
    const errRow = panel("Errors").getByText("2026-07-15").closest("tr")!;
    expect(within(errRow).getByText("1")).toBeTruthy();
    expect(within(errRow).getByText("25%")).toBeTruthy();
  });

  it("withholds the error rate when the summary payload belongs to a different range", async () => {
    // The hooks keep their last payload during a range-change reload, so the
    // errors panel can briefly see a summary from the OLD range. The rate
    // must show its waiting state, not an all-0% line fabricated from
    // zero-filled stale days (#491 review).
    primeHappyPath();
    api.adminUsageSummary.mockResolvedValue({
      ...summaryFixture,
      range: { from: "2026-05-01T00:00:00.000Z", to: "2026-05-31T00:00:00.000Z" },
    });
    render(<AdminAnalytics />);
    await screen.findByText("error.5xx");
    expect(screen.getByText(/appears once the usage events-per-day series loads/i)).toBeTruthy();
    expect(screen.queryByRole("img", { name: "Error rate per day" })).toBeNull();
    // The errors day table shows the absolute count but no fabricated 0% rate.
    const errPanel = within(
      screen.getByRole("heading", { name: "Errors" }).closest("section") as HTMLElement,
    );
    for (const cell of errPanel.getAllByText("2026-07-15")) {
      const row = cell.closest("tr");
      if (row) expect(within(row).queryByText("0%")).toBeNull();
    }
  });

  it("sorts the users table by a clicked column (#122)", async () => {
    primeHappyPath();
    render(<AdminAnalytics />);
    await screen.findByText("u-alpha");
    const order = () => {
      const cells = screen.getAllByText(/^u-(alpha|beta)$/).map((el) => el.textContent);
      return cells;
    };
    expect(order()).toEqual(["u-alpha", "u-beta"]); // server order (cost desc)
    fireEvent.click(screen.getByTestId("admin-analytics-users-sort-events"));
    await waitFor(() => expect(order()).toEqual(["u-beta", "u-alpha"])); // events desc
  });
});


describe("Learning loop panel (spec §10, §13 A110)", () => {
  it("loads over the same range and shows the gates as pass / inconclusive", async () => {
    primeHappyPath();
    render(<AdminAnalytics />);
    const panel = await screen.findByTestId("admin-loop-gate-leaks");
    expect(panel.getAttribute("data-state")).toBe("pass");
    expect(screen.getByTestId("admin-loop-gate-ceiling").getAttribute("data-state")).toBe("pass");
    // No graded step carries the signal: inconclusive, never a silent pass.
    expect(screen.getByTestId("admin-loop-gate-earnest").getAttribute("data-state")).toBe("inconclusive");
    expect(api.adminLearningLoopKpis).toHaveBeenCalledWith(
      expect.objectContaining({ from: expect.any(String), to: expect.any(String) }),
    );
  });

  it("shows calibration bins, and an empty report as no observations rather than zeros", () => {
    render(<LearningLoopPanelBody d={loopFixture} />);
    const all = screen.getByTestId("admin-loop-calibration-all");
    expect(within(all).getByText("0.8–1.0")).toBeTruthy();
    expect(within(all).getAllByText("50%").length).toBeGreaterThan(0); // observed in the top bin
    const post = screen.getByTestId("admin-loop-calibration-posttest");
    expect(within(post).getByText("No independent observations in this range.")).toBeTruthy();
  });

  it("shows each concept's hints-to-criterion trend, the rising ones first (spec §10 htc_k)", () => {
    render(<LearningLoopPanelBody d={loopFixture} />);
    const panel = screen.getByTestId("admin-loop-htc-trend");
    expect(within(panel).getByTestId("admin-loop-htc-summary").textContent).toBe("Rising 1 · Flat 0 · Falling 1 · One week only 1");
    const rows = within(panel).getAllByTestId(/^admin-loop-htc-row-/).map(r => r.getAttribute("data-testid"));
    // a single week has no trend: counted, not listed
    expect(rows).toEqual(["admin-loop-htc-row-node-rising", "admin-loop-htc-row-node-falling"]);
    const rising = within(panel).getByTestId("admin-loop-htc-row-node-rising");
    expect(within(rising).getByText("H0.5 (2)")).toBeTruthy(); // first week, with its n
    expect(within(rising).getByText("H2.3 (4)")).toBeTruthy(); // last week, 2.25 to one decimal
    expect(within(rising).getByText("9")).toBeTruthy(); // steps over the window
    expect(within(rising).getByText("Rising")).toBeTruthy();
  });

  it("says when no correct step carries a hint level, rather than an empty table", () => {
    render(<LearningLoopPanelBody d={{ ...loopFixture, htc_k_trend: [] }} />);
    expect(screen.getByTestId("admin-loop-htc-empty")).toBeTruthy();
    expect(screen.queryByTestId("admin-loop-htc-summary")).toBeNull();
  });

  it("counts concepts with one week only, without an empty table", () => {
    render(<LearningLoopPanelBody d={{ ...loopFixture, htc_k_trend: [loopFixture.htc_k_trend[1]] }} />);
    expect(screen.getByTestId("admin-loop-htc-summary").textContent).toContain("One week only 1");
    expect(within(screen.getByTestId("admin-loop-htc-trend")).queryByRole("table")).toBeNull();
  });

  it("counts the answers to retired questions the calibration left out (spec §13 A123)", () => {
    const { rerender } = render(<LearningLoopPanelBody d={loopFixture} />);
    expect(screen.queryByTestId("admin-loop-calibration-void")).toBeNull();
    rerender(<LearningLoopPanelBody d={{ ...loopFixture, calibration: { ...loopFixture.calibration, excluded_void: 3 } }} />);
    expect(screen.getByTestId("admin-loop-calibration-void").textContent).toContain(
      "3 answers to retired questions left out",
    );
  });

  it("shows the students' stated confidence against correctness per channel (spec §13 A127)", () => {
    render(<LearningLoopPanelBody d={loopFixture} />);
    const table = screen.getByTestId("admin-loop-confidence");
    expect(within(table).getByText("Overconfidence")).toBeTruthy();
    expect(within(table).getByText("+32.0 pp")).toBeTruthy();
    const sure = screen.getByTestId("admin-loop-confidence-free_response-sure");
    expect(within(sure).getByText("Free response")).toBeTruthy();
    expect(within(sure).getByText("Sure")).toBeTruthy();
    expect(within(sure).getByText("4")).toBeTruthy(); // answers
    expect(within(sure).getByText("85%")).toBeTruthy(); // stated
    expect(within(sure).getByText("50%")).toBeTruthy(); // correct
    // a level nobody chose reads as a dash, never a zero rate
    const fairly = screen.getByTestId("admin-loop-confidence-free_response-fairly_sure");
    expect(within(fairly).getByText("—")).toBeTruthy();
    expect(within(screen.getByTestId("admin-loop-confidence-free_response-all")).getByText("40%")).toBeTruthy();
  });

  it("says so when no answer in the range stated a confidence", () => {
    const none = {
      ...loopFixture,
      confidence_calibration: {
        all: {
          n: 0, mean_stated: null, observed_rate: null, overconfidence: null, brier: null,
          levels: [
            { level: "guessing", stated: 0.2, n: 0, correct: 0, observed: null },
            { level: "fairly_sure", stated: 0.55, n: 0, correct: 0, observed: null },
            { level: "sure", stated: 0.85, n: 0, correct: 0, observed: null },
          ],
        },
        channels: [],
      },
    };
    render(<LearningLoopPanelBody d={none} />);
    expect(screen.getByTestId("admin-loop-confidence").textContent).toContain(
      "No answers with a stated confidence in this range.",
    );
    expect(screen.queryByTestId("admin-loop-confidence-free_response-all")).toBeNull();
  });

  it("marks a failing gate", () => {
    render(<LearningLoopPanelBody d={{ ...loopFixture, gates: { ...loopFixture.gates, zero_leaks: false } }} />);
    expect(screen.getByTestId("admin-loop-gate-leaks").getAttribute("data-state")).toBe("fail");
  });

  it("shows what each gate counted: reveals served, leaks caught, turns unscanned, steps measured (#866 K57)", () => {
    render(<LearningLoopPanelBody d={loopFixture} />);
    const counts = screen.getByTestId("admin-loop-gate-counts").textContent;
    expect(counts).toContain("0 served reveals");
    expect(counts).toContain("1 leak caught and cut before serving");
    expect(counts).toContain("0 turns served unscanned");
    expect(counts).toContain("ceiling compliance over 40 steps");
    expect(screen.queryByTestId("admin-loop-gate-unscanned")).toBeNull();
  });

  it("says the zero-reveal gate cannot vouch for turns served unscanned (#866 K57)", () => {
    render(<LearningLoopPanelBody d={{ ...loopFixture, unscanned_turns: 3 }} />);
    expect(screen.getByTestId("admin-loop-gate-counts").textContent).toContain("3 turns served unscanned");
    const note = screen.getByTestId("admin-loop-gate-unscanned").textContent;
    expect(note).toContain("3 tutor turns were served without the answer scan");
    expect(note).toContain("cannot vouch for what they said");
  });

  it("an unmeasured ceiling gate is inconclusive, never a red fail (#866 K56)", () => {
    render(
      <LearningLoopPanelBody
        d={{ ...loopFixture, ceiling_compliance: { steps: 0, compliant: 0, rate: null },
          gates: { ...loopFixture.gates, ceiling_compliance_ok: null } }}
      />,
    );
    const chip = screen.getByTestId("admin-loop-gate-ceiling");
    expect(chip.getAttribute("data-state")).toBe("inconclusive");
    expect(chip.className).not.toContain("chip--err");
    expect(screen.getByTestId("admin-loop-gate-counts").textContent).toContain("ceiling compliance over 0 steps");
  });

  it("shows the pre/post gain per fixed window, with the delayed stratum under each (spec §13 A112)", () => {
    render(<LearningLoopPanelBody d={loopFixture} />);
    const week = screen.getByTestId("admin-loop-gain-7");
    expect(within(week).getByText("7 days")).toBeTruthy();
    expect(within(week).getByText("6")).toBeTruthy(); // post-tests, paired or not
    expect(within(week).getByText("5")).toBeTruthy(); // pairs
    expect(within(week).getByText("40%")).toBeTruthy(); // pre-test correct
    expect(within(week).getByText("80%")).toBeTruthy(); // post-test correct
    expect(within(week).getByText("+40.0 pp")).toBeTruthy(); // paired change
    expect(within(week).getByText("2 / 3 / 0")).toBeTruthy();
    const delayed = screen.getByTestId("admin-loop-gain-7-delayed");
    expect(within(delayed).getByText("↳ no practice in the 7 days before")).toBeTruthy();
    expect(within(delayed).getByText("+50.0 pp")).toBeTruthy();
    expect(within(delayed).getByText("100%")).toBeTruthy();
  });

  it("shows an empty window as dashes rather than zero rates", () => {
    render(<LearningLoopPanelBody d={loopFixture} />);
    const month = screen.getByTestId("admin-loop-gain-28");
    expect(within(month).getAllByText("—").length).toBe(3); // pre, post, paired change
    expect(within(month).queryByText("0%")).toBeNull();
    expect(within(month).getByText("0 / 0 / 0")).toBeTruthy();
  });

  it("says so when no unaided post-test was answered in the range", () => {
    const none = { ...loopFixture, learning_gain: gainOf([emptyWindow(7), emptyWindow(28)]) };
    render(<LearningLoopPanelBody d={none} />);
    expect(screen.getByTestId("admin-loop-gain").textContent).toContain("No unaided post-test outcomes in this range.");
    expect(screen.queryByTestId("admin-loop-gain-7")).toBeNull();
    expect(screen.queryByTestId("admin-loop-funnel")).toBeNull(); // nothing came due either
  });

  it("shows per window how many outcomes a retired item left out (spec §13 A112 × A113)", () => {
    const withRetired = {
      ...loopFixture,
      learning_gain: gainOf([{ ...learningGain.windows[0], excluded_retired: 2 }, learningGain.windows[1]]),
    };
    render(<LearningLoopPanelBody d={withRetired} />);
    expect(screen.getByText("Excluded: item retired")).toBeTruthy();
    expect(screen.getByTestId("admin-loop-gain-7-excluded").textContent).toBe("2");
    expect(screen.getByTestId("admin-loop-gain-28-excluded").textContent).toBe("0");
    // the delayed stratum is a subset of the window's pairs: no count of its own
    expect(screen.queryByTestId("admin-loop-gain-7-delayed-excluded")).toBeNull();
    expect(within(screen.getByTestId("admin-loop-gain-7-delayed")).getAllByText("—").length).toBe(2);
  });

  it("keeps the table when every outcome in range was left out for a retired item", () => {
    const allRetired = { ...loopFixture, learning_gain: gainOf([emptyWindow(7, 3), emptyWindow(28)]) };
    render(<LearningLoopPanelBody d={allRetired} />);
    expect(screen.getByTestId("admin-loop-gain").textContent).not.toContain("No unaided post-test outcomes");
    expect(screen.getByTestId("admin-loop-gain-7-excluded").textContent).toBe("3");
  });

  // ── spec §13 A126: intervals, the visibility stratum, the delay, the funnel ──

  it("shows each window's bootstrap intervals under its rates", () => {
    const withCi = {
      ...loopFixture,
      learning_gain: gainOf([
        { ...learningGain.windows[0], students: 4, post_correct_ci: [0.6, 1] as [number, number],
          paired_difference_ci: [0.1, 0.7] as [number, number] },
        learningGain.windows[1],
      ]),
    };
    render(<LearningLoopPanelBody d={withCi} />);
    expect(screen.getByTestId("admin-loop-gain-7-post-ci").textContent).toBe("60% to 100%");
    expect(screen.getByTestId("admin-loop-gain-7-diff-ci").textContent).toBe("+10.0 pp to +70.0 pp");
    expect(screen.queryByTestId("admin-loop-gain-28-post-ci")).toBeNull(); // no interval: no line
    expect(within(screen.getByTestId("admin-loop-gain-7")).getByText("80%")).toBeTruthy();
    expect(screen.getByTestId("admin-loop-gain-ci-note").textContent).toContain("2,000-resample bootstrap over students");
  });

  it("reports the page-hidden stratum beside the whole, excluding nothing", () => {
    const hidden = {
      ...loopFixture,
      learning_gain: gainOf([
        { ...learningGain.windows[0], visibility_unreported: 1,
          visibility_loss: { n: 1, pre_correct_rate: 0, post_correct_rate: 1, paired_difference: 1, improved: 1, same: 0, worse: 0 } },
        learningGain.windows[1],
      ]),
    };
    render(<LearningLoopPanelBody d={hidden} />);
    const row = screen.getByTestId("admin-loop-gain-7-hidden");
    expect(within(row).getByText("↳ page hidden while answering")).toBeTruthy();
    expect(within(row).getByText("+100.0 pp")).toBeTruthy();
    expect(within(screen.getByTestId("admin-loop-gain-7")).getByText("5")).toBeTruthy(); // the pairs stand
    expect(screen.getByTestId("admin-loop-gain-ci-note").textContent).toContain("1 outcomes have no page-visibility record");
  });

  it("bins the outcomes by the delay they actually had", () => {
    const binned = {
      ...loopFixture,
      learning_gain: gainOf(learningGain.windows, {
        delay_bins: [
          { lo_days: 7, hi_days: 14, posttests: 3, ...emptyGain, n: 2, post_correct_rate: 0.5 },
          { lo_days: 42, hi_days: null, posttests: 1, ...emptyGain },
        ],
        delay_unknown: 2,
      }),
    };
    render(<LearningLoopPanelBody d={binned} />);
    const week = screen.getByTestId("admin-loop-delay-7");
    expect(within(week).getByText("7–13")).toBeTruthy();
    expect(within(week).getByText("50%")).toBeTruthy();
    expect(within(screen.getByTestId("admin-loop-delay-42")).getByText("42+")).toBeTruthy();
    expect(screen.getByTestId("admin-loop-delay").textContent).toContain("2 with no recorded anchor");
  });

  it("counts every window that came due, answered or not, with the skip reasons", () => {
    const funnel = {
      ...loopFixture,
      learning_gain: gainOf(learningGain.windows, {
        funnel: [
          funnelRow(7, { due: 10, opened: 6, answered: 5, unassisted: 4, expired: 1, skipped: 2,
            skip_reasons: { no_items: 1, exhausted: 1, reported: 0 }, not_opened: 2, still_open: 3 }),
          funnelRow(28),
        ],
      }),
    };
    render(<LearningLoopPanelBody d={funnel} />);
    const week = screen.getByTestId("admin-loop-funnel-7");
    expect(within(week).getByText("10")).toBeTruthy();
    expect(within(week).getByText("5 (4)")).toBeTruthy();
    expect(screen.getByTestId("admin-loop-funnel-7-skipped").textContent).toBe("2no items: 1, all seen: 1");
  });

  it("shows answers to retired questions as left out of the funnel, never as answered (spec §13 A123)", () => {
    const funnel = (extra: Record<string, number>) => ({
      ...loopFixture,
      learning_gain: gainOf(learningGain.windows, {
        funnel: [funnelRow(7, { due: 3, opened: 3, answered: 1, unassisted: 1, ...extra }), funnelRow(28)],
      }),
    });
    const { rerender } = render(<LearningLoopPanelBody d={funnel({ excluded_retired: 0 })} />);
    expect(screen.queryByTestId("admin-loop-funnel-7-retired")).toBeNull();
    rerender(<LearningLoopPanelBody d={funnel({ excluded_retired: 2 })} />);
    expect(within(screen.getByTestId("admin-loop-funnel-7")).getByText("1 (1)")).toBeTruthy();
    expect(screen.getByTestId("admin-loop-funnel-7-retired").textContent).toBe(
      "+2 on retired questions, left out",
    );
  });

  it("shows the funnel even with no outcome at all — the missing data is the finding", () => {
    const missing = {
      ...loopFixture,
      learning_gain: gainOf([emptyWindow(7), emptyWindow(28)], {
        funnel: [funnelRow(7, { due: 4, not_opened: 4 }), funnelRow(28)],
      }),
    };
    render(<LearningLoopPanelBody d={missing} />);
    expect(screen.getByTestId("admin-loop-gain").textContent).toContain("No unaided post-test outcomes in this range.");
    expect(within(screen.getByTestId("admin-loop-funnel-7")).getAllByText("4").length).toBe(2);
  });

  it("says the funnel is unknown when the backend could not read it", () => {
    render(<LearningLoopPanelBody d={{ ...loopFixture, learning_gain: gainOf(learningGain.windows, { funnel: null }) }} />);
    expect(screen.getByTestId("admin-loop-funnel").textContent).toContain("the funnel is unknown");
  });
});

describe("Learning loop panel — model slot warnings (spec §13 A128)", () => {
  it("lists every active evidence-slot warning, unevaluated and not independent", () => {
    render(
      <LearningLoopPanelBody
        d={{
          ...loopFixture,
          slot_warnings: [
            { kind: "unevaluated", slot: "grader", model: "claude-haiku-5-5", reason: "pending_claude_eval" },
            { kind: "not_independent", slot: "grader_second", model: "gemini-2.5-flash-lite", independent_of: "grader", rule: "A22" },
          ],
        }}
      />,
    );
    const box = screen.getByTestId("admin-loop-slot-warnings");
    const grader = within(box).getByTestId("admin-loop-slot-warning-grader");
    expect(grader.textContent).toContain("claude-haiku-5-5");
    expect(grader.textContent).toContain("its Claude eval has not passed yet");
    const second = within(box).getByTestId("admin-loop-slot-warning-grader_second");
    expect(second.textContent).toContain("the same model as grader");
    expect(second.textContent).toContain("(A22)");
  });

  it("renders nothing when there is no warning, or the backend predates A128", () => {
    render(<LearningLoopPanelBody d={{ ...loopFixture, slot_warnings: [] }} />);
    expect(screen.queryByTestId("admin-loop-slot-warnings")).toBeNull();
    cleanup();
    render(<LearningLoopPanelBody d={{ ...loopFixture, slot_warnings: undefined }} />);
    expect(screen.queryByTestId("admin-loop-slot-warnings")).toBeNull();
  });
});

describe("Learning loop panel — cost per learning gain (spec §13 A137)", () => {
  it("shows the cost section under the gain, unavailable when unread, absent for an older backend", () => {
    render(<LearningLoopPanelBody d={{ ...loopFixture, cost_per_gain: null }} />);
    expect(screen.getByText("What did it cost?")).toBeTruthy();
    expect(screen.getByTestId("admin-loop-cost-unavailable")).toBeTruthy();
    cleanup();
    render(<LearningLoopPanelBody d={{ ...loopFixture, cost_per_gain: undefined }} />);
    expect(screen.queryByText("What did it cost?")).toBeNull();
    expect(screen.queryByTestId("admin-loop-cost")).toBeNull();
  });
});

describe("Learning loop panel — self-explanation prompts (spec §13 A139)", () => {
  it("shows the section, unavailable when unread, and nothing for an older backend", () => {
    render(<LearningLoopPanelBody d={{ ...loopFixture, self_explanation: null }} />);
    expect(screen.getByText("Do students explain their steps?")).toBeTruthy();
    expect(screen.getByTestId("admin-loop-self-explain-unavailable")).toBeTruthy();
    cleanup();
    render(<LearningLoopPanelBody d={{ ...loopFixture, self_explanation: undefined }} />);
    expect(screen.queryByTestId("admin-loop-self-explain")).toBeNull();
  });
});
