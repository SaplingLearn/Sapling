// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { CourseTag } from "./CourseTag";

afterEach(cleanup);

describe("CourseTag", () => {
  it("shows the course's dot in its colour and its code", () => {
    render(<CourseTag code="CS 112" color="var(--info)" />);
    const tag = screen.getByTestId("plan-course");
    expect(tag).toHaveTextContent("CS 112");
    expect(tag.style.getPropertyValue("--dot")).toBe("var(--info)");
    expect(tag.firstElementChild).toHaveAttribute("aria-hidden", "true");
  });
});
