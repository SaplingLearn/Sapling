// @vitest-environment jsdom
// An ended plan's row (board 10) at a plan's bound: 40 squares wrap inside
// the row's column instead of running off it on a narrow screen.
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ConceptLevel } from "@/lib/plans/usePlans";
import { finishedPlan } from "@/lib/plans/__fixtures__/plans";
import { EndedRow } from "./EndedRow";
import type { PlansMove } from "./move";

afterEach(cleanup);

const move: PlansMove = { list: { container: {}, item: {} }, layout: false, transition: { duration: 0 }, exit: { opacity: 0 } };
const levels: ConceptLevel[] = Array.from({ length: 40 }, (_, i) => ({ id: `k${i}`, name: `Concept ${i}`, level: i < 12 ? "profic" : "develop", score: i < 12 ? 0.9 : 0.3 }));

describe("EndedRow on a 40-concept plan", () => {
  it("lets its squares wrap, and the end line go under them", () => {
    const plan = finishedPlan();
    render(<ul><EndedRow plan={plan} course={undefined} levels={levels} ready={12} move={move} /></ul>);
    const key = screen.getByTestId(`plans-ended-readiness-${plan.id}`);
    const squares = key.querySelector('[role="img"]')!;
    expect(squares.className).not.toContain("flex-nowrap");
    expect(squares.children).toHaveLength(40);
    expect(key.className).toContain("min-w-0");
    expect(key.parentElement!.className).toContain("flex-wrap");
    expect(screen.getByText("12 of 40 ready at the end")).toBeTruthy();
  });
});
