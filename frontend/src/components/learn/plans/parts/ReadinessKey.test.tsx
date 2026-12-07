// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { ReadinessKey, type ReadinessConcept } from "./ReadinessKey";
import { levelFor } from "@/lib/levels";
import { MIDTERM_CONCEPTS } from "@/lib/plans/__fixtures__/plans";

afterEach(cleanup);

const concepts: ReadinessConcept[] = MIDTERM_CONCEPTS.map((c) => ({ id: c.id, name: c.name, level: levelFor(c.skill), score: c.skill }));
const squares = () => within(screen.getByRole("img")).getAllByTitle(/ · /);

describe("ReadinessKey (board 1's squares and legend)", () => {
  it("draws a square per concept, Proficient first, by level and score", () => {
    render(<ReadinessKey concepts={[...concepts].reverse()} />);
    expect(squares().map((s) => s.getAttribute("title"))).toEqual([
      "Big-O notation · Proficient", "Arrays, stacks and queues · Proficient", "Recursion · Developing",
      "Linked lists · Getting started", "Trees · Not started", "The call stack · Not started", // a tie keeps the order given
    ]);
    expect(squares()[0]).toHaveStyle({ background: "var(--state-mastery)" });
    expect(screen.getByRole("img")).toHaveAttribute("aria-label", "Concepts: 2 Proficient, 1 Developing, 1 Getting started, 2 Not started");
  });

  it("is read-only: no buttons, the legend counts each level in the ladder's words", () => {
    render(<ReadinessKey concepts={concepts} lead="2 of 6 ready" />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    const key = screen.getByTestId("plan-readiness");
    for (const word of ["2 Proficient", "1 Developing", "1 Getting started", "2 Not started"]) expect(key).toHaveTextContent(word);
    expect(screen.getByText("2 of 6 ready").tagName).toBe("B");
  });

  it("can show the squares alone (board 10's cards)", () => {
    render(<ReadinessKey concepts={concepts} legend={false} />);
    expect(screen.getByTestId("plan-readiness")).not.toHaveTextContent("Proficient");
    expect(squares()).toHaveLength(6);
  });
});
