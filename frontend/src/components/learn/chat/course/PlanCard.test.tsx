// @vitest-environment jsdom
/**
 * The course page's plan card (board 1, owner 2026-12-05): the title row
 * (the title, its length, the next session's chip, all in one row) pinned to
 * the top of the left side, Start pinned to its bottom (the spare height
 * falls between the concept tiles and Start), and the readiness squares with
 * no legend.
 */
import React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FIXTURE_TODAY, MIDTERM_SKILLS, midtermPlan, nameOf } from "@/lib/plans/__fixtures__/plans";
import { PlanCard } from "./PlanCard";

function card() {
  render(<PlanCard plan={midtermPlan()} skillById={MIDTERM_SKILLS} nameOf={nameOf} today={FIXTURE_TODAY} onStartSession={vi.fn()} />);
  return screen.getByTestId("plan-card");
}

afterEach(cleanup);

describe("the plan card", () => {
  it("drops the legend: the squares alone, their picture naming every level's count", () => {
    const readiness = within(card()).getByTestId("plan-readiness");
    expect(readiness.textContent).toBe("");
    expect(within(readiness).getByRole("img")).toHaveAttribute("aria-label", "Concepts: 2 Proficient, 1 Developing, 1 Getting started, 2 Not started");
  });

  it("puts the title and the chip in one row, the chip at the end, and no length (no session has a timer)", () => {
    const head = within(card()).getByTestId("plan-title").parentElement!;
    expect(head.tagName).toBe("HEADER");
    expect(head.className).toContain("flex");
    expect(head.className).toContain("items-baseline");
    expect(head.className).not.toContain("flex-col");
    const [title, chip] = Array.from(head.children);
    expect(title).toHaveAttribute("data-testid", "plan-title");
    expect(head.textContent).not.toMatch(/\bmin\b/);
    expect(chip).toHaveAttribute("data-testid", "plan-today-chip");
    expect(chip.textContent).toBe("Today · session 3 of 4");
    expect(chip.className).toContain("ml-auto");
  });

  it("pins the title row to the top and Start to the bottom; the tiles sit under the title", () => {
    const today = within(card()).getByTestId("plan-today");
    const left = today.parentElement!;
    // the left side is a column; the title row leads it, today's panel takes the rest of its height
    expect(left.className).toContain("flex-col");
    expect(left.firstElementChild!.tagName).toBe("HEADER");
    expect(within(left.firstElementChild as HTMLElement).getByTestId("plan-title")).toBeTruthy();
    expect(today.className).toContain("flex-1");
    // tiles, then Start, which takes the spare height above it (mt-auto)
    const [tiles, start] = Array.from(today.children);
    expect(tiles.tagName).toBe("UL");
    expect(within(tiles as HTMLElement).getAllByTestId(/^plan-today-concept-/)).toHaveLength(3);
    expect(start).toHaveAttribute("data-testid", "plan-start");
    expect(start.className).toContain("mt-auto");
    expect(today.lastElementChild).toBe(start);
  });

  it("keeps today's concepts as tiles, three to a row on a wide card", () => {
    const tiles = within(card()).getByTestId("plan-today-concept-c-rec").parentElement!;
    expect(tiles.className).toContain("@lg:grid-cols-3");
    expect(within(tiles).getByTestId("plan-today-concept-c-rec").textContent).toBe("RecursionDeveloping");
  });
});
