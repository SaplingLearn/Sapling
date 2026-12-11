// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ConceptCapNote } from "./ConceptCapNote";

afterEach(cleanup);

describe("ConceptCapNote", () => {
  it("says there is a limit and shows all on a tap", () => {
    const onToggle = vi.fn();
    render(<ConceptCapNote total={63} shown={20} expanded={false} capable onToggle={onToggle} />);
    expect(screen.getByTestId("concept-cap-note")).toHaveTextContent(/^Showing 20 of 63 concepts\s*·\s*Show all$/);
    fireEvent.click(screen.getByTestId("concept-cap-note-toggle"));
    expect(onToggle).toHaveBeenCalled();
  });

  it("once expanded offers Show fewer", () => {
    render(<ConceptCapNote total={63} shown={63} expanded capable onToggle={() => {}} />);
    expect(screen.getByTestId("concept-cap-note")).toHaveTextContent(/^Showing all 63 concepts\s*·\s*Show fewer$/);
    expect(screen.getByTestId("concept-cap-note-toggle")).toHaveAttribute("aria-expanded", "true");
  });

  it("is not there for a course under the cap", () => {
    render(<ConceptCapNote total={8} shown={8} expanded={false} capable={false} onToggle={() => {}} />);
    expect(screen.queryByTestId("concept-cap-note")).toBeNull();
  });
});
