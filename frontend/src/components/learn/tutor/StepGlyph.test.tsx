// @vitest-environment jsdom
import React from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StepGlyph } from "./StepGlyph";

afterEach(cleanup);

describe("StepGlyph", () => {
  it("rings a step still to do in --ink-400, never the sub-3:1 hairline", () => {
    const glyph = render(<StepGlyph state="todo" />).container.querySelector("[data-glyph=todo]") as HTMLElement;
    expect(glyph.className).toContain("border-ink-400");
    expect(glyph.className).not.toContain("border-border-strong");
  });
});
