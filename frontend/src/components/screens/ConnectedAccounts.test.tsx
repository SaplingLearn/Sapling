// @vitest-environment jsdom
/** #770: the Gradescope card reports the connection STATE, not row existence. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const toast = vi.hoisted(() => ({
  show: vi.fn(), dismiss: vi.fn(), success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn(),
}));
vi.mock("@/components/ToastProvider", () => ({ useToast: () => toast }));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/lib/api", () => ({ getCourses: vi.fn(), listGradescopeCourses: vi.fn(), getGradescopeStatus: vi.fn(), deleteGradescopeCredentials: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/TopBar", () => ({ TopBar: () => null }));
vi.mock("@/components/Gradebook/GradescopeSyncModal", () => ({ GradescopeSyncModal: () => null }));
vi.mock("@/lib/gradescopeMatching", () => ({ syncMatchingGradescopeCourses: vi.fn() }));

import { ConnectedAccounts } from "./ConnectedAccounts";
import { getCourses, getGradescopeStatus, listGradescopeCourses } from "@/lib/api";
import { syncMatchingGradescopeCourses } from "@/lib/gradescopeMatching";

beforeEach(() => { vi.mocked(getCourses).mockResolvedValue({ courses: [] }); });

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("ConnectedAccounts Gradescope card", () => {
  it("syncs matching courses without a manual course picker", async () => {
    vi.mocked(getGradescopeStatus).mockResolvedValue({ has_credentials: true, auth_mode: "cookies", last_synced_at: null });
    vi.mocked(listGradescopeCourses).mockResolvedValue({ courses: [] });
    vi.mocked(syncMatchingGradescopeCourses).mockResolvedValue({ synced: 1, failed: 0, unmatched: 1 });
    render(<ConnectedAccounts />);
    fireEvent.click(await screen.findByRole("button", { name: "Sync now" }));
    expect(await screen.findByRole("status")).toHaveTextContent("1 course synced.");
    expect(syncMatchingGradescopeCourses).toHaveBeenCalledWith("u1", [], []);
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("shows rejected credentials as needing a reconnect, not as connected", async () => {
    vi.mocked(getGradescopeStatus).mockResolvedValue({
      has_credentials: true, auth_mode: "cookies", last_synced_at: null,
      state: "needs_reauth", needs_reauth: true, connected: false, last_sync_error: "auth_failed",
    });
    render(<ConnectedAccounts />);
    expect(await screen.findByText("Sign-in expired · reconnect needed")).toBeInTheDocument();
    expect(screen.queryByText(/Credentials saved/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reconnect" })).toBeInTheDocument();
  });

  it("asks a password user to enter the password again: Sapling never kept it", async () => {
    vi.mocked(getGradescopeStatus).mockResolvedValue({
      has_credentials: true, auth_mode: "cookies", connected_via: "password", last_synced_at: null,
      state: "needs_reauth", needs_reauth: true, connected: false, last_sync_error: "auth_failed",
    });
    render(<ConnectedAccounts />);
    expect(await screen.findByText("Session expired · enter your password again")).toBeInTheDocument();
  });

  it("labels a session from a password sign-in by how it was made, not as saved credentials", async () => {
    vi.mocked(getGradescopeStatus).mockResolvedValue({
      has_credentials: true, auth_mode: "cookies", connected_via: "password", last_synced_at: null,
      state: "connected", needs_reauth: false, connected: true,
    });
    render(<ConnectedAccounts />);
    expect(await screen.findByText("Session saved · password")).toBeInTheDocument();
    expect(screen.queryByText(/Credentials saved/)).not.toBeInTheDocument();
  });

  it("reports a disconnected account (links may survive) as not connected", async () => {
    vi.mocked(getGradescopeStatus).mockResolvedValue({
      has_credentials: false, auth_mode: null, last_synced_at: null, state: "disconnected",
    });
    render(<ConnectedAccounts />);
    expect(await screen.findByText("Not connected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect" })).toBeInTheDocument();
  });

  it("surfaces the last failed sync attempt on a working connection", async () => {
    vi.mocked(getGradescopeStatus).mockResolvedValue({
      has_credentials: true, auth_mode: "password", last_synced_at: null,
      state: "connected", last_sync_error: "fetch_failed", last_attempt_at: null,
    });
    render(<ConnectedAccounts />);
    expect(await screen.findByText(/Gradescope was unavailable/)).toBeInTheDocument();
  });

  it("does not claim 'not connected' when the status read itself failed", async () => {
    vi.mocked(getGradescopeStatus).mockRejectedValue(new Error("network"));
    render(<ConnectedAccounts />);
    expect(await screen.findByText("Couldn't check status")).toBeInTheDocument();
    expect(screen.queryByText("Not connected")).not.toBeInTheDocument();
  });
});

describe("ConnectedAccounts sits inside Settings", () => {
  it("draws the Settings section list, with Connected accounts as the current one", async () => {
    vi.mocked(getGradescopeStatus).mockResolvedValue({
      has_credentials: false, auth_mode: null, last_synced_at: null,
      state: "disconnected", needs_reauth: false, connected: false, last_sync_error: null,
    });
    render(<ConnectedAccounts />);
    const nav = screen.getByRole("navigation", { name: "Settings" });
    expect(nav).toHaveTextContent("Profile");
    expect(nav).toHaveTextContent("Connected accounts");
    expect(screen.getByRole("heading", { name: "Connected accounts" })).toBeInTheDocument();
    expect(await screen.findByText("Not connected")).toBeInTheDocument();
  });
});
