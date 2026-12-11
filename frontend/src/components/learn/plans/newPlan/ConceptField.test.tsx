// @vitest-environment jsdom
// New plan's concept grid over the concept cap (lib/conceptCap.ts): a course
// of 150 concepts shows the Study roadmap's first 20 plus every picked or
// needed one, and says how many more there are.
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CONCEPTS_SHOWN } from "@/lib/conceptCap";
import { CS112, planNodes } from "@/lib/plans/__fixtures__/plans";
import { ConceptField } from "./ConceptField";
import { pickColumns, pickConcepts, pickOrder } from "./model";

afterEach(cleanup);

// 150 concepts in 10 units; every third one Proficient.
const BIG = Array.from({ length: 150 }, (_, i) => ({ id: `k${i}`, name: `Concept ${i}`, skill: i % 3 === 0 ? 0.95 : i % 3 === 1 ? 0.3 : null }));
const categories = new Map(BIG.map((c, i) => [c.id, `Unit ${Math.floor(i / 15) + 1}`]));
const concepts = pickConcepts(planNodes(BIG), [], CS112, categories, new Date(2025, 11, 5));

function Field({ picked: initial = [], needed = [] }: { picked?: string[]; needed?: string[] }) {
  const [picked, setPicked] = React.useState(initial);
  return (
    <ConceptField concepts={concepts} courseId={CS112} code="CS 112" picked={picked} needed={needed} max={40} loading={false}
      onToggle={(id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))}
      onSelectAll={vi.fn()} onClearAll={vi.fn()} />
  );
}
const tiles = () => screen.queryAllByTestId(/^new-plan-concept-/).map((t) => t.dataset.testid!.replace("new-plan-concept-", ""));

describe("New plan's concept grid on a big course", () => {
  it("shows the roadmap's first 20 (not yet Proficient first) and says 20 of 150", () => {
    render(<Field />);
    const first = pickOrder(concepts).slice(0, CONCEPTS_SHOWN).map((c) => c.id);
    expect(tiles().sort()).toEqual([...first].sort());
    expect(first.every((id) => concepts.find((c) => c.id === id)!.level !== "profic")).toBe(true);
    expect(screen.getByTestId("new-plan-cap").textContent).toContain("Showing 20 of 150 concepts");
  });

  it("always keeps the picked and needed concepts, wherever they sit", () => {
    render(<Field picked={["k147"]} needed={["k120"]} />);
    expect(tiles()).toEqual(expect.arrayContaining(["k147", "k120"]));
    expect(tiles()).toHaveLength(22);
    expect(screen.getByTestId("new-plan-cap").textContent).toContain("Showing 22 of 150 concepts");
  });

  it("keeps a tile the student unpicks here, so it never vanishes under the pointer", () => {
    render(<Field picked={["k147"]} />);
    fireEvent.click(screen.getByTestId("new-plan-concept-k147"));
    expect(screen.getByTestId("new-plan-concept-k147").getAttribute("aria-pressed")).toBe("false");
  });

  it("a concept added by search joins the grid", () => {
    render(<Field />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Add a concept" }), { target: { value: "Concept 149" } });
    fireEvent.click(screen.getByTestId("new-plan-search-k149"));
    expect(screen.getByTestId("new-plan-concept-k149").getAttribute("aria-pressed")).toBe("true");
  });

  it("Show all opens every concept; a column's head still counts its whole unit", () => {
    render(<Field />);
    fireEvent.click(screen.getByTestId("new-plan-cap-toggle"));
    expect(tiles()).toHaveLength(150);
    expect(screen.getByTestId("new-plan-cap").textContent).toContain("Showing all 150 concepts");
    const capped = pickColumns(concepts, CS112, new Set(["k0"]));
    expect(capped.map((c) => [c.label, c.frac, c.shown.length])).toEqual([["Unit 1", "5/15", 1]]);
  });

  it("says nothing under the cap", () => {
    render(<ConceptField concepts={concepts.slice(0, 12)} courseId={CS112} code="CS 112" picked={[]} needed={[]} max={40} loading={false}
      onToggle={vi.fn()} onSelectAll={vi.fn()} onClearAll={vi.fn()} />);
    expect(screen.queryByTestId("new-plan-cap")).toBeNull();
    expect(tiles()).toHaveLength(12);
  });
});
