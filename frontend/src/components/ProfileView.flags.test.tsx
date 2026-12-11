// @vitest-environment jsdom
/** hide_achievements hides the profile's achievements: the featured row and the count. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

const state = vi.hoisted(() => ({ flags: {} as Record<string, string>, ready: true }));

vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1" }) }));
vi.mock("@/context/FlagsContext", () => ({
  useFlagMap: () => ({ flags: state.flags, ready: state.ready }),
}));
vi.mock("./ToastProvider", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() }),
}));
vi.mock("./Icon", () => ({ Icon: () => null }));
vi.mock("@/lib/api", () => ({
  fetchFriends: vi.fn(), fetchFriendRequests: vi.fn(), sendFriendRequest: vi.fn(),
  acceptFriendRequest: vi.fn(), cancelFriendRequest: vi.fn(),
}));

import { ProfileView } from "./ProfileView";
import type { UserProfile } from "@/lib/types";

const profile = {
  id: "u1", name: "Ada", username: null, bio: null, location: null, website: null,
  avatar_url: null, created_at: null, year: null, majors: [], minors: [], school: null,
  roles: [], equipped_cosmetics: {},
  featured_achievements: [{
    achievement: {
      id: "a1", name: "First Steps", slug: "a1", description: null, icon: "🔥", category: "learning",
      rarity: "epic", is_secret: false, xp_reward: 0, icon_url: null, sort_order: 0, status: "live",
    },
    earned_at: "", is_featured: true,
  }],
  stats: { streak_count: 4, session_count: 12, documents_count: 3, achievements_count: 7 },
} as unknown as UserProfile;

function strip(container: HTMLElement) {
  return (container.querySelector("section.body-serif") as HTMLElement).textContent;
}

afterEach(() => {
  cleanup();
  state.flags = {};
  state.ready = true;
});

describe("ProfileView under hide_achievements", () => {
  it("shows the achievements when Achievements is visible", () => {
    const { container } = render(<ProfileView profile={profile} />);
    expect(screen.getByText("Featured achievements")).toBeTruthy();
    expect(strip(container)).toBe("4-day streak·12 sessions·3 documents·7 achievements");
  });

  it("drops the featured row and the count when Achievements is hidden", () => {
    state.flags = { hide_achievements: "on" };
    const { container } = render(<ProfileView profile={profile} />);
    expect(screen.queryByText("Featured achievements")).toBeNull();
    expect(strip(container)).toBe("4-day streak·12 sessions·3 documents");
  });

  it("holds them back until flags load, so they never flash", () => {
    state.ready = false;
    const { container } = render(<ProfileView profile={profile} />);
    expect(screen.queryByText("Featured achievements")).toBeNull();
    expect(strip(container)).toBe("4-day streak·12 sessions·3 documents");
  });
});
