// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LevelDots } from "./LevelDots";
import { twStyle } from "@/test-utils/twStyle";

afterEach(cleanup);

describe("LevelDots", () => {
  it("draws a 7px square per concept in its level's colour", () => {
    render(<LevelDots levels={["develop", "not_started", "novice"]} />);
    const dots = Array.from(screen.getByTestId("plan-level-dots").children) as HTMLElement[];
    expect(dots.map((d) => d.dataset.level)).toEqual(["develop", "not_started", "novice"]);
    expect(dots.map((d) => d.style.background)).toEqual(["var(--state-progress)", "var(--state-neutral)", "var(--state-struggle)"]);
    expect(twStyle(dots[0]).width).toBe("7px");
  });

  it("says its levels in words, so colour is never their only channel", () => {
    render(<LevelDots levels={["develop", "not_started", "develop", "profic"]} />);
    const row = screen.getByRole("img", { name: "1 Proficient, 2 Developing, 1 Not started" });
    expect(row).toHaveAttribute("title", "1 Proficient, 2 Developing, 1 Not started");
  });

  it("draws nothing for no concepts", () => {
    const { container } = render(<LevelDots levels={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
