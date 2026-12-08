// @vitest-environment jsdom
/**
 * Settings → AI plan reads its own data (GET /ai-plan), not the settings row:
 * while the settings are still loading, the AI plan tab shows its section,
 * never the page skeleton under it. The Profile tab still waits on the row.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("@/context/UserContext", () => ({
  useUser: () => ({
    userId: "u1", userName: "Rich Active", avatarUrl: null, userReady: true,
    signOut: vi.fn(), refreshProfile: vi.fn(), setAvatarUrl: vi.fn(),
  }),
}));
vi.mock("@/lib/useLayoutPref", () => ({ useLayoutPref: () => ["sidebar", vi.fn()] }));
vi.mock("@/lib/useScrollLock", () => ({ useScrollLock: () => {} }));
const toast = vi.hoisted(() => ({
  error: vi.fn(), success: vi.fn(), info: vi.fn(), warn: vi.fn(), show: vi.fn(), dismiss: vi.fn(),
}));
vi.mock("../ToastProvider", () => ({ useToast: () => toast }));
vi.mock("../TopBar", () => ({ TopBar: () => null }));
vi.mock("../FullHeightScreen", () => ({ FullHeightScreen: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("../Icon", () => ({ Icon: () => null }));
vi.mock("@/components/Icon", () => ({ Icon: () => null }));
vi.mock("../Avatar", () => ({ Avatar: () => null }));
vi.mock("../ProfileView", () => ({ ProfileView: () => null }));
vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("./SettingsSkeleton", () => ({ SettingsSkeleton: () => <div data-testid="settings-skeleton" /> }));
vi.mock("../settings/AiPlanSection", () => ({ AiPlanSection: () => <div data-testid="settings-ai-plan" /> }));

vi.mock("@/lib/api", () => ({
  fetchSettings: vi.fn(),
  fetchPublicProfile: vi.fn(),
  updateSettings: vi.fn(),
  deleteAccount: vi.fn(),
  updateProfile: vi.fn(),
  checkUsername: vi.fn(),
  uploadAvatar: vi.fn(),
  fetchCosmetics: vi.fn(),
  fetchCosmeticsCatalog: vi.fn(),
  equipCosmetic: vi.fn(),
  exportData: vi.fn(),
}));

import { Settings } from "./Settings";
import { fetchPublicProfile, fetchSettings } from "@/lib/api";

beforeEach(() => {
  window.localStorage.clear();
  // The settings row never arrives in these tests.
  vi.mocked(fetchSettings).mockReturnValue(new Promise(() => {}));
  vi.mocked(fetchPublicProfile).mockReturnValue(new Promise(() => {}));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/settings");
});

describe("Settings → AI plan while the settings load", () => {
  it("shows the AI plan section and no page skeleton", () => {
    window.history.replaceState(null, "", "/settings?tab=plan");
    render(<Settings />);
    expect(screen.getByTestId("settings-ai-plan")).toBeInTheDocument();
    expect(screen.queryByTestId("settings-skeleton")).toBeNull();
  });

  it("the Profile tab still waits on the settings row", () => {
    window.history.replaceState(null, "", "/settings?tab=profile");
    render(<Settings />);
    expect(screen.getByTestId("settings-skeleton")).toBeInTheDocument();
  });
});
