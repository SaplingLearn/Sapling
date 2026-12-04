// @vitest-environment jsdom
/**
 * The hero card on the mastery-XP scale (quiz v2 Phase 3 step 16; §9.4).
 *
 * Under the `mastery_xp` flag every number on this card grows by roughly a
 * factor of ten — a single mastered concept is worth 1,000 XP — so the
 * display rules that were invisible at 430 XP become the whole legibility
 * of the screen at 24,500.
 *
 * The card itself did not need rewiring: it reads `GET /me`, which the
 * backend already answers through `services/xp_source.py`. What it needed
 * was for those numbers to be readable, and to stay in one currency.
 */
import { cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/components/growth/levels", () => ({ stageAssetPath: () => "/x.png" }));

import { HeroCard } from "./HeroCard";
import type { GamificationMe } from "@/lib/types";

afterEach(() => cleanup());

const me = (over: Partial<GamificationMe> = {}): GamificationMe =>
  ({
    level: 7,
    next_level: 8,
    stage: { slug: "sapling", name: "Sapling", blurb: "growing" },
    total_xp: 24_500,
    xp_into_level: 4_500,
    xp_for_level: 8_000,
    level_pct: 56,
    streak: 3,
    longest_streak: 9,
    daily_goal_xp: 5_000,
    today_xp: 1_180,
    earned_count: 4,
    total_count: 20,
    ...over,
  }) as GamificationMe;

it("groups a five-figure total", () => {
  // "24500" is a number a student has to count the digits of before they
  // know whether it says twenty-four thousand or two hundred thousand.
  render(<HeroCard me={me()} />);
  expect(screen.getByTestId("gamification-total-xp")).toHaveTextContent("24,500");
});

it("shows the level progress in the same currency as the total", () => {
  // §9.4's level curve walks mastery XP divided by ten, but what comes out
  // is printed three inches from the total under the same word. Curve
  // units here would read "24,500 XP total — 450 / 800 XP to Level 8".
  render(<HeroCard me={me()} />);
  const card = screen.getByTestId("gamification-hero");
  expect(card).toHaveTextContent("4,500 / 8,000 XP → Level 8");
});

it("says so at the top of the curve rather than printing 0 / 0", () => {
  render(<HeroCard me={me({ xp_for_level: 0, xp_into_level: 0 })} />);
  expect(screen.getByTestId("gamification-hero")).toHaveTextContent("Highest stage reached");
});

it("still shows the level it was given, even when it has fallen", () => {
  // §9.4: mastery decays, so the level shown CAN drop. The card reports
  // the number; only a rise is ever celebrated, and nothing here
  // celebrates anything.
  render(<HeroCard me={me({ level: 5, next_level: 6 })} />);
  expect(screen.getByTestId("gamification-level")).toHaveTextContent("LVL 5");
});
