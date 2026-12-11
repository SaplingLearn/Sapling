// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Look } from "@/lib/graphMode/look";
import { NodeMotion } from "./GraphModeCanvas";

/** Each status's animations (build spec U17, M21): `animate-gm-*` is the
 *  utility `styles/theme.css` binds to the keyframes of the same name. */
const MOVES: Record<Exclude<Look["motion"], "">, string[]> = {
  grow: ["animate-gm-ring", "animate-gm-rise"],
  fade: ["animate-gm-spin", "animate-gm-fall"],
  knot: ["animate-gm-halo", "animate-gm-ring"],
  spin: ["animate-gm-spin"],
  plateau: ["animate-gm-halo"],
  ready: ["animate-gm-ring", "animate-gm-glow"],
};

const parts = (motion: Look["motion"]) => [...render(<NodeMotion look={{ r: 10, motion }} />).container.querySelectorAll("div")];
const animations = (el: Element) => [...el.classList].filter((c) => c.startsWith("animate-gm-"));

describe("NodeMotion (U17)", () => {
  it.each(Object.entries(MOVES))("%s plays its own animations", (motion, names) => {
    const els = parts(motion as Look["motion"]);
    expect(new Set(els.flatMap(animations))).toEqual(new Set(names));
    for (const el of els) expect(animations(el)).toHaveLength(1);
  });

  it.each(Object.keys(MOVES))("%s is still under reduced motion: every part stops or hides", (motion) => {
    for (const el of parts(motion as Look["motion"])) {
      expect(el.className).toMatch(/motion-reduce:(animate-none|hidden)/);
    }
  });

  it("draws nothing for a concept with no motion", () => {
    expect(parts("")).toHaveLength(0);
  });
});
