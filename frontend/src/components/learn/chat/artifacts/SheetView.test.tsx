// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Artifact } from "./model";
import { SHEET_COPY, SheetView, tableOf } from "./SheetView";
import { LESSON_COPY } from "./lessonCopy";

type Sheet = Extract<Artifact, { kind: "sheet" }>;

const SHEET: Sheet = {
  kind: "sheet", id: "sh", title: "Recursion cheat sheet", topic: "Recursion",
  takeaways: ["Every recursive function needs a base case.", "Each call moves toward it.", "Frames stack up.", "Trust the call."],
  columns: ["Problem", "Base case", "Recursive step"],
  rows: [
    { label: "Factorial", cells: ["Factorial", "n == 0 returns 1", "n * fact(n - 1)"] },
    { label: "Sum of a list", cells: ["Sum of a list", "empty list returns 0", "head + sum(rest)"], emphasis: true },
  ],
  traps: [
    { title: "Missing base case", fix: "Write the base case first." },
    { title: "Forgetting to return", fix: "Write `return n * fact(n - 1);`, not just the product." },
  ],
  template: { title: "The shape of a recursive function", code: "int solve(int n) {\n  if (n == 0)\n    return BASE;\n}", tags: { "1": "base case" } },
};

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("SheetView", () => {
  it("names each section with a heading, in reading order", () => {
    render(<SheetView a={SHEET} />);
    const sheet = screen.getByRole("article", { name: SHEET.title });
    const headings = within(sheet).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual([SHEET_COPY.remember, SHEET_COPY.watch, "Base case vs. Recursive step", "The shape of a recursive function"]);
    expect(within(sheet).getByRole("region", { name: SHEET_COPY.watch }).textContent).toContain(LESSON_COPY.trapsCommon);
  });

  it("says the traps came from the student's own answers only when the sheet says so", () => {
    render(<SheetView a={SHEET} />);
    expect(screen.getByTestId("artifact-sheet-traps").textContent).not.toContain(LESSON_COPY.trapsMine);
    cleanup();
    render(<SheetView a={{ ...SHEET, trapsSource: "mistakes" }} />);
    expect(screen.getByTestId("artifact-sheet-traps").textContent).toContain(LESSON_COPY.trapsMine);
    cleanup();
    render(<SheetView a={{ ...SHEET, trapsSource: "general" }} />);
    expect(screen.getByTestId("artifact-sheet-traps").textContent).toContain(LESSON_COPY.trapsCommon);
  });

  it("names the concept as a short muted tag with the whole of it in the tooltip, never the student's raw words as a title", () => {
    const asked = "converting -6 to 8-bit two's complement, step by step, please";
    render(<SheetView a={{ ...SHEET, topic: asked }} />);
    const tag = screen.getByTestId("artifact-concept");
    expect(tag.getAttribute("title")).toBe(asked);
    expect(tag.className).toContain("truncate");
    cleanup();
    render(<SheetView a={{ ...SHEET, topic: SHEET.title }} />);
    expect(screen.queryByTestId("artifact-concept")).toBeNull();
  });

  it("lists the takeaways in order, and says 'three things' when there are three", () => {
    render(<SheetView a={SHEET} />);
    const list = within(screen.getByRole("region", { name: SHEET_COPY.remember })).getByRole("list");
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(SHEET.takeaways.map((t, i) => `${i + 1}${t}`));
    cleanup();
    render(<SheetView a={{ ...SHEET, takeaways: SHEET.takeaways.slice(0, 3) }} />);
    expect(screen.getByRole("heading", { name: SHEET_COPY.remember3 })).toBeTruthy();
  });

  it("sets a trap's backticked code as code", () => {
    render(<SheetView a={SHEET} />);
    const traps = screen.getByTestId("artifact-sheet-traps");
    expect(within(traps).getAllByRole("listitem")).toHaveLength(2);
    expect(traps.querySelector("code")?.textContent).toBe("return n * fact(n - 1);");
    expect(traps.textContent).not.toContain("`");
  });

  it("heads the row labels with the first column when the rows repeat it, without repeating the label", () => {
    render(<SheetView a={SHEET} />);
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["Problem", "Base case", "Recursive step"]);
    const factorial = within(table).getByRole("rowheader", { name: "Factorial" }).closest("tr")!;
    expect(within(factorial).getAllByRole("cell").map((c) => c.textContent)).toEqual(["n == 0 returns 1", "n * fact(n - 1)"]);
    expect(within(table).getByRole("rowheader", { name: /Sum of a list/ }).textContent).toContain(SHEET_COPY.mostTested);
  });

  it("tableOf keeps columns that do not name the labels", () => {
    const rows = [{ label: "Index", cells: ["O(1)", "O(n)"] }];
    expect(tableOf(["Array", "List"], rows)).toEqual({ corner: "", columns: ["Array", "List"], rows });
    expect(tableOf(["Op", "Array", "List"], rows)).toEqual({ corner: "Op", columns: ["Array", "List"], rows });
  });

  it("numbers the template's lines and tags them; the code can be reached by keyboard", () => {
    render(<SheetView a={SHEET} />);
    const code = screen.getByRole("region", { name: SHEET_COPY.code("The shape of a recursive function") });
    expect(code.tabIndex).toBe(0);
    expect(screen.getByTestId("code-tag-1").textContent).toBe("base case");
    expect(screen.getByTestId("artifact-sheet-template").textContent).toContain("return BASE;");
  });

  it("leaves out the sections it has nothing for", () => {
    render(<SheetView a={{ ...SHEET, rows: [], traps: [], template: null }} />);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByTestId("artifact-sheet-traps")).toBeNull();
    expect(screen.queryByTestId("artifact-sheet-template")).toBeNull();
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(1);
  });

  it("prints the sheet alone, then takes the printout away", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    render(<SheetView a={SHEET} />);
    fireEvent.click(screen.getByRole("button", { name: SHEET_COPY.printLabel }));
    expect(print).toHaveBeenCalledTimes(1);
    const out = screen.getByTestId("artifact-sheet-printout");
    expect(out.parentElement).toBe(document.body);
    expect(within(out).getByRole("heading", { level: 1 }).textContent).toBe(SHEET.title);
    act(() => { window.dispatchEvent(new Event("afterprint")); });
    expect(screen.queryByTestId("artifact-sheet-printout")).toBeNull();
  });
});
