// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { DateBlock } from "./DateBlock";

afterEach(cleanup);

describe("DateBlock", () => {
  it("shows the weekday over the day, with the full day for a screen reader", () => {
    render(<DateBlock date="2025-12-01" />);
    const tile = screen.getByTestId("plan-date");
    expect(tile).toHaveTextContent("Mon Dec 1MON1");
    expect(tile).toHaveAttribute("data-state", "default");
    expect(tile.className).toContain("bg-bg-subtle");
  });

  it("fills today forest, outlines the exam, mutes a done day", () => {
    render(<><DateBlock date="2025-12-05" state="today" testId="t" /><DateBlock date="2025-12-10" state="exam" testId="e" /><DateBlock date="2025-12-01" state="done" testId="d" /></>);
    expect(screen.getByTestId("t").className).toContain("bg-brand-forest");
    expect(screen.getByTestId("t").lastElementChild?.className).toContain("text-text-on-fill");
    expect(screen.getByTestId("e").className).toContain("border-[length:--spacing(0.375)]");
    expect(screen.getByTestId("e").className).toContain("bg-bg-panel");
    expect(screen.getByTestId("d").lastElementChild?.className).toContain("text-text-muted");
  });
});
