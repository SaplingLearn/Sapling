// @vitest-environment jsdom
/**
 * Admin → Users lists the people who have access, and nothing else: unapproved
 * sign-ins no longer create accounts, so there is no "pending" user to show or
 * approve here (that queue is Admin → Allowlist).
 *
 * What these pin:
 *   - no Approve button and no Status column; the summary is a plain count;
 *   - "Remove access" confirms in-page first: Cancel calls nothing, confirm
 *     calls `adminRemoveUserAccess`, toasts, and reloads the list;
 *   - the backend's 409 on your own account surfaces its own sentence;
 *   - the search field stays mounted when a query finds no one (it shows an
 *     empty-results row instead), including while the next query loads;
 *   - Analytics labels `totals.pending` as "Awaiting approval" (waitlist
 *     signups not yet approved).
 */

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const userState = vi.hoisted(() => ({ isAdmin: true, userReady: true, userId: "admin-1", profileReady: true }));
vi.mock("@/context/UserContext", () => ({
  useUser: () => userState,
}));

vi.mock("../TopBar", () => ({
  TopBar: ({ title, breadcrumb }: { title: string; breadcrumb?: React.ReactNode }) => <div>{breadcrumb}<h1>{title}</h1></div>,
}));

// The console's section is the URL's `?section=`.
vi.mock("next/navigation", async () => (await import("@/test-utils/mockNavigation")).navigation);
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: React.ComponentPropsWithoutRef<"a">) => <a href={href} {...rest}>{children}</a>,
}));

const toastSpies = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
}));
vi.mock("../ToastProvider", () => ({
  useToast: () => toastSpies,
}));

vi.mock("./admin/AchievementWiki", () => ({ AchievementWiki: () => null }));
vi.mock("./admin/FeatureFlags", () => ({ FeatureFlagsTab: () => null }));

const api = vi.hoisted(() => ({
  adminFetchUsers: vi.fn(),
  adminRemoveUserAccess: vi.fn(),
  adminListRoles: vi.fn(),
  adminAnalyticsOverview: vi.fn(),
  adminAiUser: vi.fn(),
  adminSetAiPlan: vi.fn(),
}));
vi.mock("@/lib/api", () => api);

import { Admin } from "./Admin";

const at = (url: string) => window.history.replaceState(null, "", url);

const ADA = {
  id: "u-ada", name: "Ada Lovelace", email: "ada@bu.edu", is_approved: true,
  last_sign_in_at: null, created_at: "2026-10-01T00:00:00Z", roles: [],
};
const GRACE = {
  id: "u-grace", name: "Grace Hopper", email: "grace@bu.edu", is_approved: true,
  last_sign_in_at: null, created_at: "2026-10-02T00:00:00Z", roles: [],
};

beforeEach(() => {
  at("/admin?section=users");
  api.adminFetchUsers.mockResolvedValue({ users: [ADA, GRACE], total: 2, page: 1, page_size: 50 });
  api.adminListRoles.mockResolvedValue({ roles: [] });
  api.adminRemoveUserAccess.mockResolvedValue({ unapproved: true });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  userState.isAdmin = true;
});

const openRemove = async (id: string) => {
  fireEvent.click(await screen.findByTestId(`admin-user-remove-access-${id}`));
  return screen.findByTestId("admin-user-remove-confirm");
};

