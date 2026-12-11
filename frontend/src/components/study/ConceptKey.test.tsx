// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ConceptKey, rovingStep, type KeyConcept } from "./ConceptKey";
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

// A course of 150 concepts is 150 squares: one tab stop, the arrows move
// among them (roving tabindex), and the legend counts the whole course.
describe("ConceptKey's squares on a big course", () => {
  const STS = ["mastered", "progress", "review", "new"] as const;
  const many: KeyConcept[] = Array.from({ length: 150 }, (_, i) => ({ id: `k${i}`, name: `Concept ${i}`, st: STS[i % 4], m: 50, ladder: false }));
  const squares = () => Array.from(screen.getByTestId("readiness-squares").querySelectorAll<HTMLButtonElement>("button"));

  it("is one tab stop: the first square, or the selected one", () => {
    render(<ConceptKey concepts={many} onSelect={noop} onLevel={noop} />);
    expect(squares()).toHaveLength(150);
    expect(squares().filter((b) => b.tabIndex === 0)).toHaveLength(1);
    expect(squares()[0].tabIndex).toBe(0);
    cleanup();
    render(<ConceptKey concepts={many} selectedId="k77" onSelect={noop} onLevel={noop} />);
    const stops = squares().filter((b) => b.tabIndex === 0);
    expect(stops.map((b) => b.dataset.square)).toEqual(["k77"]);
  });

  it("moves focus and the tab stop with the arrows, Home and End", () => {
    render(<ConceptKey concepts={many} onSelect={noop} onLevel={noop} />);
    const [first] = squares();
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(document.activeElement).toBe(squares()[1]);
    expect(squares()[1].tabIndex).toBe(0);
    expect(squares()[0].tabIndex).toBe(-1);
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement).toBe(squares()[149]);
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(squares()[149]);
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(document.activeElement).toBe(squares()[0]);
  });

  it("keeps the group role (never an image) and the whole course in the legend", () => {
    render(<ConceptKey concepts={many} onSelect={noop} onLevel={noop} />);
    const group = screen.getByRole("group", { name: "Concepts" });
    expect(group.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^38 Mastered/ })).toBeTruthy();
  });
});

describe("rovingStep", () => {
  it("steps one square or one row, stops at the ends, ignores other keys", () => {
    expect(rovingStep("ArrowRight", 3, 10, 4)).toBe(4);
    expect(rovingStep("ArrowLeft", 0, 10, 4)).toBe(0);
    expect(rovingStep("ArrowDown", 3, 10, 4)).toBe(7);
    expect(rovingStep("ArrowDown", 7, 10, 4)).toBe(9);
    expect(rovingStep("ArrowUp", 2, 10, 4)).toBe(0);
    expect(rovingStep("Home", 6, 10, 4)).toBe(0);
    expect(rovingStep("End", 1, 10, 4)).toBe(9);
    expect(rovingStep("Enter", 1, 10, 4)).toBeNull();
  });
});
