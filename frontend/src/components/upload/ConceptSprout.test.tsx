// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { LEAF_COUNT, SPROUT_CAPACITY, sproutConcepts } from "@/lib/upload/sprout";

import { ConceptSprout } from "./ConceptSprout";

const names = (n: number, prefix = "Concept") => Array.from({ length: n }, (_, i) => `${prefix} ${i + 1}`);

function sprout(concepts: string[][], active = false) {
  return render(
    <ConceptSprout
      courseLabel="CS 131"
      courseId="c1"
      courseColor="#4E7A8C"
      concepts={sproutConcepts(concepts.map((c, i) => ({ finishedSeq: i, concepts: c })))}
      active={active}
      testid="sprout"
    />,
  );
}

afterEach(cleanup);

describe("ConceptSprout", () => {
  it("waits with empty leaf positions while files are being read", () => {
    const { container } = sprout([], true);
    expect(container.querySelectorAll("svg > circle")).toHaveLength(LEAF_COUNT);
    expect(screen.queryAllByTestId("sprout-concept")).toHaveLength(0);
    expect(screen.getByTestId("sprout-caption").textContent)
      .toBe("Concepts grow onto your CS 131 tree as each file is read.");
  });

  it("draws a mark and a link per concept, and names the leaves", () => {
    sprout([["Graphs", "Trees", "Heaps"]]);
    const marks = screen.getAllByTestId("sprout-concept");
    expect(marks).toHaveLength(3);
    for (const mark of marks) expect(mark.querySelectorAll("path")).toHaveLength(2);
    expect(marks.map(m => m.querySelector("text")?.textContent)).toEqual(["Graphs", "Trees", "Heaps"]);
    expect(screen.getByTestId("sprout-caption").textContent).toBe("3 concepts linked to your CS 131 tree");
  });

  it("names only the first eight; the rest are buds with a tooltip", () => {
    sprout([names(11)]);
    const marks = screen.getAllByTestId("sprout-concept");
    expect(marks.filter(m => m.querySelector("text"))).toHaveLength(LEAF_COUNT);
    expect(marks[10].querySelector("title")?.textContent).toBe("Concept 11");
  });

  it("staggers a file's concepts from the file's own first one", () => {
    sprout([names(2, "First"), names(2, "Second")]);
    const delays = screen.getAllByTestId("sprout-concept")
      .map(m => (m as unknown as SVGGElement).style.getPropertyValue("--sprout-delay"));
    expect(delays).toEqual(["0ms", "130ms", "0ms", "130ms"]);
  });

  it("draws at most its capacity and counts every concept", () => {
    sprout([names(20, "A"), names(15, "B")]);
    expect(screen.getAllByTestId("sprout-concept")).toHaveLength(SPROUT_CAPACITY);
    expect(screen.getByTestId("sprout-caption").textContent).toBe("35 concepts linked to your CS 131 tree");
    expect(screen.getByText(`Showing ${SPROUT_CAPACITY}`)).toBeTruthy();
  });

  it("says one concept in the singular, and says so when none came", () => {
    sprout([["Only"]]);
    expect(screen.getByTestId("sprout-caption").textContent).toBe("1 concept linked to your CS 131 tree");
    cleanup();
    sprout([]);
    expect(screen.getByTestId("sprout-caption").textContent).toBe("No concepts were added to your CS 131 tree.");
  });

  it("describes the picture to a screen reader", () => {
    sprout([names(10)]);
    const label = screen.getByRole("img").getAttribute("aria-label");
    expect(label).toContain("10 concepts linked to CS 131");
    expect(label).toContain("Concept 1, Concept 2");
    expect(label).toContain("and more");
  });

  it("takes a course with no colour", () => {
    const { container } = render(
      <ConceptSprout courseLabel="Bio" courseId="c2" courseColor={null}
        concepts={sproutConcepts([{ finishedSeq: 0, concepts: ["Cells"] }])} active={false} />,
    );
    expect(container.querySelector("svg")).toBeTruthy();
  });
});
