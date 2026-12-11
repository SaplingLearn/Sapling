// @vitest-environment jsdom
/**
 * The unlock popup obeys hide_achievements: it never polls while flags load
 * or while Achievements is hidden, and turning Achievements back on does not
 * pop what was earned while it was hidden.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";

const state = vi.hoisted(() => ({
  flags: {} as Record<string, string>,
  ready: true,
  earned: [] as { achievement: { id: string; name: string } }[],
}));
const show = vi.hoisted(() => vi.fn());
const fetchAchievements = vi.hoisted(() => vi.fn());

vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1" }) }));
vi.mock("@/context/FlagsContext", () => ({
  useFlagMap: () => ({ flags: state.flags, ready: state.ready }),
}));
vi.mock("@/components/ToastProvider", () => {
  const toast = { show };
  return { useToast: () => toast };
});
vi.mock("@/components/AchievementUnlockToast", () => ({ AchievementUnlockToast: () => null }));
vi.mock("@/lib/api", () => ({ fetchAchievements }));

import { AchievementUnlockWatcher } from "./AchievementUnlockWatcher";

const ach = (id: string) => ({ achievement: { id, name: id } });

async function flush() {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}

async function poll() {
  await act(async () => { vi.advanceTimersByTime(60_000); });
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers();
  state.flags = {};
  state.ready = true;
  state.earned = [];
  show.mockReset();
  fetchAchievements.mockReset();
  fetchAchievements.mockImplementation(async () => ({ earned: state.earned }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("AchievementUnlockWatcher", () => {
  it("pops a newly earned achievement while Achievements shows", async () => {
    render(<AchievementUnlockWatcher />);
    await flush();
    expect(fetchAchievements).toHaveBeenCalledTimes(1);
    state.earned = [ach("a1")];
    await poll();
    expect(show).toHaveBeenCalledTimes(1);
  });

  it("never polls while hide_achievements is on", async () => {
    state.flags = { hide_achievements: "on" };
    render(<AchievementUnlockWatcher />);
    await flush();
    state.earned = [ach("a1")];
    await poll();
    expect(fetchAchievements).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it("waits for flags to load before polling", async () => {
    state.ready = false;
    render(<AchievementUnlockWatcher />);
    await poll();
    expect(fetchAchievements).not.toHaveBeenCalled();
  });

  it("does not pop what was earned while Achievements was hidden", async () => {
    const view = render(<AchievementUnlockWatcher />);
    await flush();
    state.flags = { hide_achievements: "on" };
    view.rerender(<AchievementUnlockWatcher />);
    state.earned = [ach("a1"), ach("a2")];
    await poll();
    state.flags = {};
    view.rerender(<AchievementUnlockWatcher />);
    await flush();
    await poll();
    expect(show).not.toHaveBeenCalled();
    state.earned = [ach("a1"), ach("a2"), ach("a3")];
    await poll();
    expect(show).toHaveBeenCalledTimes(1);
  });
});
