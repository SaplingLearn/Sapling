// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import type { GraphNode } from "@/lib/data";

vi.mock("../Icon", () => ({ Icon: () => null }));

import { StageSearch } from "./StageSearch";

const node = (id: string, name: string, extra: Partial<GraphNode> = {}): GraphNode => ({
  id, name, subject: "CS101", color: "#4f6bed", mastery_tier: "learning", mastery_score: 0.4, course_id: "c1", ...extra,
});
const NODES = [node("subject_root__c1", "Recursion course", { is_subject_root: true }), node("a", "Recursion"), node("b", "Recurrences"), node("c", "Big-O")];

function Harness({ onOpen = vi.fn() }: { onOpen?: (n: GraphNode) => void }) {
  const [query, setQuery] = React.useState("");
  return <StageSearch nodes={NODES} query={query} onQuery={setQuery} onOpen={onOpen} />;
}

afterEach(() => cleanup());

describe("StageSearch", () => {
  it("is a magnifier until pressed; then the field opens and takes the keyboard", () => {
    render(<Harness />);
    const toggle = screen.getByTestId("stage-search-toggle");
    expect(toggle).toHaveAccessibleName("Search concepts");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("stage-search-input")).toHaveAttribute("tabindex", "-1");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("stage-search-input")).toHaveAttribute("tabindex", "0");
    expect(document.activeElement).toBe(screen.getByTestId("stage-search-input"));
  });

  it("lists matching concepts above the bar (never a course root); a click opens one", () => {
    const onOpen = vi.fn();
    render(<Harness onOpen={onOpen} />);
    fireEvent.click(screen.getByTestId("stage-search-toggle"));
    fireEvent.change(screen.getByTestId("stage-search-input"), { target: { value: "recur" } });
    const results = screen.getByTestId("stage-search-results");
    expect(within(results).getAllByRole("button").map((b) => b.textContent)).toEqual(["RecursionCS101", "RecurrencesCS101"]);
    fireEvent.click(screen.getByTestId("stage-search-result-b"));
    expect(onOpen).toHaveBeenCalledWith(NODES[2]);
    // The list steps aside until the search changes.
    expect(screen.queryByTestId("stage-search-results")).toBeNull();
    fireEvent.change(screen.getByTestId("stage-search-input"), { target: { value: "recurs" } });
    expect(screen.getByTestId("stage-search-results")).toBeInTheDocument();
  });

  it("a course code lists that course's concepts, the same rule the graph filters by", () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId("stage-search-toggle"));
    fireEvent.change(screen.getByTestId("stage-search-input"), { target: { value: "cs101" } });
    expect(within(screen.getByTestId("stage-search-results")).getAllByRole("button")).toHaveLength(3);
  });

  it("Enter opens the first match; nothing matching says so", () => {
    const onOpen = vi.fn();
    render(<Harness onOpen={onOpen} />);
    fireEvent.click(screen.getByTestId("stage-search-toggle"));
    const input = screen.getByTestId("stage-search-input");
    fireEvent.change(input, { target: { value: "big" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onOpen).toHaveBeenCalledWith(NODES[3]);
    fireEvent.change(input, { target: { value: "zzz" } });
    expect(screen.getByText("No concepts match.")).toBeInTheDocument();
  });

  it("Escape, or the magnifier again, clears and closes it; leaving it empty closes it", () => {
    render(<Harness />);
    const toggle = screen.getByTestId("stage-search-toggle");
    const input = screen.getByTestId("stage-search-input");
    fireEvent.click(toggle);
    fireEvent.change(input, { target: { value: "big" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveValue("");
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(toggle);
    fireEvent.change(input, { target: { value: "big" } });
    fireEvent.click(toggle);
    expect(input).toHaveValue("");
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(toggle);
    fireEvent.blur(input);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });
});
