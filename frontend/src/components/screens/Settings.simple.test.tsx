// @vitest-environment jsdom
/**
 * The simplified Settings page: one list of sections on the left (Connected
 * accounts and Sign out in it), one column of plain rows, a pick-one pill for
 * each preference, one cosmetics list, and a real dialog for Delete account.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import type { UserProfile, UserSettings } from "@/lib/types";
import { __resetAnalyticsForTests } from "@/lib/analytics";
import { __resetAccountSettingsForTests } from "@/lib/accountSettings";

const user = vi.hoisted(() => ({ signOut: vi.fn(), refreshProfile: vi.fn(), setAvatarUrl: vi.fn() }));
vi.mock("@/context/UserContext", () => ({
  useUser: () => ({ userId: "u1", userName: "Rich Active", avatarUrl: null, userReady: true, ...user }),
}));

vi.mock("@/lib/useLayoutPref", () => ({ useLayoutPref: () => ["sidebar", vi.fn()] }));
vi.mock("@/lib/useScrollLock", () => ({ useScrollLock: () => {} }));

const toast = vi.hoisted(() => ({
  error: vi.fn(), success: vi.fn(), info: vi.fn(), warn: vi.fn(), show: vi.fn(), dismiss: vi.fn(),
}));
vi.mock("../ToastProvider", () => ({ useToast: () => toast }));
vi.mock("@/components/ToastProvider", () => ({ useToast: () => toast }));

vi.mock("../TopBar", () => ({ TopBar: ({ actions }: { actions?: React.ReactNode }) => <div>{actions}</div> }));
vi.mock("../FullHeightScreen", () => ({ FullHeightScreen: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("../Icon", () => ({ Icon: () => null }));
vi.mock("@/components/Icon", () => ({ Icon: () => null }));
vi.mock("../Avatar", () => ({ Avatar: () => null }));
vi.mock("@/components/Avatar", () => ({ Avatar: () => null }));
vi.mock("../ProfileView", () => ({ ProfileView: () => null }));
vi.mock("./SettingsSkeleton", () => ({ SettingsSkeleton: () => null }));
// The Quiz block has its own test (QuizV2PrefsSection.test.tsx); here it only has to be on Preferences.
vi.mock("./QuizV2PrefsSection", () => ({ QuizV2PrefsSection: () => <div data-testid="quiz-v2-prefs" /> }));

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
import { ApiError } from "@/lib/apiError";
import { resetOwnSchoolNameCache } from "@/lib/useOwnSchoolName";
import { fetchSettings, fetchPublicProfile, updateSettings, updateProfile, deleteAccount, fetchCosmetics, fetchCosmeticsCatalog } from "@/lib/api";

const settings = (overrides: Partial<UserSettings> = {}) =>
  ({
    display_name: "Rich Active", username: "rich", bio: "A line", location: null, website: null,
    notification_email: true, notification_push: false, notification_in_app: true,
    theme: "light", font_size: "medium", accent_color: "#2b5221", profile_visibility: "public",
    activity_status_visible: true, ...overrides,
  }) as UserSettings;

const cosmetic = (id: string, name: string) => ({ id, name, type: "avatar_frame", rarity: "common", asset_url: null, css_value: null });

async function open(tab?: string) {
  render(<Settings />);
  await waitFor(() => expect(fetchSettings).toHaveBeenCalled());
  if (tab) fireEvent.click(screen.getByTestId(`settings-tab-${tab}`));
}

beforeEach(() => {
  resetOwnSchoolNameCache();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/settings");
  __resetAnalyticsForTests();
  __resetAccountSettingsForTests();
  vi.mocked(fetchSettings).mockResolvedValue(settings());
  // A catalog (Boston University) student: every visibility choice is on offer.
  vi.mocked(fetchPublicProfile).mockResolvedValue({ id: "u1", name: "Rich Active", school: "school-bu", school_listed: true } as UserProfile);
  vi.mocked(updateSettings).mockResolvedValue(settings());
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Settings: the section list", () => {
  it("lists every section, Connected accounts among them, and Sign out at its foot", async () => {
    await open();
    const nav = screen.getByRole("navigation", { name: "Settings" });
    for (const name of ["Profile", "Cosmetics", "Preferences", "Notifications", "Data"]) {
      expect(within(nav).getByRole("button", { name })).toBeInTheDocument();
    }
    expect(within(nav).getByRole("link", { name: "Connected accounts" })).toHaveAttribute("href", "/settings/connections");
    expect(within(nav).getByTestId("settings-tab-profile")).toHaveAttribute("aria-current", "page");
    fireEvent.click(within(nav).getByTestId("settings-sign-out"));
    await waitFor(() => expect(user.signOut).toHaveBeenCalledTimes(1));
  });

  it("opens on the section named in the address", async () => {
    window.history.replaceState(null, "", "/settings?tab=notifications");
    await open();
    expect(await screen.findByTestId("settings-toggle-notification_push")).toBeInTheDocument();
    expect(screen.getByTestId("settings-tab-notifications")).toHaveAttribute("aria-current", "page");
  });

  it("keeps the open section in the address, so a remount (changing Layout) comes back to it", async () => {
    await open("preferences");
    expect(window.location.search).toBe("?tab=preferences");
    cleanup();
    render(<Settings />);
    expect(await screen.findByTestId("settings-font-size")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("settings-tab-profile"));
    expect(window.location.pathname + window.location.search).toBe("/settings");
  });

  it("says once, at the top, that changes save on their own", async () => {
    await open();
    expect(screen.getByTestId("settings-save-status")).toHaveTextContent("Changes save automatically");
  });
});

describe("Settings: the Profile fields save when you leave them", () => {
  const leave = (label: string, value: string) => {
    const field = screen.getByLabelText(label) as HTMLInputElement;
    fireEvent.change(field, { target: { value } });
    fireEvent.blur(field);
    return field;
  };

  it("saves a new display name and refreshes the name shown around the app", async () => {
    vi.mocked(updateProfile).mockResolvedValue({ updated: true });
    await open();
    await screen.findByLabelText("Display name");
    leave("Display name", "  Ada Byron ");
    expect(updateProfile).toHaveBeenCalledWith("u1", { display_name: "Ada Byron" });
    await waitFor(() => expect(user.refreshProfile).toHaveBeenCalledTimes(1));
  });

  it("puts the saved name back when the field is emptied, and sends nothing", async () => {
    await open();
    await screen.findByLabelText("Display name");
    const field = leave("Display name", "   ");
    expect(field.value).toBe("Rich Active");
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("emptied while a new name is still saving, the field shows that new name", async () => {
    let finish: (v: { updated: boolean }) => void = () => {};
    vi.mocked(updateProfile).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await open();
    await screen.findByLabelText("Display name");
    leave("Display name", "Ada Byron");
    const field = leave("Display name", "");
    expect(field.value).toBe("Ada Byron");
    finish({ updated: true });
    await waitFor(() => expect(user.refreshProfile).toHaveBeenCalled());
    expect(field.value).toBe("Ada Byron");
    expect(updateProfile).toHaveBeenCalledTimes(1);
  });

  it("after a name fails to save, an emptied field goes back to the saved name", async () => {
    vi.mocked(updateProfile).mockRejectedValue(new Error("nope"));
    await open();
    await screen.findByLabelText("Display name");
    leave("Display name", "Ada Byron");
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(leave("Display name", "").value).toBe("Rich Active");
  });

  it("clears a bio by sending it empty", async () => {
    vi.mocked(updateProfile).mockResolvedValue({ updated: true });
    await open();
    await screen.findByLabelText("Bio");
    leave("Bio", "");
    expect(updateProfile).toHaveBeenCalledWith("u1", { bio: "" });
    await waitFor(() => expect(screen.getByTestId("settings-save-status")).toHaveTextContent("Changes save automatically"));
    expect(user.refreshProfile).not.toHaveBeenCalled();
  });
});

describe("Settings: Preferences is one row per choice", () => {
  it("shows every option of a choice and saves the one picked", async () => {
    await open("preferences");
    const size = await screen.findByTestId("settings-font-size");
    expect(within(size).getAllByRole("button").map((b) => b.textContent)).toEqual(["Small", "Medium", "Large"]);
    fireEvent.click(screen.getByTestId("settings-font-size-large"));
    expect(updateSettings).toHaveBeenCalledWith("u1", { font_size: "large" });
  });

  it("says what the picked visibility means, and has no Theme row", async () => {
    await open("preferences");
    expect(await screen.findByText("Anyone on Sapling can find you and open your profile.")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("settings-visibility-private"));
    expect(updateSettings).toHaveBeenCalledWith("u1", { profile_visibility: "private" });
    expect(await screen.findByText("You are left out of the directory and of matching.")).toBeInTheDocument();
    expect(screen.queryByText("Theme")).toBeNull();
  });

  it("ends with the Quiz defaults block", async () => {
    await open("preferences");
    expect(await screen.findByTestId("quiz-v2-prefs")).toBeInTheDocument();
  });
});

describe("Settings: profile visibility without a course from a listed school", () => {
  it("offers no 'School' choice, and says why", async () => {
    vi.mocked(fetchPublicProfile).mockResolvedValue({ id: "u1", name: "Rich Active", school: "Tufts", school_name: "Tufts" } as UserProfile);
    await open("preferences");
    await screen.findByTestId("settings-visibility-private");
    await waitFor(() => expect(screen.queryByTestId("settings-visibility-school")).toBeNull());
    expect(screen.getByText(/none of your courses is from a school Sapling lists yet/)).toBeInTheDocument();
  });

  it("clearing a typed school doesn't bring the choice back without a listed-school course", async () => {
    // No typed school and no catalog course (courses added later): still not offered.
    vi.mocked(fetchPublicProfile).mockResolvedValue(
      { id: "u1", name: "Rich Active", school: null, school_name: null, school_listed: false } as UserProfile,
    );
    await open("preferences");
    await screen.findByTestId("settings-visibility-private");
    await waitFor(() => expect(screen.queryByTestId("settings-visibility-school")).toBeNull());
  });

  it("a listed school keeps it, and a 422 no_listed_school reads as words", async () => {
    vi.mocked(fetchPublicProfile).mockResolvedValue({ id: "u1", name: "Rich Active", school: "school-bu", school_name: null } as UserProfile);
    vi.mocked(updateSettings).mockRejectedValueOnce(new ApiError("nope", 422, { code: "no_listed_school" }));
    await open("preferences");
    fireEvent.click(await screen.findByTestId("settings-visibility-school"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
      "Only people at your school can't be chosen: none of your courses is from a school Sapling lists yet.",
    ));
    expect(screen.queryByText(/Sapling lists yet\./)).toBeNull();
  });
});

describe("Settings: Notifications says what each switch does", () => {
  it("names each switch by its title alone and explains it underneath", async () => {
    await open("notifications");
    const active = await screen.findByRole("switch", { name: "Show when I'm active" });
    expect(active).toBe(screen.getByTestId("settings-toggle-activity_status_visible"));
    expect(screen.getByText("Other people can see that you are on Sapling right now.")).toBeInTheDocument();
  });
});

describe("Settings: Cosmetics is one list", () => {
  const empty = { avatar_frame: [], banner: [], name_color: [], title: [] };

  it("shows what you own first, then what is still to unlock, with no Owned or Catalog switch", async () => {
    vi.mocked(fetchCosmetics).mockResolvedValue({
      cosmetics: { ...empty, avatar_frame: [{ cosmetic: cosmetic("c1", "Seedling") }] },
      equipped: { avatar_frame: { id: "c1" } },
    } as unknown as Awaited<ReturnType<typeof fetchCosmetics>>);
    vi.mocked(fetchCosmeticsCatalog).mockResolvedValue({
      catalog: {
        ...empty,
        avatar_frame: [
          { ...cosmetic("c1", "Seedling"), owned: true, unlock_source: null },
          { ...cosmetic("c2", "Gold laurel"), owned: false, unlock_source: "Master 50 concepts" },
        ],
      },
    } as unknown as Awaited<ReturnType<typeof fetchCosmeticsCatalog>>);
    await open("cosmetics");
    const yours = await screen.findByTestId("cosmetics-yours");
    expect(await within(yours).findByText("Seedling")).toBeInTheDocument();
    expect(within(yours).getByRole("button", { name: "Unequip" })).toBeInTheDocument();
    const locked = screen.getByTestId("cosmetics-locked");
    expect(within(locked).getByText("Gold laurel")).toBeInTheDocument();
    expect(within(locked).getByText("Unlock: Master 50 concepts")).toBeInTheDocument();
    expect(within(locked).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("button", { name: /Catalog|Owned/ })).toBeNull();
  });

  it("with nothing unlocked, points at the list below", async () => {
    vi.mocked(fetchCosmetics).mockResolvedValue({ cosmetics: empty, equipped: {} } as unknown as Awaited<ReturnType<typeof fetchCosmetics>>);
    vi.mocked(fetchCosmeticsCatalog).mockResolvedValue({
      catalog: { ...empty, avatar_frame: [{ ...cosmetic("c2", "Gold laurel"), owned: false, unlock_source: null }] },
    } as unknown as Awaited<ReturnType<typeof fetchCosmeticsCatalog>>);
    await open("cosmetics");
    expect(await screen.findByText("You haven't unlocked any frames yet. Each one below says how to earn it.")).toBeInTheDocument();
    expect(screen.getByText("Locked")).toBeInTheDocument();
  });
});

describe("Settings: Delete account asks in a dialog", () => {
  it("refuses a wrong word with a message, and deletes on the right one", async () => {
    vi.mocked(deleteAccount).mockResolvedValue(undefined as never);
    await open("data");
    expect(screen.queryByTestId("settings-delete-dialog")).toBeNull();
    fireEvent.click(await screen.findByTestId("settings-delete-open"));
    const dialog = await screen.findByTestId("settings-delete-dialog");
    const input = within(dialog).getByTestId("settings-delete-input");

    fireEvent.change(input, { target: { value: "delete" } });
    fireEvent.click(within(dialog).getByTestId("settings-delete-confirm"));
    expect(await within(dialog).findByText("Type DELETE in capital letters to confirm.")).toBeInTheDocument();
    expect(deleteAccount).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "DELETE" } });
    fireEvent.click(within(dialog).getByTestId("settings-delete-confirm"));
    await waitFor(() => expect(deleteAccount).toHaveBeenCalledWith("u1", "DELETE"));
    await waitFor(() => expect(user.signOut).toHaveBeenCalled());
  });

  it("Keep my account closes it and deletes nothing", async () => {
    await open("data");
    fireEvent.click(await screen.findByTestId("settings-delete-open"));
    fireEvent.click(await screen.findByRole("button", { name: "Keep my account" }));
    await waitFor(() => expect(screen.queryByTestId("settings-delete-dialog")).toBeNull());
    expect(deleteAccount).not.toHaveBeenCalled();
  });
});
