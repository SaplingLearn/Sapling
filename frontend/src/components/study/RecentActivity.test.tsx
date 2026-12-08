// @vitest-environment jsdom
/**
 * Recent Activity's rail with a quiz v2 session in it: the session's row is a
 * link to its summary, so its mastery chip must not follow that link, and
 * right after the quiz (`/study?after=<session>`) the update's own row stands
 * for it, so it is not listed a second time.
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const url = vi.hoisted(() => ({ after: null as string | null }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(url.after ? { after: url.after } : {}),
}));

import { RecentActivity } from "./RecentActivity";
import type { RecentRow } from "./hubModel";

const row = (key: string, over: Partial<RecentRow> = {}): RecentRow => ({
  key, at: 0, kind: "quiz", title: `Row ${key}`, meta: "Quiz · Today", result: "75%", resultColor: "var(--warn)", chips: [], ...over,
});
const SESSION = row("vqs_1", {
  title: "Recursion · Loops", href: "/quiz/session/qs_1",
  chips: [{ id: "rec", name: "Recursion", delta: 14 }],
});
const ATTEMPT = row("qa1", { title: "Recursion Quiz" });

const rail = (rows: RecentRow[], onPickConcept = vi.fn()) => {
  render(<RecentActivity rows={rows} onPickConcept={onPickConcept} onShowAll={vi.fn()} />);
  return { onPickConcept, region: screen.getByRole("region", { name: "Recent activity" }) };
};

afterEach(() => {
  cleanup();
  url.after = null;
});

describe("Recent Activity with a quiz v2 session", () => {
  it("the session's row opens its summary; the older quiz's row leads nowhere", () => {
    const { region } = rail([SESSION, ATTEMPT]);
    const link = within(region).getByTestId("recent-vqs_1");
    expect(link.getAttribute("href")).toBe("/quiz/session/qs_1");
    expect(within(link).getByText("Recursion · Loops")).toBeTruthy();
    expect(within(link).getByText("75%")).toBeTruthy();
    expect(within(region).getByText("Recursion Quiz").closest("a")).toBeNull();
  });

  it("picking the row's mastery change selects the concept and does not follow the row", () => {
    const { onPickConcept } = rail([SESSION]);
    const chip = screen.getByRole("button", { name: "Mastery change: Recursion +14%" });
    // `fireEvent` answers false when the click's default was prevented.
    expect(fireEvent.click(chip)).toBe(false);
    expect(onPickConcept).toHaveBeenCalledWith("rec");
  });

  it("right after that quiz, the update's row stands for it: it is not listed twice", () => {
    url.after = "qs_1";
    const { region } = rail([SESSION, ATTEMPT]);
    expect(within(region).queryByTestId("recent-vqs_1")).toBeNull();
    expect(within(region).getByText("Recursion Quiz")).toBeTruthy();
  });

  it("another session's update leaves this one's row where it is", () => {
    url.after = "qs_other";
    const { region } = rail([SESSION, ATTEMPT]);
    expect(within(region).getByTestId("recent-vqs_1")).toBeTruthy();
  });
});
