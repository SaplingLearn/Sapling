// @vitest-environment jsdom
/**
 * The admin pages' loading skeletons mirror the loaded pages: the users
 * table's six real columns, each page's own frame, and every one of them a
 * busy status region (never an empty page or a bare "Loading…").
 */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";

import {
  AdminConsoleSkeleton, AiPlansTabSkeleton, AiSpendTableSkeleton, AllowlistTabSkeleton, AchievementsTabSkeleton,
  AnalyticsTabSkeleton, AuditTabSkeleton, EmailTabSkeleton, FeedbackTabSkeleton, FlagsTabSkeleton, UsersTabSkeleton, XpRulesSkeleton,
} from "./AdminSkeletons";
import { AnalyticsPageSkeleton, CheckItemsPageSkeleton, PanelBodySkeleton, QueueSkeleton } from "./AdminPageSkeletons";

afterEach(cleanup);

const headCells = (root: HTMLElement) => Array.from(root.querySelectorAll("thead th")).map((th) => th.textContent);

describe("admin skeletons", () => {
  it("the console page keeps its top bar and loads the users table's real columns", () => {
    render(<AdminConsoleSkeleton />);
    expect(screen.getByRole("heading", { name: "Admin Console" })).toBeTruthy();
    const users = screen.getByTestId("admin-users-skeleton");
    expect(headCells(users)).toEqual(["User", "Email", "Roles", "AI plan", "Last seen", "Joined", ""]);
    expect(users.getAttribute("aria-busy")).toBe("true");
  });

  it("each tab's skeleton is a busy status region", () => {
    const tabs: [React.ReactElement, string][] = [
      [<UsersTabSkeleton key="u" />, "admin-users-skeleton"],
      [<AuditTabSkeleton key="a" />, "admin-audit-skeleton"],
      [<AnalyticsTabSkeleton key="n" />, "admin-analytics-tab-skeleton"],
      [<FeedbackTabSkeleton key="f" />, "admin-feedback-skeleton"],
      [<AllowlistTabSkeleton key="l" />, "admin-allowlist-skeleton"],
      [<EmailTabSkeleton key="e" />, "admin-email-skeleton"],
      [<AchievementsTabSkeleton key="w" />, "admin-achievements-skeleton"],
      [<XpRulesSkeleton key="x" />, "admin-xp-rules-skeleton"],
      [<FlagsTabSkeleton key="g" />, "admin-flags-skeleton"],
      [<AiPlansTabSkeleton key="p" />, "admin-ai-plans-skeleton"],
      [<AiSpendTableSkeleton key="s" />, "admin-ai-spend-skeleton"],
    ];
    for (const [el, testid] of tabs) {
      render(el);
      const region = screen.getByTestId(testid);
      expect(region.getAttribute("role")).toBe("status");
      expect(region.querySelectorAll(".skeleton").length).toBeGreaterThan(0);
      cleanup();
    }
  });

  it("the console's tab strip has a label block per tab", () => {
    render(<AdminConsoleSkeleton />);
    // Admin.tsx `tabs`: users … feedback, Plans among them.
    expect(screen.getByTestId("admin-skeleton").querySelectorAll("[aria-hidden] > div").length).toBe(11);
  });

  it("the plans skeleton keeps the spenders table's head row", () => {
    render(<AiPlansTabSkeleton />);
    expect(headCells(screen.getByTestId("admin-ai-plans-skeleton")))
      .toEqual(["Student", "Plan", "Spent today", "Daily limit", "Used", ""]);
  });

  it("the audit and allowlist tables keep their own head rows", () => {
    render(<AuditTabSkeleton />);
    expect(headCells(screen.getByTestId("admin-audit-skeleton"))).toEqual(["When", "Actor", "Action", "Target", "Payload"]);
    cleanup();
    render(<AllowlistTabSkeleton />);
    expect(headCells(screen.getByTestId("admin-allowlist-skeleton")).slice(1))
      .toEqual(["Email", "Status", "Invite", "Submitted", "Approved", "Joined", ""]);
  });

  it("analytics keeps its five panel titles in page order", () => {
    render(<AnalyticsPageSkeleton />);
    const titles = within(screen.getByTestId("admin-analytics-skeleton"))
      .getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(titles).toEqual(["Usage", "Top users", "LLM cost", "Errors", "Learning loop"]);
  });

  it("a panel body and the review queue load as blocks, not text", () => {
    for (const kind of ["chart", "table", "loop"] as const) {
      const { container } = render(<PanelBodySkeleton kind={kind} />);
      expect(container.textContent).toBe("");
      expect(container.querySelectorAll(".skeleton").length).toBeGreaterThan(0);
      cleanup();
    }
    render(<QueueSkeleton />);
    expect(screen.getByTestId("admin-items-skeleton").querySelectorAll("section").length).toBe(3);
    cleanup();
    render(<CheckItemsPageSkeleton />);
    expect(screen.getByRole("heading", { name: "Check-item review" })).toBeTruthy();
  });
});
