import { expect, it } from "vitest";

import { TILES } from "./fixtures";
import { MAP_HEIGHT, MAP_WIDTH, layoutConcepts, linksAmong } from "./conceptMap";

const edge = (source: string, target: string) => ({ id: `${source}-${target}`, source, target, strength: 0.5 });

it("keeps each link once, and only between concepts the map draws", () => {
  const links = linksAmong(TILES, [edge("n1", "n2"), edge("n2", "n1"), edge("n1", "zz"), edge("n3", "n3")]);
  expect(links).toEqual([{ source: "n1", target: "n2" }]);
});

it("draws a course the same way every time, inside the map", () => {
  const edges = [edge("n1", "n2"), edge("n3", "n4")];
  const first = layoutConcepts(TILES, edges);
  expect(layoutConcepts(TILES, edges)).toEqual(first);
  expect(first.points.map((p) => p.id).sort()).toEqual(["n1", "n2", "n3", "n4"]);
  for (const p of first.points) {
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x).toBeLessThanOrEqual(MAP_WIDTH);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.y).toBeLessThanOrEqual(MAP_HEIGHT);
  }
});

it("draws nothing for a course with no concepts", () => {
  expect(layoutConcepts([], [])).toEqual({ points: [], links: [] });
});
