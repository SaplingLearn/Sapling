// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { SQUIRREL_POSES, SquirrelMascot, squirrelSrc, squirrelWidth, type SquirrelPose } from "./SquirrelMascot";

const POSES = Object.keys(SQUIRREL_POSES) as SquirrelPose[];

describe("SquirrelMascot", () => {
  afterEach(cleanup);

  it("is decorative unless given a label", () => {
    render(<SquirrelMascot pose="wave" height={78} />);
    const img = screen.getByTestId("squirrel-mascot");
    expect(img).toHaveAttribute("alt", "");
    expect(img).toHaveAttribute("aria-hidden", "true");
    expect(img).toHaveAttribute("src", "/art/mascot/squirrel-wave.svg");
  });

  it("names itself when the squirrel carries meaning", () => {
    render(<SquirrelMascot pose="sad" height={60} label="Nothing found" />);
    const img = screen.getByRole("img", { name: "Nothing found" });
    expect(img).not.toHaveAttribute("aria-hidden");
  });

  it("reserves the pose's own box, so nothing shifts as it loads", () => {
    render(<SquirrelMascot pose="wave" height={78} />);
    const img = screen.getByTestId("squirrel-mascot");
    expect(img).toHaveAttribute("width", "71");
    expect(img).toHaveAttribute("height", "78");
    expect(squirrelWidth("sleep", 100)).toBe(176);
  });

  it.each(POSES)("ships a drawing for %s whose frame matches the table", (pose) => {
    const file = join(process.cwd(), "public", squirrelSrc(pose));
    expect(existsSync(file)).toBe(true);
    const svg = readFileSync(file, "utf8");
    const { w, h } = SQUIRREL_POSES[pose];
    expect(svg).toContain(`viewBox="0 0 ${w.toFixed(1)} ${h.toFixed(1)}"`);
  });
});
