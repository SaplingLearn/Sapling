// @vitest-environment jsdom
/** A tile not picked keeps its ring at full strength (the level is how a
 *  student chooses) and an empty box whose border clears 3:1. */
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { TC } from "@/components/study/studyModel";
import { PickTile } from "./PickTile";
import { pickConcepts } from "./model";
import { CS112, planNodes } from "@/lib/plans/__fixtures__/plans";

afterEach(cleanup);

const fresh = pickConcepts(planNodes(), [], CS112, new Map(), new Date(2026, 11, 1)).find((c) => c.st === "new");
const concept = fresh!;

describe("PickTile", () => {
  it("never fades the ring of a concept not picked, and draws its box in --ink-400", () => {
    render(<PickTile concept={concept} selected={false} needed={false} onToggle={() => {}} />);
    const tile = screen.getByTestId(`new-plan-concept-${concept.id}`);
    // the ring is never dimmed: its status colour, not the dimmed --ink-400, and no opacity
    const ring = tile.querySelector("svg") as SVGElement;
    expect(ring.querySelector("circle")!.getAttribute("stroke")).toBe(TC[concept.st]);
    expect(ring.innerHTML).not.toContain("var(--ink-400)");
    expect((ring.parentElement as HTMLElement).style.opacity).toBe("");
    const box = tile.querySelector("span[aria-hidden=true]:last-child") as HTMLElement;
    expect(box.className).toContain("border-ink-400");
    expect(box.className).not.toContain("border-border-strong");
  });
});
