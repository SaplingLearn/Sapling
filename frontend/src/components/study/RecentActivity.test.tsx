// @vitest-environment jsdom
/**
 * Recent Activity's rail with a quiz v2 session in it: the session's row is a
 * link to its summary, so its mastery chip must not follow that link. A quiz
 * that has just ended is an ordinary row, like every other: the rail reads
 * nothing off the URL.
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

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

afterEach(cleanup);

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

  it("the quiz that just ended is listed once, first, as the history gives it", () => {
    // The summary's "Back to study hub" lands on plain /study. Nothing
    // stands in for the session's row, so nothing may hide it either.
    const { region } = rail([SESSION, ATTEMPT]);
    const links = within(region).getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("data-testid")).toBe("recent-vqs_1");
    expect(region.textContent?.indexOf("Recursion · Loops")).toBeLessThan(
      region.textContent?.indexOf("Recursion Quiz") ?? -1,
    );
  });

  it("says what will show up here when there is nothing yet", () => {
    const { region } = rail([]);
    expect(within(region).getByText(/will show up here/)).toBeTruthy();
  });
});