describe("Admin → Users", () => {
  it("lists users with access: no Approve button, no Status column, a plain count", async () => {
    render(<Admin />);
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    expect(screen.getByText("Grace Hopper")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByText("Status")).toBeNull();
    expect(screen.queryByText(/approved on this page/)).toBeNull();
    expect(screen.getByTestId("admin-users-summary").textContent).toBe("2 users");
    expect(screen.getAllByRole("button", { name: "Remove access" })).toHaveLength(2);
  });

  it("shows each user's AI plan tier and opens their AI usage", async () => {
    const LIN = { ...GRACE, id: "u-lin", name: "Lin Ada", email: "lin@bu.edu", ai_tier: "plus" };
    api.adminFetchUsers.mockResolvedValue({
      users: [{ ...ADA, ai_tier: "pro", ai_tier_name: "Pro Max", ai_limit_mode: "tier" }, GRACE, LIN],
      total: 3, page: 1, page_size: 50,
    });
    api.adminAiUser.mockRejectedValue(new Error("503"));
    render(<Admin />);
    // The tier's name as the admins renamed it; the built-in name when the row carries none.
    expect(await screen.findByTestId("admin-user-ai-tier-u-ada")).toHaveTextContent(/^Pro Max$/);
    expect(screen.getByTestId("admin-user-ai-tier-u-lin")).toHaveTextContent(/^Plus$/);
    // No tier in the row (the tier read failed): a dash, never a guessed "Free".
    expect(screen.getByTestId("admin-user-ai-tier-u-grace")).toHaveTextContent("—");
    fireEvent.click(screen.getByTestId("admin-user-ai-usage-u-ada"));
    expect(await screen.findByText("AI usage: Ada Lovelace")).toBeTruthy();
    await waitFor(() => expect(api.adminAiUser).toHaveBeenCalledWith("u-ada", 30));
    expect(await screen.findByText(/Couldn.t load this student.s AI usage/)).toBeTruthy();
  });

  it("marks accounts that are in through open access, not approved", async () => {
    const GUS = {
      id: "u-gus", name: "Gus Open", email: "gus@gmail.com", is_approved: false,
      open_access_at: "2026-11-16T12:00:00Z",
      last_sign_in_at: null, created_at: "2026-11-16T12:00:00Z", roles: [],
    };
    api.adminFetchUsers.mockResolvedValue({ users: [ADA, GUS], total: 2, page: 1, page_size: 50 });
    render(<Admin />);
    expect(await screen.findByText("Gus Open")).toBeTruthy();
    // Exactly one chip: Gus's. Ada is approved.
    expect(screen.getAllByTestId("admin-user-open-access")).toHaveLength(1);
  });

  it("asks before removing access, and Cancel does nothing", async () => {
    render(<Admin />);
    await openRemove("u-ada");
    expect(screen.getByText("Remove Ada Lovelace's access?")).toBeTruthy();
    expect(screen.getByTestId("admin-user-remove-body").textContent).toMatch(/move to the Allowlist as a\s+signup/);

    fireEvent.click(screen.getByTestId("admin-user-remove-cancel"));
    await waitFor(() => expect(screen.queryByTestId("admin-user-remove-confirm")).toBeNull());
    expect(api.adminRemoveUserAccess).not.toHaveBeenCalled();
    expect(api.adminFetchUsers).toHaveBeenCalledTimes(1);
  });

  it("confirming removes access, toasts, and reloads the list", async () => {
    render(<Admin />);
    fireEvent.click(await openRemove("u-grace"));

    await waitFor(() => expect(api.adminRemoveUserAccess).toHaveBeenCalledWith("u-grace"));
    await waitFor(() => expect(api.adminFetchUsers).toHaveBeenCalledTimes(2));
    expect(toastSpies.success).toHaveBeenCalledWith("Access removed. grace@bu.edu is back on the Allowlist.");
    expect(screen.queryByTestId("admin-user-remove-confirm")).toBeNull();
  });

  it("surfaces the backend's own sentence when you try to remove yourself", async () => {
    api.adminRemoveUserAccess.mockRejectedValue(
      Object.assign(new Error('{"detail":"You cannot remove your own access."}'), {
        status: 409,
        body: { detail: "You cannot remove your own access." },
      }),
    );
    render(<Admin />);
    fireEvent.click(await openRemove("u-ada"));

    await waitFor(() => expect(toastSpies.error).toHaveBeenCalledWith("You cannot remove your own access."));
    expect(toastSpies.success).not.toHaveBeenCalled();
    expect(api.adminFetchUsers).toHaveBeenCalledTimes(1);
  });
});

