// @vitest-environment jsdom
// The Tutor's small text action: an icon before its words, or the words alone.
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SECTION_ACTION, SectionAction } from "./SectionAction";

afterEach(cleanup);

describe("SectionAction", () => {
  it("draws its icon, hidden from screen readers, before its words", () => {
    render(<SectionAction icon={<svg data-testid="ic" />} label="Details" testId="act" />);
    const act = screen.getByTestId("act");
    expect(act.textContent).toBe("Details");
    expect(act.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
    expect(act.firstElementChild?.contains(screen.getByTestId("ic"))).toBe(true);
  });

  it("without an icon it is the words alone, the same text link", () => {
    render(<SectionAction label="All" testId="act" ariaLabel="All chats" />);
    const act = screen.getByTestId("act");
    expect(act.textContent).toBe("All");
    expect(act.children).toHaveLength(0);
    expect(act.className).toBe(SECTION_ACTION);
    expect(act.getAttribute("aria-label")).toBe("All chats");
  });

  it("is a link with an href", () => {
    render(<SectionAction label="All" href="/learn/plans" testId="act" />);
    expect(screen.getByTestId("act").tagName).toBe("A");
    expect(screen.getByTestId("act").getAttribute("href")).toBe("/learn/plans");
  });
});
