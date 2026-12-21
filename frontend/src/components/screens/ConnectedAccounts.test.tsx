// @vitest-environment jsdom
/** #770: the Gradescope card reports the connection STATE, not row existence. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const toast = vi.hoisted(() => ({
  show: vi.fn(), dismiss: vi.fn(), success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn(),
}));
vi.mock("@/components/ToastProvider", () => ({ useToast: () => toast }));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/lib/api", () => ({
  getCourses: vi.fn(), listGradescopeCourses: vi.fn(), getGradescopeStatus: vi.fn(), deleteGradescopeCredentials: vi.fn(),
  listGradescopeLinks: vi.fn(), getCalendarStatus: vi.fn(), calendarAuthUrl: vi.fn(() => "/api/calendar/auth-url?user_id=u1"),
}));
vi.mock("next/link", () => ({
  default: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/TopBar", () => ({ TopBar: () => null }));
vi.mock("@/components/Gradebook/GradescopeSyncModal", () => ({ GradescopeSyncModal: () => null }));
vi.mock("@/lib/gradescopeMatching", () => ({ syncMatchingGradescopeCourses: vi.fn() }));

import { ConnectedAccounts } from "./ConnectedAccounts";
import { getCalendarStatus, getCourses, getGradescopeStatus, listGradescopeCourses, listGradescopeLinks } from "@/lib/api";
import { syncMatchingGradescopeCourses } from "@/lib/gradescopeMatching";

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(getCourses).mockResolvedValue({ courses: [] });
  vi.mocked(listGradescopeLinks).mockResolvedValue({ links: [] });
  vi.mocked(getCalendarStatus).mockResolvedValue({ connected: false });
});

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
    expect(screen.getByTestId("gradescope-status")).toHaveTextContent("Sign in again");
    expect(screen.getByTestId("gradescope-status")).toHaveAttribute("data-tone", "attention");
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
    await waitFor(() => expect(screen.getByTestId("gradescope-status")).toHaveTextContent("Not connected"));
    expect(screen.getByRole("button", { name: "Connect" })).toBeInTheDocument();
  });

  it("surfaces the last failed sync attempt on a working connection", async () => {
    vi.mocked(getGradescopeStatus).mockResolvedValue({
      has_credentials: true, auth_mode: "password", last_synced_at: null,
      state: "connected", last_sync_error: "fetch_failed", last_attempt_at: null,
    });
    render(<ConnectedAccounts />);
    expect(await screen.findByText(/Gradescope was unavailable/)).toBeInTheDocument();
    expect(screen.getByTestId("gradescope-status")).toHaveTextContent("Sync failed");
  });

  it("does not claim 'not connected' when the status read itself failed", async () => {
    vi.mocked(getGradescopeStatus).mockRejectedValue(new Error("network"));
    render(<ConnectedAccounts />);
    expect(await screen.findByText("Couldn't check status")).toBeInTheDocument();
    expect(screen.getByTestId("gradescope-status")).not.toHaveTextContent("Not connected");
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
    await waitFor(() => expect(screen.getByTestId("gradescope-status")).toHaveTextContent("Not connected"));
  });
});

describe("Connected accounts in the shared card (Course tools)", () => {
  const CONNECTED = {
    has_credentials: true, auth_mode: "cookies" as const, last_synced_at: null,
    state: "connected" as const, needs_reauth: false, connected: true, last_sync_error: null,
  };

  it("puts Gradescope and Google Calendar under Course tools, each with the shared header", async () => {
    vi.mocked(getGradescopeStatus).mockResolvedValue(CONNECTED);
    render(<ConnectedAccounts />);
    const tools = screen.getByRole("region", { name: "Course tools" });
    expect(within(tools).getByRole("heading", { name: "Gradescope" })).toBeInTheDocument();
    expect(within(tools).getByRole("heading", { name: "Google Calendar" })).toBeInTheDocument();
    expect(await screen.findByTestId("gradescope-status")).toHaveTextContent("Connected");
    expect(await screen.findByTestId("gcal-status")).toHaveTextContent("Not connected");
    expect(screen.getByTestId("gradescope-card")).toHaveTextContent("Signed in with your BU account. Your BU password is never saved.");
    expect(screen.getByTestId("gcal-card")).toHaveTextContent("You pick which calendar Sapling writes to.");
  });

  it("lists the linked courses from the Gradescope links", async () => {
    vi.mocked(getGradescopeStatus).mockResolvedValue(CONNECTED);
    vi.mocked(getCourses).mockResolvedValue({ courses: [
      { course_id: "c1", course_code: "CS 330", course_name: "Algorithms", nickname: null, color: "#2868b0" },
      { course_id: "c2", course_code: "EC 101", course_name: "Microeconomics", nickname: null, color: null },
    ] } as never);
    vi.mocked(listGradescopeLinks).mockResolvedValue({ links: [{ id: "l1", sapling_course_id: "c1", gradescope_course_id: "g1", last_synced_at: null }] });
    render(<ConnectedAccounts />);
    const list = await screen.findByTestId("gradescope-linked-courses");
    expect(list).toHaveTextContent("CS 330 · AlgorithmsLinked");
    expect(list).toHaveTextContent("EC 101 · MicroeconomicsNot linked");
  });

  it("collapses a card to its header and remembers it; collapsed, the quick action shows", async () => {
    vi.mocked(getGradescopeStatus).mockResolvedValue(CONNECTED);
    const first = render(<ConnectedAccounts />);
    await screen.findByTestId("gradescope-sync");
    fireEvent.click(screen.getByTestId("gradescope-collapse"));
    expect(screen.getByTestId("gradescope-card-body")).not.toBeVisible();
    expect(screen.getByTestId("gradescope-collapse")).toHaveAttribute("aria-expanded", "false");
    expect(screen.getAllByRole("button", { name: "Sync now" }).filter((b) => b.checkVisibility?.() ?? true)).toHaveLength(1);
    first.unmount();
    render(<ConnectedAccounts />);
    await screen.findByTestId("gradescope-status");
    expect(screen.getByTestId("gradescope-card-body")).not.toBeVisible();
  });

  it("Google Calendar connects through the same consent flow as the Calendar page", async () => {
    vi.mocked(getGradescopeStatus).mockResolvedValue(CONNECTED);
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    render(<ConnectedAccounts />);
    fireEvent.click(await screen.findByTestId("gcal-connect"));
    expect(assign).toHaveBeenCalledWith("/api/calendar/auth-url?user_id=u1");
    vi.unstubAllGlobals();
  });

  it("a connected Google Calendar offers the Calendar page instead", async () => {
    vi.mocked(getGradescopeStatus).mockResolvedValue(CONNECTED);
    vi.mocked(getCalendarStatus).mockResolvedValue({ connected: true });
    render(<ConnectedAccounts />);
    expect(await screen.findByText("Open Calendar")).toBeInTheDocument();
    expect(screen.getByTestId("gcal-status")).toHaveTextContent("Connected");
  });
});
