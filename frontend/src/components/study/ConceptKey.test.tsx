// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ConceptKey, type KeyConcept } from "./ConceptKey";
import r from "./ReadinessBand.module.css";
import { TC } from "./studyModel";

afterEach(cleanup);

const concepts: KeyConcept[] = [
  { id: "a", name: "Arrays", st: "mastered", m: 90, ladder: false },
  { id: "b", name: "Recursion", st: "progress", m: 40, ladder: false },
];
const noop = () => {};

// A square the legend's filter leaves out hollows to an --ink-400 outline
// (ReadinessBand.module.css) instead of fading (owner, 2026-12-06: no
// opacity on status marks).
describe("ConceptKey's filtered squares", () => {
  it("drops the fill of a square outside the level, never an opacity", () => {
    render(<ConceptKey concepts={concepts} level="progress" onSelect={noop} onLevel={noop} />);
    const out = screen.getByRole("button", { name: /Arrays/ });
    const kept = screen.getByRole("button", { name: /Recursion/ });
    expect(out.className).toContain(r.squareFaded);
    expect(out.style.background).toBe("");
    expect(out.style.opacity).toBe("");
    expect(kept.className).not.toContain(r.squareFaded);
    expect(kept.style.background).toBe(TC.progress);
  });

  it("fills every square in its status colour with no filter", () => {
    render(<ConceptKey concepts={concepts} onSelect={noop} onLevel={noop} />);
    expect(screen.getByRole("button", { name: /Arrays/ }).style.background).toBe(TC.mastered);
  });
});
