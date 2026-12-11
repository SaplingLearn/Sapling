// @vitest-environment jsdom
/**
 * Preferences' "Getting started" row (flag `guided_onboarding`): it brings
 * the dashboard's checklist and its tours back for this student on this
 * device, and takes them to the dashboard.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { UserProfile, UserSettings } from "@/lib/types";
import { __resetAnalyticsForTests } from "@/lib/analytics";
import { __resetAccountSettingsForTests } from "@/lib/accountSettings";

vi.mock("@/context/UserContext", () => ({
  useUser: () => ({
    userId: "u1", userName: "Rich Active", avatarUrl: null, userReady: true,
    signOut: vi.fn(), refreshProfile: vi.fn(), setAvatarUrl: vi.fn(),
  }),
}));
let flags: Record<string, string> = {};
vi.mock("@/context/FlagsContext", () => ({
  useFlag: (key: string) => flags[key] ?? "off",
  useFlagMap: () => ({ flags, ready: true }),
}));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

vi.mock("@/lib/useLayoutPref", () => ({ useLayoutPref: () => ["sidebar", vi.fn()] }));
vi.mock("@/lib/useScrollLock", () => ({ useScrollLock: () => {} }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn(), warn: vi.fn(), show: vi.fn(), dismiss: vi.fn() }));
vi.mock("../ToastProvider", () => ({ useToast: () => toast }));
vi.mock("@/components/ToastProvider", () => ({ useToast: () => toast }));
vi.mock("../TopBar", () => ({ TopBar: () => null }));
vi.mock("../FullHeightScreen", () => ({ FullHeightScreen: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("../Icon", () => ({ Icon: () => null }));
vi.mock("@/components/Icon", () => ({ Icon: () => null }));
vi.mock("../Avatar", () => ({ Avatar: () => null }));
vi.mock("../ProfileView", () => ({ ProfileView: () => null }));
vi.mock("./SettingsSkeleton", () => ({ SettingsSkeleton: () => null }));
// The Quiz block has its own test (QuizV2PrefsSection.test.tsx); here it only has to be on Preferences.
vi.mock("./QuizV2PrefsSection", () => ({ QuizV2PrefsSection: () => <div data-testid="settings-quiz-prefs" /> }));
vi.mock("@/lib/api", () => ({
  fetchSettings: vi.fn(),
  fetchPublicProfile: vi.fn(),
  updateSettings: vi.fn(),
  deleteAccount: vi.fn(),
  updateProfile: vi.fn(),
  checkUsername: vi.fn(),
  uploadAvatar: vi.fn(),
  exportData: vi.fn(),
}));

import { Settings } from "./Settings";
import { fetchSettings, fetchPublicProfile, updateSettings } from "@/lib/api";
import { memoryKey, parseMemory } from "../dashboard/gettingStartedSteps";
import { parseTourMemory, tourKey } from "../tour/tourStore";

const SETTINGS = {
  display_name: "Rich Active", username: "rich", bio: null, location: null, website: null,
  notification_email: true, notification_push: false, notification_in_app: true,
  theme: "light", font_size: "medium", accent_color: "#2b5221", profile_visibility: "public",
  activity_status_visible: true,
} as UserSettings;

async function openPreferences() {
  render(<Settings />);
  await waitFor(() => expect(fetchSettings).toHaveBeenCalled());
  fireEvent.click(screen.getByTestId("settings-tab-preferences"));
  // The tab's rows are in once the settings are.
  await screen.findByTestId("settings-visibility");
}

const card = (userId = "u1") => parseMemory(window.localStorage.getItem(memoryKey(userId)));
const tours = (userId = "u1") => parseTourMemory(window.localStorage.getItem(tourKey(userId)));

beforeEach(() => {
  flags = { guided_onboarding: "on" };
  window.localStorage.clear();
  window.history.replaceState(null, "", "/settings");
  __resetAnalyticsForTests();
  __resetAccountSettingsForTests();
  vi.mocked(fetchSettings).mockResolvedValue(SETTINGS);
  vi.mocked(fetchPublicProfile).mockResolvedValue({ id: "u1", name: "Rich Active" } as UserProfile);
  vi.mocked(updateSettings).mockResolvedValue(SETTINGS);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Settings: Getting started (flag guided_onboarding)", () => {
  it("is the last of the Preferences rows: its name, what it does, and one secondary button", async () => {
    await openPreferences();
    const label = document.getElementById("settings-getting-started-label")!;
    expect(label.textContent).toBe("Getting started");
    const row = label.parentElement!.parentElement!;
    expect(row.textContent).toContain("Bring back the checklist and the page tours.");
    const button = screen.getByTestId("settings-getting-started-show");
    expect(row.contains(button)).toBe(true);
    expect(button.textContent).toBe("Show again");
    // The app's secondary small button, as the Data tab's Export.
    expect(button.className).toBe("btn btn--sm");
    expect(button.getAttribute("type")).toBe("button");
    // Built like its siblings: the same row, right after the last of them and above the Quiz block.
    const visibility = document.getElementById("settings-visibility-label")!.parentElement!.parentElement!;
    expect(row.className).toBe(visibility.className);
    expect(visibility.nextElementSibling).toBe(row);
    expect(row.nextElementSibling).toBe(screen.getByTestId("settings-quiz-prefs"));
    // Nothing is changed by looking at it.
    expect(push).not.toHaveBeenCalled();
  });

  it("clears what this device remembers about the card and the tours, then opens the dashboard", async () => {
    window.localStorage.setItem(memoryKey("u1"), JSON.stringify({
      started: true, closed: true, celebrated: ["file", "tutor", "study", "deadlines"], calendarSeen: true,
    }));
    window.localStorage.setItem(tourKey("u1"), JSON.stringify({ welcomeSeen: true, pending: { id: "file", at: Date.now() } }));
    // Another student on this device is left alone.
    window.localStorage.setItem(memoryKey("u2"), JSON.stringify({ started: true, closed: true, celebrated: ["file"], calendarSeen: true }));
    window.localStorage.setItem(tourKey("u2"), JSON.stringify({ welcomeSeen: true, pending: null }));
    await openPreferences();

    fireEvent.click(screen.getByTestId("settings-getting-started-show"));
    // Open again, nothing celebrated, the Calendar not yet seen; started, so it shows for a student who is no longer new.
    expect(card()).toEqual({ started: true, closed: false, celebrated: [], calendarSeen: false });
    expect(tours()).toEqual({ welcomeSeen: false, pending: null });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/dashboard");
    expect(card("u2")).toMatchObject({ closed: true, celebrated: ["file"], calendarSeen: true });
    expect(tours("u2").welcomeSeen).toBe(true);
    // A device setting, not an account one.
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it("works for a student this device remembers nothing about", async () => {
    await openPreferences();
    fireEvent.click(screen.getByTestId("settings-getting-started-show"));
    expect(card()).toEqual({ started: true, closed: false, celebrated: [], calendarSeen: false });
    expect(push).toHaveBeenCalledWith("/dashboard");
  });

  it("is not there with the flag off", async () => {
    flags = {};
    await openPreferences();
    expect(screen.queryByTestId("settings-getting-started-show")).toBeNull();
    expect(document.getElementById("settings-getting-started-label")).toBeNull();
    expect(screen.queryByText("Getting started")).toBeNull();
    // The rows around it are as they were.
    const visibility = document.getElementById("settings-visibility-label")!.parentElement!.parentElement!;
    expect(visibility.nextElementSibling).toBe(screen.getByTestId("settings-quiz-prefs"));
  });
});