describe("Admin → Users search", () => {
  it("keeps the field mounted with an empty-results message when nothing matches", async () => {
    render(<Admin />);
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    const field = screen.getByRole("searchbox", { name: "Search users by name or email" });
    expect(field.getAttribute("placeholder")).toBe("Search users…");

    api.adminFetchUsers.mockResolvedValue({ users: [], total: 0, page: 1, page_size: 50 });
    fireEvent.change(field, { target: { value: "zzz" } });
    expect(
      await screen.findByText('No users match "zzz".', undefined, { timeout: 2000 }),
    ).toBeTruthy();
    expect(api.adminFetchUsers).toHaveBeenLastCalledWith({ q: "zzz", page: 1, page_size: 50 });
    expect(screen.getByTestId("admin-users-search")).toBe(field);

    // The next query's load must not swap the field for the skeleton.
    let release: (v: unknown) => void = () => {};
    api.adminFetchUsers.mockReturnValue(new Promise((r) => { release = r; }));
    fireEvent.change(field, { target: { value: "zzzq" } });
    await waitFor(
      () => expect(api.adminFetchUsers).toHaveBeenLastCalledWith({ q: "zzzq", page: 1, page_size: 50 }),
      { timeout: 2000 },
    );
    expect(screen.getByTestId("admin-users-search")).toBe(field);
    expect((field as HTMLInputElement).value).toBe("zzzq");
    release({ users: [ADA], total: 1, page: 1, page_size: 50 });
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    expect(screen.queryByTestId("admin-users-empty")).toBeNull();
  });

  it("says a failed load failed, not that there are no users, and can retry", async () => {
    api.adminFetchUsers.mockRejectedValueOnce(new Error("500"));
    render(<Admin />);
    const empty = await screen.findByTestId("admin-users-empty");
    expect(empty).toHaveTextContent("Couldn't load users.");
    expect(empty).not.toHaveTextContent("No users");

    api.adminFetchUsers.mockResolvedValue({ users: [ADA], total: 1, page: 1, page_size: 50 });
    fireEvent.click(screen.getByTestId("admin-users-retry"));
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    expect(screen.queryByTestId("admin-users-empty")).toBeNull();
  });
});

describe("Admin → Analytics", () => {
  it("labels waitlist signups as Awaiting approval", async () => {
    api.adminAnalyticsOverview.mockResolvedValue({
      totals: { users: 5, approved: 5, pending: 3, admins: 1 },
      signups_by_day: [], approvals_by_day: [], role_counts: [],
    });
    at("/admin?section=analytics");
    render(<Admin />);
    expect(await screen.findByText("Awaiting approval")).toBeTruthy();
    expect(screen.queryByText("Pending")).toBeNull();
  });
});

describe("Admin console home", () => {
  it("is a card for every admin surface, and makes no admin call", () => {
    at("/admin");
    render(<Admin />);
    expect(screen.getByRole("heading", { name: "Admin Console" })).toBeTruthy();
    const hrefs = Object.fromEntries(
      Array.from(screen.getByTestId("admin-home").querySelectorAll("a")).map((a) => [a.dataset.testid, a.getAttribute("href")]),
    );
    expect(hrefs).toEqual({
      "admin-card-users": "/admin?section=users",
      "admin-card-allowlist": "/admin?section=allowlist",
      "admin-card-roles": "/admin?section=roles",
      "admin-card-passkeys": "/admin?section=passkeys",
      "admin-card-plans": "/admin?section=plans",
      "admin-card-promos": "/admin?section=promos",
      "admin-card-flags": "/admin?section=flags",
      "admin-card-achievements": "/admin?section=achievements",
      "admin-card-cosmetics": "/admin?section=cosmetics",
      "admin-card-journal": "/admin?section=journal",
      "admin-card-email": "/admin?section=email",
      "admin-card-analytics": "/admin?section=analytics",
      "admin-card-usage": "/admin/analytics",
      "admin-card-check-items": "/admin/check-items",
      "admin-card-audit": "/admin?section=audit",
      "admin-card-feedback": "/admin?section=feedback",
    });
    expect(screen.queryByTestId("admin-back")).toBeNull();
    expect(api.adminFetchUsers).not.toHaveBeenCalled();
  });

  it("a section it does not know is the home", () => {
    at("/admin?section=nope");
    render(<Admin />);
    expect(screen.getByTestId("admin-home")).toBeTruthy();
  });

  it("a section is titled by its name and links back to the cards", async () => {
    render(<Admin />);
    expect(screen.getByRole("heading", { name: "Users" })).toBeTruthy();
    expect(screen.getByTestId("admin-back").getAttribute("href")).toBe("/admin");
    expect(screen.getByTestId("admin-section-users")).toBeTruthy();
    expect(screen.queryByTestId("admin-home")).toBeNull();
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
  });

  it("someone without admin access sees no cards", () => {
    userState.isAdmin = false;
    at("/admin");
    render(<Admin />);
    expect(screen.getByText("You don't have admin access.")).toBeTruthy();
    expect(screen.queryByTestId("admin-home")).toBeNull();
  });
});
