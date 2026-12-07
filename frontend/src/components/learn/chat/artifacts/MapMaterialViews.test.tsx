// @vitest-environment jsdom
/**
 * The concept map's frame (its key, its caption, the height it hands the
 * graph) and a material's file card (type, length, format, what it covers,
 * and the two ways in).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MapView, MaterialView, categoryLabel, fileFormat, mapFacts, mapHeight, materialCount, MAP_MAX_H, MAP_MIN_H } from "./MapMaterialViews";

afterEach(cleanup);

/** A stand-in for SessionMap: shows the height it was handed. */
function FakeMap(props: { nodes: unknown[]; highlightId?: string; practicedNodeIds?: string[]; height?: number }) {
  return <div data-testid="fake-map" data-height={props.height ?? ""} />;
}

const NODES = [
  { id: "root", name: "CS101", mastery_tier: "subject_root", is_subject_root: true },
  { id: "rec", name: "Recursion", mastery_tier: "learning" },
  { id: "cs", name: "The call stack", mastery_tier: "struggling" },
  { id: "bigo", name: "Big-O", mastery_tier: "mastered" },
  { id: "ll", name: "Linked lists", mastery_tier: "unexplored" },
];

describe("MapView", () => {
  it("keys the tiers with how many concepts sit in each, leaving out the course root", () => {
    render(<MapView map={<FakeMap nodes={NODES} />} />);
    const key = screen.getByTestId("artifact-map-key");
    const counts = Object.fromEntries(within(key).getAllByRole("listitem").map((li) => [li.getAttribute("data-tier"), li.textContent]));
    expect(counts.mastered).toBe("Mastered1");
    expect(counts.learning).toBe("Learning1");
    expect(counts.struggling).toBe("Struggling1");
    expect(counts.unexplored).toBe("Unexplored1");
    expect(screen.getByTestId("artifact-map-caption").textContent).toContain("4 concepts in this course");
  });

  it("names the concept being taught and counts what was answered today", () => {
    render(<MapView map={<FakeMap nodes={NODES} highlightId="rec" practicedNodeIds={["rec", "cs", "gone"]} />} />);
    const caption = screen.getByTestId("artifact-map-caption").textContent;
    expect(caption).toContain("you’re on Recursion now");
    expect(caption).toContain("answered on 2 concepts this session");
    const key = screen.getByTestId("artifact-map-key").textContent;
    expect(key).toContain("On now");
    expect(key).toContain("Answered this session");
  });

  it("uses the skill ladder's words on a skill graph", () => {
    render(<MapView map={<FakeMap nodes={NODES.map((n) => ({ ...n, skill: null }))} />} />);
    const key = screen.getByTestId("artifact-map-key").textContent;
    expect(key).toContain("Proficient");
    expect(key).toContain("Not started");
    expect(key).not.toContain("Mastered");
  });

  it("hands the graph a height, and keys a map it cannot read with the tiers alone", () => {
    render(<MapView map={<FakeMap nodes={NODES} />} />);
    expect(Number(screen.getByTestId("fake-map").dataset.height)).toBeGreaterThanOrEqual(MAP_MIN_H);
    cleanup();
    render(<MapView map={<div data-testid="plain" />} />);
    expect(screen.getByTestId("plain").getAttribute("height")).toBeNull();
    expect(within(screen.getByTestId("artifact-map-key")).getAllByRole("listitem")).toHaveLength(4);
    expect(screen.getByRole("figure", { name: "Concept map of this course" })).toBeTruthy();
  });

  it("sizes the map from its width, within its floor and ceiling", () => {
    expect(mapHeight(0)).toBe(MAP_MIN_H);
    expect(mapHeight(300)).toBe(MAP_MIN_H);
    expect(mapHeight(500)).toBe(330);
    expect(mapHeight(2000)).toBe(MAP_MAX_H);
    expect(mapFacts("text")).toBeNull();
  });
});

const MAT = { kind: "material" as const, id: "material:d1", title: "Lecture 17 - Linked Lists.pdf", category: "lecture_notes", pages: 24 };

describe("MaterialView", () => {
  it("says what kind of file it is, how long and in what format", () => {
    render(<MaterialView a={MAT} />);
    const facts = screen.getByTestId("artifact-material-facts").textContent;
    expect(facts).toContain("Lecture notes");
    expect(facts).toContain("24 pages");
    expect(facts).toContain("PDF");
    expect(screen.queryByTestId("artifact-material-covers")).toBeNull();
    expect(screen.queryByTestId("artifact-material-start")).toBeNull();
  });

  it("shows what it covers: the summary, then its concepts (not one named after the file)", () => {
    render(<MaterialView a={{ ...MAT, summary: "Nodes, the head pointer, and inserting without shifting.",
      concepts: [{ name: "Linked Lists", description: "A chain of nodes." }, { name: "Structs" }, { name: MAT.title, description: "dup" }] }} />);
    const covers = screen.getByTestId("artifact-material-covers");
    expect(within(covers).getByRole("heading", { name: "What it covers" })).toBeTruthy();
    expect(covers.textContent).toContain("Nodes, the head pointer");
    const items = within(within(covers).getByRole("list", { name: "Concepts in this file" })).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["1Linked ListsA chain of nodes.", "2Structs"]);
  });

  it("starts a session on it and opens it in the Library", () => {
    const onStart = vi.fn();
    render(<MaterialView a={MAT} onStart={onStart} libraryHref="/library" />);
    fireEvent.click(screen.getByTestId("artifact-material-start"));
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("artifact-material-library").getAttribute("href")).toBe("/library");
  });

  it("names categories and formats in a student's words", () => {
    expect(categoryLabel("slides")).toBe("Slides");
    expect(categoryLabel(null)).toBe("Course file");
    expect(categoryLabel("lab_handout")).toBe("Lab handout");
    expect(categoryLabel("toString")).toBe("ToString");
    expect(fileFormat("Lecture 15.pptx")).toEqual({ ext: "pptx", label: "PowerPoint" });
    expect(fileFormat("notes")).toBeNull();
    expect(materialCount({ category: "slides", pages: 1 })).toBe("1 slide");
    expect(materialCount({ category: null, pages: null })).toBeNull();
  });
});
