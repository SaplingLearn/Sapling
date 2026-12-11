import { describe, expect, it } from "vitest";
import { isRovingKey, nextSpot, type Spot } from "./roving";

const SPOTS: Spot[] = [
  { id: "a", x: 0, y: 0 },
  { id: "b", x: 100, y: 10 },
  { id: "c", x: 60, y: 120 },
  { id: "d", x: -80, y: -5 },
];

describe("the map's roving tab stop", () => {
  it("moves to the nearest node on the arrow's side, staying near its line", () => {
    expect(nextSpot(SPOTS, "a", "ArrowRight")).toBe("b");
    expect(nextSpot(SPOTS, "a", "ArrowLeft")).toBe("d");
    expect(nextSpot(SPOTS, "a", "ArrowDown")).toBe("c");
    expect(nextSpot(SPOTS, "c", "ArrowUp")).toBe("b");
    // Far off the line ranks after anything within 45° of it.
    expect(nextSpot([...SPOTS, { id: "f", x: 10, y: 30 }], "a", "ArrowRight")).toBe("b");
  });

  it("stays put at the edge, and goes to the ends with Home and End", () => {
    expect(nextSpot(SPOTS, "b", "ArrowRight")).toBeNull();
    expect(nextSpot(SPOTS, "c", "Home")).toBe("a");
    expect(nextSpot(SPOTS, "a", "End")).toBe("d");
  });

  it("starts from the first node when the current one is gone", () => {
    expect(nextSpot(SPOTS, "gone", "ArrowRight")).toBe("a");
    expect(nextSpot([], "a", "ArrowRight")).toBeNull();
  });

  it("answers only to the arrows, Home and End", () => {
    expect(["ArrowUp", "Home", "End"].every(isRovingKey)).toBe(true);
    expect(isRovingKey("Enter")).toBe(false);
    expect(isRovingKey("Tab")).toBe(false);
  });
});
