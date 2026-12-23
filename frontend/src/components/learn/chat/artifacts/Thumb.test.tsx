// @vitest-environment jsdom
/** The miniature and the chat's card: top-aligned with whole lines only, a
 *  worked example's LaTeX as plain text, a diagram drawn as its viewer draws
 *  it, and a card whose title has its own lines. */
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Thumb } from "./Thumb";
import { ArtifactCard } from "./ArtifactCard";
import { ArtifactTile } from "./ArtifactTile";
import type { Artifact } from "./model";
import type { AttemptSummary } from "@/lib/quiz/types";

afterEach(cleanup);

const EXAMPLE: Artifact = {
  kind: "example", id: "made:e1", title: "Writing -5 in 8-bit two's complement", topic: "Two's Complement",
  problem: "Write -5.", result: null,
  steps: [
    { title: "Write +5", math: "5_{10} = 00000101_2", why: "" },
    { title: "Invert", math: "00000101 \\rightarrow 11111010", why: "" },
    { title: "Mask", math: "x \\,\\&\\, 1", why: "" },
  ],
};
const bits = (lit: number) => Array.from({ length: 8 }, (_, i) => ({ label: String(i % 2), on: i === lit }));
const DIAGRAM: Artifact = {
  kind: "diagram", id: "made:d1", title: "Three ways to write -5", topic: "Two's Complement", columns: [], rows: [],
  tracks: [
    { label: "Two's complement", steps: [{ cells: bits(7), caption: "" }] },
    { label: "Ones' complement", steps: [{ cells: bits(7), caption: "" }] },
    { label: "Linked list", steps: [{ cells: [{ label: "head", on: false }, { label: "2", on: true }], caption: "" }] },
  ],
};

describe("the miniature", () => {
  it("draws a concept map's mark in the kind's colour, never the mastery colours it has no data for", () => {
    render(<Thumb a={{ kind: "map", id: "map", title: "Concept map" }} />);
    const map = document.querySelector("[data-thumb-map]") as SVGElement;
    expect(map.outerHTML).not.toMatch(/--state-(mastery|progress|struggle|neutral)/);
    expect(map.querySelectorAll("circle").length).toBeGreaterThan(0);
  });

  it("shows a practice set's scores as themselves, never ticked or crossed by a pass mark the quiz does not have", () => {
    const at = (id: string, score: number): AttemptSummary => ({
      quiz_id: id, status: "completed", concept_node_id: "n1", concept_name: "Recursion", course_id: "cs", score, total: 5,
      difficulty: "medium", mastery_before: null, mastery_after: null, p_delta: null, created_at: "2026-11-20T10:00:00Z", completed_at: null,
    });
    render(<Thumb a={{ kind: "practice", id: "practice", title: "Practice", conceptIds: [], attempts: [at("q2", 4), at("q1", 2)] }} />);
    const thumb = document.querySelector("[data-kind]") as HTMLElement;
    expect(thumb.textContent).toContain("4 of 5 right");
    expect(thumb.textContent).toContain("2 of 5 right");
    expect(thumb.textContent).not.toMatch(/[✓✕]/);
    expect(thumb.innerHTML).not.toMatch(/border-positive|border-err/);
  });

  it("is top-aligned, its body a column whose whole items only are shown", () => {
    render(<Thumb a={EXAMPLE} />);
    const thumb = document.querySelector("[data-kind]") as HTMLElement;
    expect(thumb.className).not.toContain("justify-center");
    const body = thumb.querySelector("[data-thumb-body]") as HTMLElement;
    // an item that does not fit wraps into a second column, out of sight, rather than being cut mid-line
    expect(body.className).toMatch(/flex-wrap/);
    expect(body.className).toMatch(/overflow-hidden/);
    expect(body.className).toMatch(/\[&>\*\]:w-full/);
  });

  it("reads a worked example's LaTeX as plain text, a line each", () => {
    render(<Thumb a={EXAMPLE} />);
    const text = document.querySelector("[data-thumb-body]")?.textContent ?? "";
    expect(text).toContain("5 = 00000101");
    expect(text).toContain("00000101 → 11111010");
    expect(text).toContain("x & 1");
    expect(text).not.toMatch(/\\|_\{/);
  });

  it("draws every cell of a track (eight bits stay eight), lists as the viewer does", () => {
    render(<Thumb a={DIAGRAM} />);
    const tracks = [...document.querySelectorAll("svg[data-cells]")];
    expect(tracks.map((t) => t.getAttribute("data-cells"))).toEqual(["8", "8"]);
    // neither of the first two is a list: no next arrows
    expect(tracks.every((t) => t.querySelector("path") === null)).toBe(true);
    cleanup();
    render(<Thumb a={{ ...DIAGRAM, tracks: [DIAGRAM.tracks[2]] } as Artifact} />);
    expect(document.querySelector("svg[data-cells] path")).not.toBeNull();
  });

  it("clamps a long title to two lines rather than cutting it", () => {
    render(<Thumb a={{ kind: "sheet", id: "s", title: "Two's Complement: One-Page Cheat Sheet for the midterm", takeaways: ["x"], columns: [], rows: [], traps: [] }} />);
    const head = screen.getByText(/One-Page Cheat Sheet/);
    expect(head.className).toContain("line-clamp-2");
  });
});

describe("the chat's card", () => {
  it("gives the title its own lines (two at most) above what is in it and Open beside", () => {
    render(<ArtifactCard a={EXAMPLE} open={false} onOpen={vi.fn()} beside />);
    const card = screen.getByTestId(`artifact-card-${EXAMPLE.id}`);
    const title = screen.getByText(EXAMPLE.title);
    expect(title.className).toContain("line-clamp-2");
    expect(title.className).not.toContain("truncate");
    expect(title.getAttribute("title")).toBe(EXAMPLE.title);
    // "Open beside" shares a line with the meta, not with the title
    const open = screen.getByText("Open beside");
    expect(title.contains(open)).toBe(false);
    expect(open.parentElement?.textContent).toContain("3 steps");
    expect(card.textContent).toContain("Worked example");
  });

  it("a gallery tile clamps its title too", () => {
    render(<ArtifactTile a={EXAMPLE} onOpen={vi.fn()} />);
    expect(screen.getByText(EXAMPLE.title).className).toContain("line-clamp-2");
  });

  it("a study guide is Study's own: no miniature, Study's bar under its title", () => {
    const guide: Artifact = {
      kind: "guide", id: "guide:g1", title: "Recursion and what it builds on", guideId: "g1",
      card: {
        id: "g1", title: "Recursion and what it builds on", course_id: "cs", course_name: "Intro CS", course_code: "CS 101", semester: null,
        scope_kind: "course", scope_label: "Whole course", goal: "exam_prep", depth: "standard", status: "ready", generated_at: null,
        created_at: "2026-12-06T00:00:00Z", saved_at: null, new_materials: 0,
        bars: [{ title: "Recursion", tier: "unexplored", weight: 60, read: false }, { title: "Loops", tier: "unexplored", weight: 40, read: false }],
        counts: { sections: 2, blocks: 6, practice: 2, minutes: 12 },
      },
    };
    render(<ArtifactCard a={guide} open={false} onOpen={vi.fn()} beside />);
    const card = screen.getByTestId("artifact-card-guide:g1");
    expect(card.querySelector("[data-kind]")).toBeNull();
    expect(screen.getByTestId("guide-space-bar")).toBeTruthy();
    expect(card.textContent).toContain("Study guide");
  });
});

